// Linjebevakningar: trafikhindrande störningar på valda linjer och sträckor, under valda dagar och tider, till ntfy.
//
// En bevakning: { namn, ntfy: { server, amne }, dagar: [1–7] (1 = måndag), fran: "07:30", till: "08:15",
//                 strackor: [{ linje: "metro:14", namn: "Tunnelbana 14", hallplatser: ["Gullmarsplan", …] }] }
// Den som skapar en bevakning får id och nyckel; nyckeln krävs för att läsa, ändra och ta bort den.
//
// Bevakningen är aktiv från FORE_MIN minuter före fran till till, de valda dagarna (svensk tid). Då jämförs störningarna
// med sträckorna: samma linje och (om meddelandet anger hållplatser) någon hållplats på sträckan. Bara kategorin
// trafik räknas, inte meddelanden om en enskild avgång. Flyttade och indragna hållplatser räknas bara för
// hållplatsen där man kliver på eller av. Varje störning aviseras en gång (inte varje dag, så att en avstängning
// som pågår i veckor inte ger samma besked varje morgon), igen om rubriken ändras, och med ett "Klart" när den
// försvunnit (MISS_KLAR kontroller i rad, så att ett tillfälligt fel i källan inte ger falska besked).
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

export const FORE_MIN = 30;
const MISS_KLAR = 3;
const GLOM_DAGAR = 7;                 // störningar som inte setts på en vecka glöms
const HPL_ANDRING = /hållplats\S*\s.*\b(flyttad|indragen|avstängd|inställd)|indrag(en|na) hållplats/i;
const MAX_BEVAKNINGAR = 300;
const NTFY_STANDARD = 'https://ntfy.sh';

const tid = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '') ? +s.slice(0, 2) * 60 + +s.slice(3) : null;
export const normHpl = s => String(s || '').toLowerCase().replace(/\s+(station|stn)$/, '').replace(/[^a-zåäöéü0-9]+/g, ' ').trim();

// Svensk dag (ÅÅÅÅ-MM-DD), veckodag (1 = måndag) och minut på dygnet
export function lokal(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  const vd = { 'mån': 1, 'tis': 2, 'ons': 3, 'tors': 4, 'fre': 5, 'lör': 6, 'sön': 7 }[p.weekday.replace('.', '')];
  return { dag: `${p.year}-${p.month}-${p.day}`, veckodag: vd, minut: +p.hour * 60 + +p.minute };
}

/** Kontrollerar och städar en bevakning från klienten. Returnerar [fel, bevakning]. */
export function validera(b) {
  if (!b || typeof b !== 'object') return ['bevakning saknas'];
  const ntfy = b.ntfy || {};
  const server = String(ntfy.server || NTFY_STANDARD).replace(/\/+$/, '');
  if (!/^https:\/\/[\w.-]+(:\d+)?(\/[\w.-]+)*$/.test(server)) return ['ntfy-servern måste vara en https-adress'];
  if (!/^[\w-]{6,64}$/.test(ntfy.amne || '')) return ['ntfy-ämnet ska vara 6–64 tecken (bokstäver, siffror, - och _)'];
  const dagar = [...new Set((b.dagar || []).map(Number))].filter(d => d >= 1 && d <= 7).sort();
  if (!dagar.length) return ['välj minst en dag'];
  const fran = tid(b.fran), till = tid(b.till);
  if (fran == null || till == null || till <= fran) return ['tiderna ska vara HH:MM och till efter från'];
  const strackor = (b.strackor || []).slice(0, 8).map(s => ({
    linje: String(s.linje || ''), namn: String(s.namn || s.linje || '').slice(0, 40),
    hallplatser: (s.hallplatser || []).slice(0, 120).map(h => String(h).slice(0, 60)),
  })).filter(s => /^[a-z]+:[\w-]{1,12}$/.test(s.linje));
  if (!strackor.length) return ['ingen linje att bevaka'];
  return [null, { namn: String(b.namn || '').slice(0, 60), ntfy: { server, amne: ntfy.amne }, dagar, fran: b.fran, till: b.till, strackor }];
}

