// Vilka service_id som går ett visst datum (calendar + calendar_dates).
import { rader } from '../packages/gtfs/index.mjs';

const VECKODAG = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export const yyyymmdd = d => d.toISOString().slice(0, 10).replaceAll('-', '');

// Datum (YYYY-MM-DD) i Stockholmstid, förskjutet n dygn.
export function datumIStockholm(n = 0) {
  const s = new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
  return s; // sv-SE ger ÅÅÅÅ-MM-DD
}

// Referensdag: nästa tisdag, onsdag eller torsdag från och med i morgon. Används för "typisk vardag".
export function referensdag() {
  for (let n = 1; n <= 8; n++) {
    const d = datumIStockholm(n);
    const wd = new Date(d + 'T12:00:00Z').getUTCDay();
    if (wd >= 2 && wd <= 4) return d;
  }
  return datumIStockholm(1);
}

export async function aktivaTjanster(dir, datum) {
  const d = datum.replaceAll('-', '');
  const wd = VECKODAG[new Date(datum + 'T12:00:00Z').getUTCDay()];
  const aktiva = new Set();
  for await (const r of rader(dir, 'calendar.txt')) {
    if (r[wd] === '1' && r.start_date <= d && d <= r.end_date) aktiva.add(r.service_id);
  }
  for await (const r of rader(dir, 'calendar_dates.txt')) {
    if (r.date !== d) continue;
    if (r.exception_type === '1') aktiva.add(r.service_id);
    else if (r.exception_type === '2') aktiva.delete(r.service_id);
  }
  return aktiva;
}
