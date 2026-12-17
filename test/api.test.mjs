// Enhetstester för navet-api:s delar (körs utan nätverk).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Kvotvakt } from '../packages/realtime/index.mjs';
import { normalisera, kategori, rubrikOchText, arAkut } from '../packages/alerts/index.mjs';

test('kvotvakt: hink med polletter och hårt tak', () => {
  let t = new Date('2026-12-10T12:00:00Z');
  const v = new Kvotvakt({ budget: 1000, reserv: 100, kapacitet: 5, nu: () => t });
  for (let i = 0; i < 5; i++) assert.equal(v.ta(), true);
  assert.equal(v.ta(), false, 'tom hink');
  t = new Date(t.getTime() + 3 * 3600e3);            // 900/(31*86400) per s * 10800 s ≈ 3,6 polletter
  assert.equal(v.ta(), true); assert.equal(v.ta(), true); assert.equal(v.ta(), true);
  assert.equal(v.ta(), false);
  v.s.anvant = 900;                                   // budget − reserv nådd
  t = new Date(t.getTime() + 24 * 3600e3);
  assert.equal(v.ta(), false, 'hårt tak');
  t = new Date('2027-01-01T00:30:00Z');               // ny månad
  assert.equal(v.ta(), true);
  assert.equal(v.status().anvant, 1);
});

test('störningar: kategori, rubrik, akut och linjer', () => {
  const nu = Math.round(Date.parse('2026-12-17T12:00:00Z') / 1000);
  const d = {
    deviation_case_id: 123,
    publish: { from: '2026-12-17T11:30:00+01:00', upto: '2026-12-17T16:00:00+01:00' },
    priority: { importance_level: 5 },
    message_variants: [{ language: 'sv', header: 'Unv-Kår', details: 'Inställd trafik mellan Stockholms östra och Kragstalund. Ersättningsbussar ordnas.' }],
    scope: { lines: [{ id: 27, designation: '27', transport_mode: 'TRAM' }], stop_areas: [{ id: 10151, name: 'Odenplan' }] },
    categories: [],
  };
  const s = normalisera(d, nu, new Set(['tram:27']));
  assert.equal(s.kategori, 'trafik');
  assert.equal(s.akut, true);
  assert.equal(s.rubrik, 'Inställd trafik mellan Stockholms östra och Kragstalund');
  assert.equal(s.text, 'Ersättningsbussar ordnas.');
  assert.deepEqual(s.linjer.map(l => l.id), ['tram:27']);
  assert.equal(s.stopomraden[0].id, '9021001010151000');
  assert.equal(kategori({ rubrik: 'Trygghetsutrop ombord', text: 'Förseningar kan förekomma', viktighet: 5 }), 'info');
  assert.equal(kategori({ rubrik: 'Hissen ur funktion', text: '', viktighet: 2 }), 'tillganglighet');
  assert.equal(kategori({ rubrik: 'Vagnbrist', text: '', viktighet: 2, anlaggning: false }), 'info');
  assert.deepEqual(rubrikOchText('Förseningar', 'Förseningar. På grund av signalfel.'), ['Förseningar', 'På grund av signalfel.']);
  assert.equal(arAkut(nu - 3600, nu + 30 * 86400, nu), false);
  const enskild = normalisera({ ...d, message_variants: [{ language: 'sv', header: 'Försenad avgång', details: 'Tåget från Käppala kl 15:38 mot Ropsten är försenat.' }] }, nu);
  assert.equal(enskild.enskild_avgang, true);
});
