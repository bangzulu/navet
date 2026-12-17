// Korsreferens mellan GTFS-stopområden, SL:s stopområdesnummer, SL-siter och platsuppslagets platser.
// SL-siternas regel (som i tidtabell): ett stopområde ägs av den site som har id 9000–9999 och flest
// stopområden (bytespunkter som Slussen), annars av den minsta siten som innehåller det.

// 9021001010151000 → 10151
export const omrNr = id => (id.length === 16 && /^\d{6}$/.test(id.slice(7, 13)) ? +id.slice(7, 13) : null);

export function byggIdmap({ omraden, siter = [], stoppunkter = [], platser = [], idag }) {
  const giltiga = siter.filter(s => !(s.valid?.upto) || s.valid.upto.slice(0, 10) > idag);
  const innehall = new Map();
  for (const s of giltiga) for (const a of s.stop_areas || []) { let l = innehall.get(a); if (!l) innehall.set(a, l = []); l.push(s); }
  const agare = new Map();
  for (const [a, lista] of innehall) {
    const anc = lista.filter(s => s.id >= 9000 && s.id < 10000).sort((x, y) => y.stop_areas.length - x.stop_areas.length || x.id - y.id);
    agare.set(a, (anc.length ? anc : [...lista].sort((x, y) => x.stop_areas.length - y.stop_areas.length || x.id - y.id))[0].id);
  }
  const typ = new Map();
  for (const sp of stoppunkter) if (sp.stop_area?.id) typ.set(sp.stop_area.id, sp.stop_area.type || null);
  const platsAv = new Map();
  for (const p of platser) for (const i of p.ids || [p.id]) platsAv.set(i, p.id);

  const ut = { omraden: {}, siter: {} };
  const gtfsAvNr = new Map();
  for (const o of omraden) {
    const n = omrNr(o.id);
    if (n != null) gtfsAvNr.set(n, o.id);
    ut.omraden[o.id] = {
      nr: n,
      site: n != null && agare.has(n) ? agare.get(n) : null,
      siter: n != null ? (innehall.get(n) || []).map(s => s.id).sort((a, b) => a - b) : [],
      typ: n != null ? typ.get(n) ?? null : null,
      plats: platsAv.get(o.id) || null,
    };
  }
  for (const s of giltiga) {
    ut.siter[s.id] = {
      namn: s.name, notering: s.note || null, lat: s.lat, lon: s.lon,
      omraden: (s.stop_areas || []).map(a => gtfsAvNr.get(a)).filter(Boolean).sort(),
    };
  }
  return ut;
}
