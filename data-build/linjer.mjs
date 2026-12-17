// Linjer, körmönster, stopområden och hållplatslägen ur GTFS.
import { rader, kolumner, lasAlla, trafikslag } from '../packages/gtfs/index.mjs';

const SL = '14010000000001001';
const ORDNING = ['metro', 'train', 'tram', 'bus', 'ferry', 'other'];

// Linje-id: "metro:13". Andra trafikföretag än SL får företagets fyra sista siffror: "ferry:13@2071" (Waxholmsbolaget).
const linjeId = (rt, r) => `${trafikslag(r.route_type)}:${r.route_short_name}${r.agency_id === SL ? '' : '@' + r.agency_id.slice(-4)}`;

export async function byggLinjer(dir, aktiva) {
  const foretag = Object.fromEntries((await lasAlla(dir, 'agency.txt')).map(a => [a.agency_id, a.agency_name]));

  // Linjer: route_id → linje
  const linjer = new Map(), linjeAvRoute = new Map();
  for (const r of await lasAlla(dir, 'routes.txt')) {
    const id = linjeId(null, r);
    if (!linjer.has(id)) {
      linjer.set(id, {
        id, nummer: r.route_short_name, trafikslag: trafikslag(r.route_type), route_type: +r.route_type,
        namn: r.route_long_name || null, beskrivning: r.route_desc || null,
        foretag: foretag[r.agency_id] || r.agency_id, sl: r.agency_id === SL,
        route_ids: [], alias: new Set(), riktningar: new Map(),
      });
    }
    const L = linjer.get(id);
    L.route_ids.push(r.route_id);
    for (const a of [r.route_long_name, r.route_desc]) if (a && a !== r.route_short_name) L.alias.add(a);
    linjeAvRoute.set(r.route_id, L);
  }

  // Hållplatser
  const stopp = new Map();
  for await (const s of rader(dir, 'stops.txt')) {
    stopp.set(s.stop_id, {
      id: s.stop_id, namn: s.stop_name, lat: +s.stop_lat, lon: +s.stop_lon,
      typ: s.location_type || '0', omrade: s.parent_station || null, lage: s.platform_code || null,
    });
  }
  const omradeAv = id => stopp.get(id)?.omrade || id;

  // Turer
  const turer = new Map();
  for await (const [trip, route, service, dir_, shape] of kolumner(dir, 'trips.txt', ['trip_id', 'route_id', 'service_id', 'direction_id', 'shape_id'])) {
    turer.set(trip, { L: linjeAvRoute.get(route), ref: aktiva.has(service), dir: dir_ === '' ? 0 : +dir_, shape });
  }

  // stop_times: en sekvens stopp per tur. Filen är sorterad per tur; sekvensen sorteras ändå på stop_sequence.
  const avgangar = new Map();                 // stopområde → avgångar på referensdagen
  const lagenLinjer = new Map();              // hållplatsläge → Set(linje-id)
  let nuTur = null, sekvens = [];
  const avsluta = () => {
    if (!nuTur) return;
    const t = turer.get(nuTur);
    if (!t?.L) return;
    sekvens.sort((a, b) => a[0] - b[0]);
    const omr = [];
    for (const [, sid] of sekvens) {
      const o = omradeAv(sid);
      if (omr[omr.length - 1] !== o) omr.push(o);
      let s = lagenLinjer.get(sid); if (!s) lagenLinjer.set(sid, s = new Set()); s.add(t.L.id);
    }
    const R = t.L.riktningar;
    let r = R.get(t.dir); if (!r) R.set(t.dir, r = { monster: new Map(), turer: 0, turerTotalt: 0 });
    const nyckel = omr.join('>');
    let m = r.monster.get(nyckel); if (!m) r.monster.set(nyckel, m = { stopp: omr, turer: 0, turerTotalt: 0, shapes: new Map() });
    m.turerTotalt++; r.turerTotalt++;
    if (t.ref) { m.turer++; r.turer++; }
    if (t.shape) m.shapes.set(t.shape, (m.shapes.get(t.shape) || 0) + 1);
  };
  for await (const [trip, seq, sid, pickup] of kolumner(dir, 'stop_times.txt', ['trip_id', 'stop_sequence', 'stop_id', 'pickup_type'])) {
    if (trip !== nuTur) { avsluta(); nuTur = trip; sekvens = []; }
    sekvens.push([+seq, sid]);
    if (pickup !== '1' && turer.get(trip)?.ref) { const o = omradeAv(sid); avgangar.set(o, (avgangar.get(o) || 0) + 1); }
  }
  avsluta();

  // Sammanställ linjer
  const namnPa = id => stopp.get(id)?.namn || id;
  const ut = [];
  const behovdaShapes = new Map();            // shape_id → [{linje, direction_id, monster}]
  for (const L of linjer.values()) {
    if (!L.riktningar.size) continue;
    const riktningar = [];
    for (const [dirId, r] of [...L.riktningar].sort((a, b) => a[0] - b[0])) {
      // Mönster sorteras på turer referensdagen, sedan totalt. Behåll de som tillsammans täcker minst 95 % (högst 8).
      const alla = [...r.monster.values()].sort((a, b) => b.turer - a.turer || b.turerTotalt - a.turerTotalt);
      const summa = alla.reduce((s, m) => s + m.turerTotalt, 0) || 1;
      const valda = []; let tackt = 0;
      for (const m of alla) { if (valda.length >= 8 || (tackt >= 0.95 * summa && valda.length)) break; valda.push(m); tackt += m.turerTotalt; }
      const monster = valda.map((m, i) => {
        const shape = [...m.shapes].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
        if (shape) { let l = behovdaShapes.get(shape); if (!l) behovdaShapes.set(shape, l = []); l.push({ linje: L.id, direction_id: dirId, monster: i }); }
        return { stopp: m.stopp, turer: m.turer, turer_totalt: m.turerTotalt, andel: +(m.turerTotalt / summa).toFixed(3), shape };
      });
      const huvud = monster[0].stopp;
      riktningar.push({
        direction_id: dirId, fran: namnPa(huvud[0]), mot: namnPa(huvud[huvud.length - 1]),
        turer: r.turer, turer_totalt: r.turerTotalt, monster,
      });
    }
    ut.push({
      id: L.id, nummer: L.nummer, trafikslag: L.trafikslag, route_type: L.route_type, namn: L.namn, beskrivning: L.beskrivning,
      alias: [...L.alias].sort(), foretag: L.foretag, sl: L.sl, variant_av: null, route_ids: L.route_ids, riktningar,
    });
  }

  // Varianter: 27S → 27, 43X → 43 (samma trafikslag och företag, basnumret finns)
  const finns = new Set(ut.map(l => l.id));
  for (const l of ut) {
    const m = l.nummer.match(/^(\d+)([A-ZÅÄÖ]+)$/);
    if (!m) continue;
    const bas = l.id.replace(l.nummer, m[1]);
    if (finns.has(bas)) l.variant_av = bas;
  }
  const nr = s => { const m = s.match(/^(\d+)(.*)$/); return m ? [+m[1], m[2]] : [1e9, s]; };
  ut.sort((a, b) => ORDNING.indexOf(a.trafikslag) - ORDNING.indexOf(b.trafikslag) || (b.sl - a.sl) ||
    nr(a.nummer)[0] - nr(b.nummer)[0] || nr(a.nummer)[1].localeCompare(nr(b.nummer)[1]) || a.id.localeCompare(b.id));

  // Stopområden och lägen som trafikeras
  const omraden = new Map();
  const lagen = [];
  for (const [sid, set] of lagenLinjer) {
    const s = stopp.get(sid); if (!s) continue;
    const oid = s.omrade || sid;
    const o = stopp.get(oid) || s;
    let O = omraden.get(oid);
    if (!O) omraden.set(oid, O = { id: oid, namn: o.namn, lat: o.lat, lon: o.lon, linjer: new Set(), lagen: [] });
    for (const l of set) O.linjer.add(l);
    if (s.omrade) {
      O.lagen.push(sid);
      lagen.push({ id: sid, omrade: oid, namn: s.namn, lage: s.lage, lat: s.lat, lon: s.lon, linjer: sortLinjer([...set]) });
    }
  }
  const slagAv = new Map(ut.map(l => [l.id, l.trafikslag]));
  const omradeLista = [...omraden.values()].map(O => {
    const linjerO = sortLinjer([...O.linjer]);
    return {
      id: O.id, namn: O.namn, lat: O.lat, lon: O.lon,
      trafikslag: ORDNING.filter(m => linjerO.some(l => slagAv.get(l) === m)),
      linjer: linjerO, avgangar: avgangar.get(O.id) || 0, lagen: O.lagen.sort(),
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
  lagen.sort((a, b) => a.id.localeCompare(b.id));

  // Tur → linje och riktning (för realtid: SL:s VehiclePositions anger bara trip_id)
  const linjeIndex = new Map(ut.map((l, i) => [l.id, i]));
  const turLista = {};
  for (const [trip, t] of turer) if (t.L && linjeIndex.has(t.L.id)) turLista[trip] = [linjeIndex.get(t.L.id), t.dir];
  return { linjer: ut, omraden: omradeLista, lagen, behovdaShapes, turer: { linjer: ut.map(l => l.id), turer: turLista } };
}

function sortLinjer(ids) {
  const nr = id => { const n = id.split(':')[1]; const m = n.match(/^(\d+)/); return m ? +m[1] : 1e9; };
  return ids.sort((a, b) => a.split(':')[0].localeCompare(b.split(':')[0]) || nr(a) - nr(b) || a.localeCompare(b));
}
