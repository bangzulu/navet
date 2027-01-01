// Störningar från SL Deviations (samma källa som sl.se/trafiklaget). Ingen nyckel, högst ett anrop per minut.
// Klassningen är porterad från tabellen (fp/alerts.py, fp/deviations.py):
//  - kategori: trafik | tillganglighet (hissar, entréer) | info (skyltar, utrop, trygghet, halka …)
//  - akut: kort giltighet (≤ 12 h) eller utan slut och nyligen publicerad (≤ 6 h); annars planerad
//  - enskild_avgang: meddelandet gäller en enda avgång ("Försenad avgång … från X kl 15:38 mot Y", "Förseningar … från X 13:31 mot Y")
//  - interna rubriker ("Unv-Kår", "… RP", korta) ersätts med beskrivningens första mening

const URL_ = 'https://deviations.integration.sl.se/v1/messages';
const MIN_INTERVALL_S = 60;
const FOR_GAMMAL_S = 15 * 60;

const ACCESS_RE = /(^|[^\p{L}])(hiss|rulltrapp|entré|uppgång|utgång|trapp|ramp)/iu;
const INFO_RE = /(^|[^\p{L}])(skylt|högtalar|utrop|informationssystem|display|trygghet|otrygg|halka|hala plattformar|halt på)/iu;
const TRAFFIC_RE = /inställ|försen|ersätt|stopp|trafik|fel\b|växelfel|signalfel|spårfel|vagnfel|vagnbrist|en vagn|kortare tåg|extrainsatt|stannar inte|stannar ej|vänder|byte|byt till|glesare|färre|tätare|olycka|obehörig|polis|sjukdomsfall|strömavbrott|broöppning|omled|indrag|kör inte|går inte|längre restid|ny avgångstid|avstängt mellan|ingen trafik/i;
const INTERNAL_HEADER_RE = /(\bRP\)?\s*$|^Stn\.?\s*medd)/i;
const SINGLE_DEP_HEAD_RE = /^((försenad|inställd|ändrad|extra)\S*\s+(avgång|tur)|avgången|turen)\b/i;
const SINGLE_DEP_RE = /\bfrån\s+[^.,]+?\s+(?:kl\.?\s*)?\d{1,2}[:.]\d{2}\s+(?:mot|till)\s+[^.,]+/i;   // \"från X (kl) 13:31 mot Y\"
const LAGE = { METRO: 'metro', TRAIN: 'train', TRAM: 'tram', BUS: 'bus', SHIP: 'ferry', FERRY: 'ferry' };

const epoch = s => { const t = s ? Date.parse(s) : NaN; return Number.isFinite(t) ? Math.round(t / 1000) : null; };
const omradeId = nr => `9021001${String(nr).padStart(6, '0')}000`;

export function arAkut(fran, till, nu) {
  if (fran && till) return till - fran <= 12 * 3600;
  return !!(fran && nu - fran <= 6 * 3600);
}

export function kategori({ rubrik, text, anlaggning, viktighet }) {
  if (anlaggning || ACCESS_RE.test(rubrik)) return 'tillganglighet';
  if (INFO_RE.test(rubrik) || (viktighet || 0) <= 2) return 'info';
  if (TRAFFIC_RE.test(rubrik) || TRAFFIC_RE.test(text) || (viktighet || 0) >= 7) return 'trafik';
  return 'info';
}

function forstaMening(text) {
  const m = text.match(/[.!?]\s+(?=[A-ZÅÄÖ])/);
  return m ? [text.slice(0, m.index + 1).trim(), text.slice(m.index + m[0].length).trim()] : [text, ''];
}

export function rubrikOchText(rubrik, text) {
  rubrik = rubrik.trim().replace(/^Stn\.?\s*medd\.?\s*/i, '').replace(/[ .]+$/, '');
  if ((rubrik.length < 15 || INTERNAL_HEADER_RE.test(rubrik)) && text) {
    let [r, rest] = forstaMening(text);
    if (r.length > 120) { r = r.slice(0, 117).replace(/\s+\S*$/, '') + '…'; rest = text; }
    return [r.replace(/\.$/, ''), rest];
  }
  if (text.toLowerCase().startsWith(rubrik.toLowerCase()) && /^\s*([.:!\n]|$)/.test(text.slice(rubrik.length)))
    text = text.slice(rubrik.length).replace(/^[ .:!\n]+/, '');
  return [rubrik, text];
}

