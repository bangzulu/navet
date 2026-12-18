// Gemensamt UI (ui/v1): färger bara som tokens, alla tokens definierade, linjefärger rätt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { linjeInfo } from '../ui/v1/linjer.js';

const DIR = new URL('../ui/v1/', import.meta.url);
const filer = readdirSync(DIR).filter(f => /\.(css|js)$/.test(f));
const las = f => readFileSync(new URL(f, DIR), 'utf8');
const css = las('sl-stil.css');
const rot = css.slice(css.indexOf(':root{'), css.indexOf('\n}\n', css.indexOf(':root{')));

test('ui: hex-färger finns bara i :root i sl-stil.css', () => {
  const utanRot = css.replace(rot, '');
  assert.deepEqual(utanRot.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], 'sl-stil.css utanför :root');
  for (const f of filer.filter(f => f.endsWith('.js'))) {
    const hex = las(f).replace(/&#39;|&#\d+;/g, '').match(/(?<![\w&])#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?\b(?![\w-])/g) || [];
    assert.deepEqual(hex, [], f);
  }
});

test('ui: alla tokens som används är definierade', () => {
  const definierade = new Set([...rot.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]).concat(['--lc', '--lt', '--c', '--x']));
  for (const f of filer) {
    const anvanda = [...las(f).matchAll(/var\((--[\w-]+)/g), ...las(f).matchAll(/['"](--[\w-]+)['"]/g)].map(m => m[1]);
    for (const t of anvanda) assert.ok(definierade.has(t), `${f}: ${t} saknas i :root`);
  }
});

test('ui: linjeInfo', () => {
  assert.equal(linjeInfo({ id: 'metro:14' }).bg, 'var(--tb-rod)');
  assert.equal(linjeInfo({ mode: 'SUBWAY', linje: '17' }).bg, 'var(--tb-gron)');
  assert.equal(linjeInfo({ trafikslag: 'metro', linje: '10' }).bg, 'var(--tb-bla)');
  assert.equal(linjeInfo({ mode: 'RAIL', linje: '41' }).namn, 'Pendeltåg');
  assert.equal(linjeInfo({ mode: 'RAIL', linje: '28' }).bg, 'var(--roslagsbanan)');
  assert.equal(linjeInfo({ mode: 'TRAM', linje: '30' }).fg, 'var(--tvarbanan-ink)');
  assert.equal(linjeInfo({ id: 'ferry:80@2071' }).linje, '80');
  assert.equal(linjeInfo({ mode: 'BUS', linje: '4' }).bokstav, 'B');
});

test('ui: shadcn-registret är byggt från sl-stil.css', async () => {
  const { byggRegister } = await import('../ui/shadcn/bygg.mjs');
  for (const [namn, data] of Object.entries(byggRegister())) {
    const fil = JSON.parse(readFileSync(new URL(`../ui/shadcn/r/${namn}`, import.meta.url), 'utf8'));
    assert.deepEqual(fil, data, `ui/shadcn/r/${namn} är inaktuell – kör node ui/shadcn/bygg.mjs`);
  }
  const t = byggRegister()['sl-tema.json'].cssVars;
  for (const tema of [t.light, t.dark]) for (const [k, v] of Object.entries(tema)) if (k !== 'radius') assert.match(v, /^#([0-9a-f]{3}){1,2}$/i, k);
});
