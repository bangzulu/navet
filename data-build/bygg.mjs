// Nattligt bygge av navets datarelease.
//   node data-build/bygg.mjs <uppackad-gtfs> <ut-mapp>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lasAlla } from '../packages/gtfs/index.mjs';

const [gtfs, ut] = process.argv.slice(2);
if (!gtfs || !ut) { console.error('Användning: node data-build/bygg.mjs <gtfs-mapp> <ut-mapp>'); process.exit(1); }
mkdirSync(ut, { recursive: true });

const info = (await lasAlla(gtfs, 'feed_info.txt'))[0] || {};
const meta = {
  schema: 1,
  byggd: new Date().toISOString(),
  gtfs: { version: info.feed_version || null, fran: info.feed_start_date || null, till: info.feed_end_date || null },
  filer: {},
};
writeFileSync(join(ut, 'meta.json'), JSON.stringify(meta, null, 1) + '\n');
console.log('meta.json', meta.gtfs);
