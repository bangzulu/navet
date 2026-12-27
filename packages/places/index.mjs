// Platsuppslag: typeaheadens sökmotor (bangzulu/typeahead, web/search.js) med dess data, plus linjer ur lines.json.
// Svaret har samma format som platsuppslag.fly.dev/api/places, så klienter kan byta adress rakt av.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
export const TYPEAHEAD_RAW = 'https://raw.githubusercontent.com/bangzulu/typeahead/main/web/';
export const FILER = ['places.json', 'pois.json', 'streets.json', 'pois_tillval.json', 'aliases.json', 'meta.json', 'tests.txt'];   // tests.txt: testbänkens fall
const TYPER = new Set(['stop', 'poi', 'address', 'extra', 'line']);
const SLAG_NAMN = { metro: 'Tunnelbana', train: 'Pendeltåg', tram: 'Spårväg', bus: 'Buss', ferry: 'Båt', other: 'Linje' };

const fold = s => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Hämtar typeaheadens datafiler till katalogen (behåller gamla om hämtningen misslyckas). Hämtade de senaste
// FARSK_H timmarna: hämtas inte igen (navet väcks ofta av bevakningarna, och datan ändras en gång per natt).
const FARSK_H = 3;
export async function hamtaData(katalog) {
  mkdirSync(katalog, { recursive: true });
  const farsk = f => { try { return Date.now() - statSync(join(katalog, f)).mtimeMs < FARSK_H * 3600e3; } catch { return false; } };
  if (FILER.every(farsk)) return;
  for (const f of FILER) {
    try {
      const r = await fetch(TYPEAHEAD_RAW + f, { signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      writeFileSync(join(katalog, f), Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      if (!existsSync(join(katalog, f))) throw new Error(`${f}: ${e.message}`);
    }
  }
}

export class Platsuppslag {
  constructor({ sokmotor, katalog, linjer = [] }) {
    const { PlaceIndex, decodeData } = require(sokmotor);
    const las = (f, standard) => { try { return JSON.parse(readFileSync(join(katalog, f), 'utf8')); } catch { return standard; } };
    this.index = new PlaceIndex(decodeData(las('places.json', []), las('pois.json', []), las('streets.json', []), las('pois_tillval.json', [])), las('aliases.json', {}));
    this.meta = las('meta.json', {});
    this.standard = { poiPenalty: this.index.opts.poiPenalty, addressPenalty: this.index.opts.addressPenalty, types: { stop: true, poi: true, address: true, extra: false } };
    this.satLinjer(linjer);
  }

  satLinjer(linjer) {
    // En post per linjenummer och trafikslag; varianter (27S) får egna poster men lägre vikt.
    this.linjer = linjer.filter(l => l.sl).map(l => ({
      id: l.id, nummer: l.nummer, trafikslag: l.trafikslag, namn: l.namn, beskrivning: l.beskrivning,
      variant: !!l.variant_av, turer: l.riktningar.reduce((s, r) => s + r.turer_totalt, 0),
      nyckel: fold(l.nummer), alias: [...new Set([l.namn, l.beskrivning, ...l.alias].filter(Boolean).map(fold))],
      mot: [...new Set(l.riktningar.map(r => r.mot))],
    }));
  }

  _linjer(q, limit) {
    const f = fold(q); if (!f) return [];
    const ut = [];
    for (const l of this.linjer) {
      let poang = 0;
      if (l.nyckel === f) poang = 2000;
      else if (/^\d/.test(f) && l.nyckel.startsWith(f)) poang = 1000 - (l.nyckel.length - f.length) * 50;
      else if (f.length >= 3 && l.alias.some(a => a === f || a.startsWith(f) || a.split(' ').some(w => w.startsWith(f)))) poang = 600;
      if (!poang) continue;
      poang += Math.min(300, Math.log10(1 + l.turer) * 80) - (l.variant ? 200 : 0);
      ut.push({
        id: l.id, type: 'line', name: `${SLAG_NAMN[l.trafikslag] || 'Linje'} ${l.nummer}`,
        hint: l.namn || l.beskrivning || (l.mot.length ? `mot ${l.mot.join(' / ')}` : null),
        modes: [l.trafikslag], lat: null, lon: null, score: Math.round(poang),
      });
    }
    return ut.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  sok(params) {
    const q = (params.get('q') || '').slice(0, 100);
    const limit = Math.min(Math.max(parseInt(params.get('limit') || '8', 10) || 8, 1), 50);
    const typer = (params.get('types') || '').split(',').filter(t => TYPER.has(t));
    const num = (k, d) => { const v = Number(params.get(k)); return params.has(k) && Number.isFinite(v) ? Math.min(Math.max(v, 0), 2000) : d; };
    const medLinjer = typer.includes('line');
    const platsTyper = typer.filter(t => t !== 'line');
    const opts = {
      poiPenalty: num('poi_penalty', this.standard.poiPenalty), addressPenalty: num('address_penalty', this.standard.addressPenalty),
      types: platsTyper.length ? { stop: platsTyper.includes('stop'), poi: platsTyper.includes('poi'), address: platsTyper.includes('address'), extra: platsTyper.includes('extra') } : this.standard.types,
    };
    const t = performance.now();
    // debug=1: sökmotorns alla fält (poängfördelning m.m.), som testbänken visar. Bara platser, inga linjer.
    if (params.get('debug') === '1') {
      this.index.setOpts(opts);
      const raw = this.index.search(q, limit);
      this.index.setOpts(this.standard);
      return { query: q, took_ms: Math.round((performance.now() - t) * 100) / 100, results: raw };
    }
    let res = [];
    if (!typer.length || platsTyper.length) {
      this.index.setOpts(opts);
      res = this.index.search(q, limit).map(r => ({
        id: r.id, type: r.type === 'street' ? 'address' : r.type, name: r.name,
        hint: (r.type === 'stop' ? (r.kommun ? r.kommun + (r.hint && r.hint !== r.kommun ? ', vid ' + r.hint : '') : r.hint) : r.hint) || null,
        category: r.cat || undefined, extra: r.extra || undefined,
        modes: r.type === 'stop' ? [...r.modes, ...r.sameModes] : undefined,
        nearbyModes: r.type === 'stop' && r.linkModes.length ? r.linkModes : undefined,
        alias: r.matchedAlias || undefined, lat: r.lat, lon: r.lon, score: r.score, typo: r.typo || undefined,
      }));
      this.index.setOpts(this.standard);
    }
    if (medLinjer) {
      const L = this._linjer(q, limit);
      // Siffror först: linjerna före platserna. Annars efter platser utan stavfel.
      res = /^\s*\d/.test(q) ? [...L, ...res] : [...res.filter(r => !r.typo), ...L, ...res.filter(r => r.typo)];
      res = res.slice(0, limit);
    }
    return { query: q, took_ms: Math.round((performance.now() - t) * 100) / 100, results: res };
  }

  status() { return { ...this.index.counts, linjer: this.linjer.length, data: this.meta }; }
}