// Ett meddelande från SL Deviations → navets format. linjeIds: Set med navets linje-id (för att känna igen dem).
export function normalisera(d, nu, linjeIds = null) {
  const pub = d.publish || {};
  const fran = epoch(pub.from), till = epoch(pub.upto);
  const mv = (d.message_variants || []).find(m => m.language === 'sv') || (d.message_variants || [])[0] || {};
  const r0 = (mv.header || '').trim();
  const t0 = (mv.details || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!r0 && !t0) return null;
  const scope = d.scope || {};
  const linjer = [], trafikslag = new Set();
  for (const l of scope.lines || []) {
    const m = LAGE[l.transport_mode];
    if (!m) continue;
    trafikslag.add(m);
    const id = `${m}:${l.designation}`;
    linjer.push({ id: !linjeIds || linjeIds.has(id) ? id : null, nummer: l.designation, trafikslag: m, sl_id: l.id ?? null });
  }
  const viktighet = d.priority?.importance_level ?? null;
  const anlaggning = (d.categories || []).some(c => c?.group === 'FACILITY');
  const [rubrik, text] = rubrikOchText(r0, t0);
  return {
    id: String(d.deviation_case_id ?? d.version ?? ''),
    rubrik, text,
    kategori: kategori({ rubrik: r0, text: t0, anlaggning, viktighet }),
    akut: arAkut(fran, till, nu),
    enskild_avgang: SINGLE_DEP_HEAD_RE.test(r0) || SINGLE_DEP_RE.test(r0) || SINGLE_DEP_RE.test(t0),
    fran, till,
    prioritet: d.priority || {},
    trafikslag: [...trafikslag],
    linjer,
    stopomraden: (scope.stop_areas || []).map(s => ({ id: s.id != null ? omradeId(s.id) : null, nr: s.id ?? null, namn: s.name || null })),
  };
}

export class Storningar {
  constructor({ url = URL_ } = {}) {
    this.url = url; this.data = null; this.hamtad = 0; this.forsok = 0; this.pagar = null; this.fel = null;
  }

  async _hamta() {
    try {
      const r = await fetch(`${this.url}?future=false`, { headers: { 'accept-encoding': 'gzip' }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      if (!Array.isArray(j)) throw new Error('oväntat svar');
      this.data = j; this.hamtad = Date.now(); this.fel = null;
    } catch (e) { this.fel = e.message; } finally { this.pagar = null; }
  }

  async hamta() {
    const nu = Date.now();
    if (nu - this.forsok >= MIN_INTERVALL_S * 1000 && !this.pagar) {
      this.forsok = nu;
      this.pagar = this._hamta();
      if (!this.data || nu - this.hamtad > FOR_GAMMAL_S * 1000) await this.pagar;   // gammal data efter tyst period: vänta in ny
    }
    const fresh = this.data && nu - this.hamtad <= FOR_GAMMAL_S * 1000;
    return { data: fresh ? this.data : null, hamtad: this.hamtad };
  }

  // Normaliserade, aktiva meddelanden med filter.
  async lista({ linje, trafikslag, stopomraden, kategori: kat, linjeIds } = {}) {
    const { data, hamtad } = await this.hamta();
    if (!data) return { tillganglig: false, hamtad: hamtad ? new Date(hamtad).toISOString() : null, storningar: [] };
    const nu = Math.round(Date.now() / 1000);
    // Normaliseringen (regex över alla meddelanden) görs en gång per hämtning, inte per anrop.
    // "akut" beror på klockan men ändras bara på timmar, så det räcker att räkna om den vid ny hämtning.
    if (this._norm?.hamtad !== hamtad || this._norm.linjeIds !== linjeIds)
      this._norm = { hamtad, linjeIds, lista: data.map(d => normalisera(d, nu, linjeIds)).filter(Boolean) };
    let ut = this._norm.lista.filter(s => !(s.fran && s.fran > nu) && !(s.till && s.till < nu));
    if (linje) { const L = new Set(linje); ut = ut.filter(s => s.linjer.some(l => L.has(l.id))); }
    if (trafikslag) { const T = new Set(trafikslag); ut = ut.filter(s => s.trafikslag.some(t => T.has(t))); }
    if (stopomraden) { const S = new Set(stopomraden); ut = ut.filter(s => s.stopomraden.some(o => S.has(o.id))); }
    if (kat) { const K = new Set(kat); ut = ut.filter(s => K.has(s.kategori)); }
    ut.sort((a, b) => (b.akut - a.akut) || (b.fran || 0) - (a.fran || 0));
    return { tillganglig: true, hamtad: new Date(hamtad).toISOString(), antal: ut.length, storningar: ut };
  }

  status() {
    return { hamtad: this.hamtad ? new Date(this.hamtad).toISOString() : null, alder_s: this.hamtad ? Math.round((Date.now() - this.hamtad) / 1000) : null, fel: this.fel, meddelanden: this.data?.length ?? 0 };
  }
}
