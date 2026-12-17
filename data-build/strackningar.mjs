// Linjesträckningar (shapes.txt) för de körmönster som lines.json tar med, förenklade till ca 5 m.
import { kolumner } from '../packages/gtfs/index.mjs';

// Douglas–Peucker i lokala meter
function forenkla(pts, tol) {
  if (pts.length < 3) return pts;
  const lat0 = pts[0][1] * Math.PI / 180, kx = 111320 * Math.cos(lat0), ky = 110540;
  const P = pts.map(([x, y]) => [x * kx, y * ky]);
  const behall = new Uint8Array(pts.length); behall[0] = behall[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let max = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = P[i];
      let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol * tol) { behall[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => behall[i]);
}

export async function byggStrackningar(dir, behovda, linjer) {
  const punkter = new Map();
  for await (const [id, lat, lon, seq] of kolumner(dir, 'shapes.txt', ['shape_id', 'shape_pt_lat', 'shape_pt_lon', 'shape_pt_sequence'])) {
    if (!behovda.has(id)) continue;
    let l = punkter.get(id); if (!l) punkter.set(id, l = []);
    l.push([+seq, +lon, +lat]);
  }
  const slag = new Map(linjer.map(l => [l.id, [l.trafikslag, l.nummer]]));
  const features = [];
  for (const [id, anv] of behovda) {
    const l = punkter.get(id); if (!l) continue;
    l.sort((a, b) => a[0] - b[0]);
    const coords = forenkla(l.map(p => [p[1], p[2]]), 5).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
    for (const a of anv) {
      const [trafikslag, nummer] = slag.get(a.linje);
      features.push({
        type: 'Feature',
        properties: { linje: a.linje, nummer, trafikslag, direction_id: a.direction_id, monster: a.monster, shape_id: id },
        geometry: { type: 'LineString', coordinates: coords },
      });
    }
  }
  features.sort((a, b) => a.properties.linje.localeCompare(b.properties.linje) || a.properties.direction_id - b.properties.direction_id || a.properties.monster - b.properties.monster);
  return { type: 'FeatureCollection', features };
}
