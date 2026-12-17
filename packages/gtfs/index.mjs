// Läser uppackad GTFS strömmande. Inga beroenden.
//   for await (const r of rader(dir, 'stops.txt')) r.stop_id …      (objekt, bekvämt)
//   for await (const [a, b] of kolumner(dir, 'stop_times.txt', ['trip_id', 'stop_id'])) …   (snabbt)
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

// Delar en CSV-rad. Hanterar citattecken och "" inuti fält.
export function delaRad(rad) {
  if (rad.indexOf('"') < 0) return rad.split(',');
  const ut = []; let f = '', i = 0, citat = false;
  while (i < rad.length) {
    const c = rad[i];
    if (citat) {
      if (c === '"') { if (rad[i + 1] === '"') { f += '"'; i += 2; continue; } citat = false; i++; continue; }
      f += c; i++;
    } else if (c === '"') { citat = true; i++; }
    else if (c === ',') { ut.push(f); f = ''; i++; }
    else { f += c; i++; }
  }
  ut.push(f);
  return ut;
}

async function* radstrom(dir, fil) {
  const sokvag = join(dir, fil);
  if (!existsSync(sokvag)) return;
  const rl = createInterface({ input: createReadStream(sokvag, { encoding: 'utf8' }), crlfDelay: Infinity });
  let forsta = true;
  for await (let rad of rl) {
    if (forsta) { rad = rad.replace(/^\uFEFF/, ''); forsta = false; }
    if (rad) yield rad;
  }
}

export async function* rader(dir, fil) {
  let huvud = null;
  for await (const rad of radstrom(dir, fil)) {
    const f = delaRad(rad);
    if (!huvud) { huvud = f; continue; }
    const o = {};
    for (let i = 0; i < huvud.length; i++) o[huvud[i]] = f[i] ?? '';
    yield o;
  }
}

export async function* kolumner(dir, fil, namn) {
  let idx = null;
  for await (const rad of radstrom(dir, fil)) {
    const f = delaRad(rad);
    if (!idx) {
      idx = namn.map(n => f.indexOf(n));
      continue;
    }
    yield idx.map(i => (i < 0 ? '' : f[i] ?? ''));
  }
}

export async function lasAlla(dir, fil) {
  const ut = [];
  for await (const r of rader(dir, fil)) ut.push(r);
  return ut;
}

// route_type (bas och utökad) → trafikslag
export function trafikslag(rt) {
  rt = Number(rt);
  if (rt === 1 || (rt >= 400 && rt < 500)) return 'metro';
  if (rt === 2 || (rt >= 100 && rt < 200)) return 'train';
  if (rt === 0 || (rt >= 900 && rt < 1000)) return 'tram';
  if (rt === 4 || (rt >= 1000 && rt < 1300)) return 'ferry';
  if (rt === 3 || (rt >= 200 && rt < 300) || (rt >= 700 && rt < 800)) return 'bus';
  return 'other';
}

// "25:13:00" → sekunder efter midnatt (GTFS-tid kan passera 24)
export function sekunder(t) {
  if (!t) return null;
  const [h, m, s] = t.split(':');
  return (+h) * 3600 + (+m) * 60 + (+s || 0);
}

export function km(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const x = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(x));
}