/** Är bevakningen aktiv vid tidpunkten (FORE_MIN före start till slut, rätt veckodag)? */
export function aktivNu(b, l) {
  return b.dagar.includes(l.veckodag) && l.minut >= tid(b.fran) - FORE_MIN && l.minut <= tid(b.till);
}

/** Störningarna (navets format) som gäller bevakningen: trafik, rätt linje och sträcka, inte en enskild avgång,
 *  och inte en som tar slut i dag innan resan börjar. l: lokal(nu). */
export function traffar(b, storningar, l = null) {
  const ut = [];
  for (const s of storningar) {
    if (s.kategori !== 'trafik' || s.enskild_avgang) continue;
    if (l && s.till) { const t = lokal(new Date(s.till * 1000)); if (t.dag === l.dag && t.minut < tid(b.fran)) continue; }
    // Hållplatsändringar: bara där man kliver på eller av. Övrigt: någon hållplats på sträckan, eller hela linjen.
    const hpl = x => HPL_ANDRING.test(s.rubrik) ? [x.hallplatser[0], x.hallplatser.at(-1)] : x.hallplatser;
    const str = b.strackor.find(x => s.linjer.some(l => l.id === x.linje)
      && (s.stopomraden.length ? s.stopomraden.some(o => hpl(x).some(h => normHpl(h) === normHpl(o.namn))) : !HPL_ANDRING.test(s.rubrik)));
    if (str) ut.push({ s, str });
  }
  return ut;
}

export async function ntfy({ server, amne }, { titel, text, prio = 3, taggar = [], klick }) {
  const r = await fetch(server, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({ topic: amne, title: titel, message: text || titel, priority: prio, tags: taggar, ...(klick ? { click: klick } : {}) }),
  });
  if (!r.ok) throw new Error(`ntfy svarade ${r.status}`);
}

export class Bevakningar {
  constructor({ fil, skicka = ntfy, klick = 'https://resesok.fly.dev/', logg = () => {} }) {
    Object.assign(this, { fil, skicka, klick, logg });
    this.b = {};
    try { if (fil && existsSync(fil)) this.b = JSON.parse(readFileSync(fil, 'utf8')); } catch (e) { logg('bevakningar: kunde inte läsa', e.message); }
    this.senastKontroll = null; this.fel = null; this.testat = new Map();
  }

  _spara() {
    if (!this.fil) return;
    try { writeFileSync(this.fil + '.tmp', JSON.stringify(this.b)); renameSync(this.fil + '.tmp', this.fil); }
    catch (e) { this.logg('bevakningar: kunde inte spara', e.message); }
  }

  _ut(id) { const { nyckel, skickat, ...b } = this.b[id]; return { id, ...b }; }

  skapa(body) {
    const [fel, b] = validera(body);
    if (fel) return [400, { fel }];
    if (Object.keys(this.b).length >= MAX_BEVAKNINGAR) return [503, { fel: 'för många bevakningar' }];
    const id = randomBytes(6).toString('base64url'), nyckel = randomBytes(18).toString('base64url');
    this.b[id] = { ...b, nyckel, skapad: new Date().toISOString(), skickat: {} };
    this._spara();
    return [201, { ...this._ut(id), nyckel }];
  }

  _egen(id, nyckel) { return this.b[id] && nyckel && this.b[id].nyckel === nyckel; }
  hamta(id, nyckel) { return this._egen(id, nyckel) ? [200, this._ut(id)] : [404, { fel: 'finns inte' }]; }
  andra(id, nyckel, body) {
    if (!this._egen(id, nyckel)) return [404, { fel: 'finns inte' }];
    const [fel, b] = validera(body);
    if (fel) return [400, { fel }];
    this.b[id] = { ...this.b[id], ...b };
    this._spara();
    return [200, this._ut(id)];
  }
  taBort(id, nyckel) {
    if (!this._egen(id, nyckel)) return [404, { fel: 'finns inte' }];
    delete this.b[id]; this._spara();
    return [200, { ok: true }];
  }

