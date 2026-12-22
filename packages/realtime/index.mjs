// Realtid från Trafiklab (GTFS Regional Realtime) med kvotvakt.
//
// Kvotvakten är en hink med polletter: den fylls med (budget − reserv) / månadens sekunder per sekund,
// rymmer högst KAPACITET och varje hämtning kostar en pollett. Dessutom stoppar ett hårt tak vid budget − reserv.
// Det ger korta perioder med tät uppdatering när någon tittar, men aldrig mer än Bronze-kvoten per månad.
//
// Ett flöde hämtas bara när någon frågar efter det ("lyssnar"), högst en gång per minIntervall. Svaret är
// alltid det senast hämtade (stale-while-revalidate): finns data skickas den direkt och en ny hämtning startar
// i bakgrunden om det är dags.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const manad = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }).slice(0, 7);
function manadensSekunder(d) {
  const [y, m] = manad(d).split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)) / 1000 - new Date(Date.UTC(y, m - 1, 1)) / 1000;
}

export class Kvotvakt {
  constructor({ fil, budget = 30000, reserv = 500, kapacitet = 1000, nu = () => new Date() }) {
    Object.assign(this, { fil, budget, reserv, kapacitet, nu });
    this.s = { manad: manad(nu()), anvant: 0, polletter: kapacitet, uppdaterad: nu().getTime() };
    try { if (fil && existsSync(fil)) this.s = { ...this.s, ...JSON.parse(readFileSync(fil, 'utf8')) }; } catch { /* börja om */ }
  }

  _fyll() {
    const d = this.nu();
    if (this.s.manad !== manad(d)) this.s = { manad: manad(d), anvant: 0, polletter: this.kapacitet, uppdaterad: d.getTime() };
    const takt = (this.budget - this.reserv) / manadensSekunder(d);
    this.s.polletter = Math.min(this.kapacitet, this.s.polletter + takt * (d.getTime() - this.s.uppdaterad) / 1000);
    this.s.uppdaterad = d.getTime();
  }

  // Försöker ta en pollett. true = hämtning tillåten.
  ta() {
    this._fyll();
    if (this.s.polletter < 1 || this.s.anvant >= this.budget - this.reserv) return false;
    this.s.polletter -= 1; this.s.anvant += 1;
    this._spara();
    return true;
  }

  _spara() {
    if (!this.fil) return;
    try { writeFileSync(this.fil, JSON.stringify(this.s)); } catch { /* volymen saknas lokalt */ }
  }

  status() {
    this._fyll();
    const d = this.nu(), sek = manadensSekunder(d);
    const [y, m] = this.s.manad.split('-').map(Number);
    const gatt = (d - new Date(Date.UTC(y, m - 1, 1))) / 1000;
    return {
      manad: this.s.manad, anvant: this.s.anvant, budget: this.budget, reserv: this.reserv,
      polletter: Math.floor(this.s.polletter), kapacitet: this.kapacitet,
      prognos: Math.round(this.s.anvant / Math.max(gatt, 3600) * sek),
    };
  }
}

export class Flode {
  constructor({ namn, url, nyckel, minIntervall, vakt, katalog, avkoda = null }) {
    Object.assign(this, { namn, url, nyckel, minIntervall, vakt, katalog, avkoda });
    this.buf = null; this.hamtad = 0; this.forsok = 0; this.pagar = null; this.fel = null; this.lyssnad = 0;
    this.antal = 0;
    if (katalog) {
      try {
        const p = join(katalog, `${namn}.pb`);
        if (existsSync(p)) { this.buf = readFileSync(p); this.hamtad = +readFileSync(p + '.tid', 'utf8') || 0; }
      } catch { /* ingen sparad kopia */ }
    }
  }

  async _hamta() {
    if (!this.nyckel) throw new Error('nyckel saknas (TRAFIKLAB_RT_KEY)');
    if (!this.vakt.ta()) throw Object.assign(new Error('kvotvakten säger vänta'), { kvot: true });
    const r = await fetch(`${this.url}?key=${this.nyckel}`, { headers: { 'accept-encoding': 'gzip' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    this.buf = buf; this.hamtad = Date.now(); this.fel = null; this.antal++;
    this._avkodat = null;
    if (this.katalog) {
      try {
        mkdirSync(this.katalog, { recursive: true });
        writeFileSync(join(this.katalog, `${this.namn}.pb`), buf);
        writeFileSync(join(this.katalog, `${this.namn}.pb.tid`), String(this.hamtad));
      } catch { /* ok */ }
    }
  }

  _starta() {
    if (this.pagar) return this.pagar;
    this.forsok = Date.now();
    this.pagar = this._hamta()
      .catch(e => { if (!e.kvot) this.fel = e.message; this.kvotStopp = !!e.kvot; })   // kvotstopp är inget fel: gammal data gäller
      .finally(() => { this.pagar = null; });
    return this.pagar;
  }

  // Senaste data. Startar hämtning om det är dags; väntar bara om ingen data alls finns.
  async hamta({ lyssna = true } = {}) {
    const nu = Date.now();
    if (lyssna) this.lyssnad = nu;
    const dags = nu - this.hamtad >= this.minIntervall * 1000 && nu - this.forsok >= Math.min(this.minIntervall, 15) * 1000;
    if (dags) {
      const p = this._starta();
      if (!this.buf) await p;
    }
    return { buf: this.buf, hamtad: this.hamtad };
  }

  avkodat() {
    if (!this.buf || !this.avkoda) return null;
    if (!this._avkodat) this._avkodat = this.avkoda(this.buf);
    return this._avkodat;
  }

  status() {
    return {
      hamtad: this.hamtad ? new Date(this.hamtad).toISOString() : null,
      alder_s: this.hamtad ? Math.round((Date.now() - this.hamtad) / 1000) : null,
      min_intervall_s: this.minIntervall, hamtningar_sedan_start: this.antal,
      senast_lyssnad: this.lyssnad ? new Date(this.lyssnad).toISOString() : null,
      fel: this.fel, kvotstopp: !!this.kvotStopp,
    };
  }
}
