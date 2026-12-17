// Röktest av en byggd datarelease. Körs med DATA=<ut-mapp> npm test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DATA = process.env.DATA;
const las = f => JSON.parse(readFileSync(join(DATA, f), 'utf8'));
const opt = { skip: !DATA && 'DATA ej satt' };

test('meta.json: schema 1 och alla filer', opt, () => {
  const m = las('meta.json');
  assert.equal(m.schema, 1);
  for (const f of ['lines.json', 'stops.json', 'shapes.geojson', 'idmap.json']) assert.ok(m.filer[f]?.bytes > 1000, f);
});

test('linjer: tunnelbana, pendeltåg, grenar och varianter', opt, () => {
  const L = new Map(las('lines.json').linjer.map(l => [l.id, l]));
  for (const id of ['metro:10', 'metro:13', 'metro:14', 'metro:17', 'train:40', 'train:43', 'tram:30', 'tram:27', 'bus:1', 'ferry:80']) assert.ok(L.has(id), id);
  assert.equal(L.get('metro:14').namn, 'Röda linjen');
  assert.ok(L.get('metro:17').riktningar[0].monster.length >= 2, 'gröna linjen har grenar');
  assert.equal(L.get('tram:27S')?.variant_av, 'tram:27');
  assert.equal(L.get('train:43X')?.variant_av, 'train:43');
  for (const l of L.values()) for (const r of l.riktningar) assert.ok(r.monster.length && r.monster[0].stopp.length >= 2, l.id);
});

test('stopområden: Odenplan, Slussen, Stadshagen med lägen', opt, () => {
  const S = las('stops.json');
  for (const n of ['Odenplan', 'Slussen', 'Stadshagen', 'T-Centralen']) {
    const o = S.omraden.filter(x => x.namn === n);
    assert.ok(o.length, n);
    assert.ok(o.some(x => x.lagen.length && x.avgangar > 0), n + ' har lägen och avgångar');
  }
  assert.ok(S.omraden.length > 4000 && S.lagen.length > 8000);
});

test('sträckningar: en per huvudmönster', opt, () => {
  const g = las('shapes.geojson');
  assert.ok(g.features.length > 1000);
  assert.ok(g.features.some(f => f.properties.linje === 'metro:14' && f.geometry.coordinates.length > 20));
});

test('idmap: siter och platser', { skip: (!DATA || !existsSync(join(DATA ?? '', 'sl_sites.json'))) && 'sl_sites.json saknas' }, () => {
  const I = las('idmap.json'), S = las('stops.json');
  const med = Object.values(I.omraden).filter(o => o.site).length;
  assert.ok(med > 0.9 * S.omraden.filter(o => o.id.startsWith('9021001')).length, `bara ${med} med site`);
  const slussen = S.omraden.filter(o => o.namn === 'Slussen').map(o => I.omraden[o.id].site);
  assert.ok(slussen.every(s => s === slussen[0]), 'Slussens stopområden har samma site');
});

test('trips.json: turer kopplade till linjer', opt, () => {
  const T = las('trips.json');
  const n = Object.keys(T.turer).length;
  assert.ok(n > 50000, `bara ${n} turer`);
  const [i, dir] = Object.values(T.turer)[0];
  assert.ok(T.linjer[i] && (dir === 0 || dir === 1));
});