  async testa(body) {
    const [fel, b] = validera({ dagar: [1], fran: '00:00', till: '00:01', strackor: [{ linje: 'x:1' }], ...body });
    if (fel) return [400, { fel }];
    const k = `${b.ntfy.server}/${b.ntfy.amne}`;
    if (Date.now() - (this.testat.get(k) || 0) < 10000) return [429, { fel: 'vänta några sekunder' }];
    this.testat.set(k, Date.now());
    try {
      await this.skicka(b.ntfy, { titel: 'Bevakningen fungerar', text: 'Här kommer störningar på dina linjer och besked om dina sparade resor.', taggar: ['white_check_mark'], klick: this.klick });
      return [200, { ok: true }];
    } catch (e) { return [502, { fel: e.message }]; }
  }

  /** Finns någon bevakning som är aktiv nu? (Då ska navet hållas vaket och kontrollera varje minut.) */
  aktiv(nu = new Date()) { const l = lokal(nu); return Object.values(this.b).some(b => aktivNu(b, l)); }

  /** Jämför aktiva bevakningar med störningarna. hamtaStorningar() ger navets lista (kategori trafik). */
  async kontrollera(hamtaStorningar, nu = new Date()) {
    const l = lokal(nu);
    const aktiva = Object.entries(this.b).filter(([, b]) => aktivNu(b, l));
    this.senastKontroll = nu.toISOString();
    if (!aktiva.length) return { aktiva: 0, skickat: 0 };
    const d = await hamtaStorningar();
    if (!d?.tillganglig) { this.fel = 'störningarna gick inte att hämta'; return { aktiva: aktiva.length, skickat: 0 }; }
    this.fel = null;
    let skickat = 0, andrat = false;
    for (const [id, b] of aktiva) {
      const sk = b.skickat ||= {};
      const glom = lokal(new Date(nu.getTime() - GLOM_DAGAR * 864e5)).dag;
      for (const k of Object.keys(sk)) if ((sk[k].sedd || sk[k].dag) < glom) { delete sk[k]; andrat = true; }
      const traff = traffar(b, d.storningar, l);
      const nu_ = new Set();
      for (const { s, str } of traff) {
        nu_.add(s.id);
        const t = sk[s.id];
        if (t && t.rubrik === s.rubrik && !t.klar) { if (t.miss || t.sedd !== l.dag) { t.miss = 0; t.sedd = l.dag; andrat = true; } continue; }
        try {
          await this.skicka(b.ntfy, {
            titel: `${t && !t.klar ? 'Uppdaterat: ' : ''}${str.namn}: ${s.rubrik}`.slice(0, 250), text: s.text || s.rubrik,
            prio: 4, taggar: ['warning'], klick: this.klick,
          });
          sk[s.id] = { dag: l.dag, sedd: l.dag, rubrik: s.rubrik, namn: str.namn, miss: 0 };
          skickat++; andrat = true;
        } catch (e) { this.logg('bevakning', id, e.message); }
      }
      // Störningar som aviserats men inte finns längre: "Klart" efter MISS_KLAR kontroller i rad
      for (const [sid, t] of Object.entries(sk)) {
        if (nu_.has(sid) || t.klar) continue;
        t.miss = (t.miss || 0) + 1; andrat = true;
        if (t.miss < MISS_KLAR) continue;
        try {
          await this.skicka(b.ntfy, { titel: `Klart: ${t.namn}`, text: `Störningen är över: ${t.rubrik}`, prio: 2, taggar: ['white_check_mark'], klick: this.klick });
          t.klar = true; skickat++;
        } catch (e) { this.logg('bevakning', id, e.message); }
      }
    }
    if (andrat) this._spara();
    return { aktiva: aktiva.length, skickat };
  }

  status() {
    return { antal: Object.keys(this.b).length, aktiva: Object.values(this.b).filter(b => aktivNu(b, lokal(new Date()))).length,
      senast_kontroll: this.senastKontroll, fel: this.fel };
  }
}
