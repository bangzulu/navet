// Regressionstest för platsuppslaget (/v1/places): frågor som gav fel träffar och vad som ska komma först.
//   node tools/platsfel.mjs                       mot navet-api.fly.dev
//   node tools/platsfel.mjs https://…            mot en annan server
//   node tools/platsfel.mjs --lokal ../typeahead  lokalt: navets Platsuppslag + typeaheads sökmotor och data
import { join, resolve } from 'node:path';
import { Platsuppslag } from '../packages/places/index.mjs';

// Terminal 5 = hållplatsen Sky City (SL: Sky City/Terminal 4 och 5)
const t5 = r => /^(Arlanda|Sky City)/.test(r.name) && /terminal (4 och )?5/i.test(`${r.name} ${r.alias || ''}`);
const FALL = [
  { q: 'Arlanda Terminal 5', forst: t5, text: 'Arlanda terminal 5 (Sky City)', ocksa: [[rs => !rs.some(r => /knivsta/i.test(r.name)), 'ingen Knivsta']] },
  { q: 'Arlanda', forst: r => r.name === 'Arlanda central', text: 'Arlanda central',
    ocksa: [[rs => !rs.some(r => /knivsta/i.test(r.name)), 'ingen Knivsta'],
      [rs => ['Arlanda terminal 2 och 3', 'Arlanda terminal 4'].every(n => rs.slice(0, 5).some(r => r.name === n)) &&
        rs.slice(0, 5).some(t5), 'terminal 2/3, 4 och 5 bland de fem första']] },
  { q: 'Tyresö centrum', forst: r => r.name === 'Tyresö centrum', text: 'Tyresö centrum' },
  { q: 'Västertorpsvägen 101', forst: r => r.name === 'Västertorpsvägen 101', text: 'Västertorpsvägen 101 (finns i data)' },
  { q: 'Västertorpsvägen 100', forst: r => /^Västertorpsvägen \d+/.test(r.name) && r.type === 'address', text: 'Västertorpsvägen med närmaste nummer (100 finns inte i OSM)' },
  { q: 'Karolinska universitetssjukhuset Solna', forst: r => r.name === 'Karolinska universitetssjukhuset', text: 'Karolinska universitetssjukhuset',
    ocksa: [[rs => rs.findIndex(r => /akuten/i.test(r.name)) !== 0, 'avdelningar efter sjukhuset']] },
];

const arg = process.argv[2];
let sok;
if (arg === '--lokal') {
  const ta = resolve(process.argv[3] || '../typeahead');
  const p = new Platsuppslag({ sokmotor: join(ta, 'web/search.js'), katalog: join(ta, 'web') });
  sok = async q => p.sok(new URLSearchParams({ q, limit: '8' })).results;
} else {
  const bas = (arg || 'https://navet-api.fly.dev').replace(/\/$/, '');
  sok = async q => (await (await fetch(`${bas}/v1/places?${new URLSearchParams({ q, limit: '8' })}`)).json()).results;
}

let fel = 0;
for (const f of FALL) {
  const rs = await sok(f.q);
  const brister = [];
  if (!rs[0] || !f.forst(rs[0])) brister.push(`första träff ska vara ${f.text}`);
  for (const [ok, text] of f.ocksa || []) if (!ok(rs)) brister.push(text);
  fel += brister.length > 0;
  console.log(`${brister.length ? 'FEL' : 'OK '}  ${f.q.padEnd(40)} → ${rs.slice(0, 4).map(r => r.name + (r.alias ? ` (${r.alias})` : '')).join(' · ')}`);
  for (const b of brister) console.log(`       ${b}`);
}
console.log(`\n${FALL.length - fel} av ${FALL.length} rätt`);
process.exitCode = fel ? 1 : 0;
