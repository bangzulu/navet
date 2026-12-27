// Linjebevakningar (packages/bevakning): urval av störningar, tider och aviseringar till ntfy (utan nätverk).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bevakningar, validera, aktivNu, traffar, lokal } from '../packages/bevakning/index.mjs';

const GRUND = {
  namn: 'Till jobbet', ntfy: { amne: 'test-amne-123' }, dagar: [1, 2, 3, 4, 5], fran: '07:30', till: '08:15',
  strackor: [{ linje: 'metro:14', namn: 'Tunnelbana 14', hallplatser: ['Gullmarsplan', 'Skanstull', 'Medborgarplatsen', 'Slussen', 'Gamla stan', 'T-Centralen'] }],
};
const st = (o = {}) => ({ id: '1', rubrik: 'Signalfel', text: 'Förseningar', kategori: 'trafik', enskild_avgang: false,
  linjer: [{ id: 'metro:14' }], stopomraden: [], fran: null, till: null, ...o });
// Måndag 4 januari 2027 kl 07:40 svensk tid (= 06:40 UTC)
const MAN_0740 = new Date('2027-01-04T06:40:00Z');

test('bevakning: validering', () => {
  assert.equal(validera({ ...GRUND, ntfy: { amne: 'kort' } })[0], 'ntfy-ämnet ska vara 6–64 tecken (bokstäver, siffror, - och _)');
  assert.ok(validera({ ...GRUND, fran: '09:00' })[0]);
  assert.ok(validera({ ...GRUND, dagar: [] })[0]);
  assert.ok(validera({ ...GRUND, ntfy: { amne: 'test-amne-123', server: 'http://osäkert' } })[0]);
  const [fel, b] = validera(GRUND);
  assert.equal(fel, null);
  assert.equal(b.ntfy.server, 'https://ntfy.sh');
});

test('bevakning: aktiv 30 min före till slutet, rätt veckodagar', () => {
  const [, b] = validera(GRUND);
  assert.deepEqual(lokal(MAN_0740), { dag: '2027-01-04', veckodag: 1, minut: 7 * 60 + 40 });
  assert.equal(aktivNu(b, lokal(MAN_0740)), true);
  assert.equal(aktivNu(b, lokal(new Date('2027-01-04T06:05:00Z'))), true, '07:05 (25 min före)');
  assert.equal(aktivNu(b, lokal(new Date('2027-01-04T05:55:00Z'))), false, '06:55');
  assert.equal(aktivNu(b, lokal(new Date('2027-01-04T07:20:00Z'))), false, '08:20');
  assert.equal(aktivNu(b, lokal(new Date('2027-01-09T06:40:00Z'))), false, 'lördag');
});

test('bevakning: rätt linje, rätt sträcka, bara trafik', () => {
  const [, b] = validera(GRUND);
  const l = lokal(MAN_0740);
  assert.equal(traffar(b, [st()], l).length, 1, 'hela linjen');
  assert.equal(traffar(b, [st({ stopomraden: [{ namn: 'Slussen' }] })], l).length, 1, 'på sträckan');
  assert.equal(traffar(b, [st({ stopomraden: [{ namn: 'Mörby centrum' }] })], l).length, 0, 'utanför sträckan');
  assert.equal(traffar(b, [st({ linjer: [{ id: 'metro:13' }] })], l).length, 0, 'annan linje');
  assert.equal(traffar(b, [st({ kategori: 'tillganglighet' })], l).length, 0, 'hiss');
  assert.equal(traffar(b, [st({ enskild_avgang: true })], l).length, 0, 'enskild avgång');
  // hållplatsändringar bara där man kliver på eller av
  assert.equal(traffar(b, [st({ rubrik: 'Indragen hållplats', stopomraden: [{ namn: 'Slussen' }] })], l).length, 0, 'förbi');
  assert.equal(traffar(b, [st({ rubrik: 'Hållplats Gullmarsplan flyttad', stopomraden: [{ namn: 'Gullmarsplan' }] })], l).length, 1, 'påstigning');
  assert.equal(traffar(b, [st({ rubrik: 'Indragen hållplats' })], l).length, 0, 'utan hållplats');
  // slutar 07:20, resan börjar 07:30
  assert.equal(traffar(b, [st({ till: Date.parse('2027-01-04T06:20:00Z') / 1000 })], l).length, 0, 'över före resan');
});

test('bevakning: avisering en gång, uppdatering, klart efter tre missar', async () => {
  const skickat = [];
  const B = new Bevakningar({ skicka: async (n, m) => { skickat.push([n.amne, m.titel]); } });
  const [kod, ny] = B.skapa(GRUND);
  assert.equal(kod, 201);
  assert.ok(ny.nyckel && ny.id);
  assert.equal(B.hamta(ny.id, 'fel')[0], 404);
  assert.equal(B.hamta(ny.id, ny.nyckel)[1].skickat, undefined, 'intern data skickas inte ut');
  let lista = [st()];
  const hamta = async () => ({ tillganglig: true, storningar: lista });
  await B.kontrollera(hamta, MAN_0740);
  await B.kontrollera(hamta, MAN_0740);
  assert.deepEqual(skickat, [['test-amne-123', 'Tunnelbana 14: Signalfel']]);
  lista = [st({ rubrik: 'Signalfel vid Skanstull' })];
  await B.kontrollera(hamta, MAN_0740);
  assert.equal(skickat.at(-1)[1], 'Uppdaterat: Tunnelbana 14: Signalfel vid Skanstull');
  lista = [];
  for (let i = 0; i < 3; i++) await B.kontrollera(hamta, MAN_0740);
  assert.equal(skickat.at(-1)[1], 'Klart: Tunnelbana 14');
  assert.equal(skickat.length, 3);
  // samma störning nästa dag: ingen ny avisering
  lista = [st({ id: '5', rubrik: 'Avstängt tillsvidare' })];
  await B.kontrollera(hamta, MAN_0740);
  await B.kontrollera(hamta, new Date('2027-01-05T06:40:00Z'));
  assert.equal(skickat.length, 4);
  // inte aktiv (lördag): inget hämtas
  let hamtat = false;
  await B.kontrollera(async () => { hamtat = true; return { tillganglig: true, storningar: [st({ id: '2' })] }; }, new Date('2027-01-09T06:40:00Z'));
  assert.equal(hamtat, false);
  assert.equal(B.taBort(ny.id, ny.nyckel)[0], 200);
  assert.equal(B.status().antal, 0);
});
