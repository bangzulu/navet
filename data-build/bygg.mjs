// Nattligt bygge av navets datarelease.
//   node data-build/bygg.mjs <uppackad-gtfs> <ut-mapp>
// Valfria indata (läggs i ut-mappen av workflowen innan bygget, eller anges med miljövariabler):
//   SL_SITES (sl_sites.json), SL_STOP_POINTS (sl_stop_points.json), PLATSER (places.json från platsuppslaget)
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { lasAlla } from '../packages/gtfs/index.mjs';
import { aktivaTjanster, referensdag, datumIStockholm } from './kalender.mjs';
import { byggLinjer } from './linjer.mjs';
import { byggStrackningar } from './strackningar.mjs';
import { byggIdmap } from './idmap.mjs';

const [gtfs, ut] = process.argv.slice(2);
if (!gtfs || !ut) { console.error('Användning: node data-build/bygg.mjs <gtfs-mapp> <ut-mapp>'); process.exit(1); }
mkdirSync(ut, { recursive: true });
const t0 = Date.now();
const logg = s => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s  ${s}`);
const skriv = (fil, data) => writeFileSync(join(ut, fil), JSON.stringify(data) + '\n');
const lasValfri = (miljo, fil) => {
  const p = process.env[miljo] || join(ut, fil);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
};

const info = (await lasAlla(gtfs, 'feed_info.txt'))[0] || {};
const ref = referensdag();
const aktiva = await aktivaTjanster(gtfs, ref);
logg(`referensdag ${ref}: ${aktiva.size} aktiva service_id`);

const { linjer, omraden, lagen, behovdaShapes, turer } = await byggLinjer(gtfs, aktiva);
logg(`${linjer.length} linjer, ${omraden.length} stopområden, ${lagen.length} lägen`);
skriv('lines.json', { schema: 1, referensdag: ref, linjer });
skriv('stops.json', { schema: 1, referensdag: ref, omraden, lagen });
skriv('trips.json', { schema: 1, ...turer });

const geo = await byggStrackningar(gtfs, behovdaShapes, linjer);
logg(`${geo.features.length} sträckningar`);
writeFileSync(join(ut, 'shapes.geojson'), JSON.stringify(geo) + '\n');

const siter = lasValfri('SL_SITES', 'sl_sites.json');
const stoppunkter = lasValfri('SL_STOP_POINTS', 'sl_stop_points.json');
const platserFil = lasValfri('PLATSER', 'places.json');
const idmap = byggIdmap({ omraden, siter: siter || [], stoppunkter: stoppunkter || [], platser: platserFil?.places || [], idag: datumIStockholm() });
const medSite = Object.values(idmap.omraden).filter(o => o.site).length;
logg(`idmap: ${medSite}/${omraden.length} stopområden med SL-site${siter ? '' : ' (sl_sites.json saknas)'}`);
skriv('idmap.json', { schema: 1, ...idmap });

// meta.json sist, med storlek och kontrollsumma för alla filer
const filer = {};
for (const f of ['lines.json', 'stops.json', 'trips.json', 'shapes.geojson', 'idmap.json', 'sl_sites.json', 'sl_stop_points.json', 'places.json']) {
  const p = join(ut, f);
  if (!existsSync(p)) continue;
  filer[f] = { bytes: statSync(p).size, sha256: createHash('sha256').update(readFileSync(p)).digest('hex') };
}
const meta = {
  schema: 1,
  byggd: new Date().toISOString(),
  referensdag: ref,
  gtfs: { version: info.feed_version || null },
  antal: { linjer: linjer.length, omraden: omraden.length, lagen: lagen.length, strackningar: geo.features.length },
  filer,
};
skriv('meta.json', meta);
logg('klart');
