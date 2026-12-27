// navet-api: realtid (med kvotvakt), störningar, platsuppslag och datareleasen med CORS. Inga ramverk.
//
//   GET /v1/rt/TripUpdates.pb | VehiclePositions.pb | ServiceAlerts.pb   rå GTFS-RT (samma format som Trafiklab)
//   GET /v1/rt/snapshot                                                   fordon (avkodade) + antal turer
//   GET /v1/rt/stream                                                     SSE: snapshot när ny data finns
//   GET /v1/alerts?linje=metro:14&trafikslag=metro&site=9192&stopomrade=…&kategori=trafik
//   GET /v1/places?q=…&types=stop,poi,address,extra,line   (alias /api/places, samma svar som platsuppslag.fly.dev; debug=1 ger alla fält)
//   GET /platsuppslag/                                                    platsuppslagets testbänk (ui/platsuppslag/)
//   GET /v1/data/<fil>                                                    datareleasens filer (lines.json …)
//   GET /ui/v1/<fil>                                                      gemensamt UI (sl-stil.css, komponenter.js …)
//   POST /v1/bevakningar                    linjebevakning (störningar till ntfy) → { id, nyckel, … }
//   GET|PUT|DELETE /v1/bevakningar/<id>     med huvudet x-nyckel
//   POST /v1/bevakningar/testa { ntfy }      provavisering
//   GET /v1/bevakningar/kontroll            väcker navet och kontrollerar (GitHub Actions var 10:e minut, räknas inte som besök)
//   GET /status, /health
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname, normalize, extname, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { Kvotvakt, Flode } from '../../packages/realtime/index.mjs';
import { Storningar } from '../../packages/alerts/index.mjs';
import { Platsuppslag, hamtaData } from '../../packages/places/index.mjs';
import { Bevakningar } from '../../packages/bevakning/index.mjs';

const require = createRequire(import.meta.url);
const { transit_realtime: RT } = require('gtfs-realtime-bindings');
const HAR = dirname(fileURLToPath(import.meta.url));
const PORT = +process.env.PORT || 8080;
const DATA = process.env.DATA_DIR || join(HAR, 'data');
const RELEASE = process.env.NAVET_RELEASE || 'https://github.com/bangzulu/navet/releases/latest/download/';
const SOKMOTOR = process.env.SOKMOTOR || join(HAR, 'vendor', 'search.cjs');
const NYCKEL = process.env.TRAFIKLAB_RT_KEY || '';
const UI = process.env.UI_DIR || join(HAR, '..', '..', 'ui');
const RT_URL = 'https://opendata.samtrafiken.se/gtfs-rt/sl/';
const DATAFILER = ['meta.json', 'lines.json', 'stops.json', 'trips.json', 'shapes.geojson', 'idmap.json', 'sl_sites.json', 'sl_stop_points.json', 'places.json'];
mkdirSync(DATA, { recursive: true });
const start = Date.now();
// Stängs av efter IDLE_MIN minuter utan anrop (Flys hälsokontroll räknas inte). Fly startar maskinen igen vid nästa anrop.
const IDLE_MIN = +(process.env.IDLE_MIN || 0);
// Startad utan besök (t.ex. av bevakningarnas väckning var 10:e minut): stäng av efter 1–2 min i stället för IDLE_MIN,
// annars blir navet vaket nästan hela dygnet. Riktiga anrop och aktiva bevakningar håller det uppe som vanligt.
let senastAnrop = Date.now() - Math.max(0, IDLE_MIN - 1) * 60000;
const logg = (...a) => console.log(new Date().toISOString(), ...a);

// --- Datareleasen ----------------------------------------------------------------------------
const REL = join(DATA, 'release');
mkdirSync(REL, { recursive: true });
let release = { meta: null, linjer: [], linjeAvRoute: new Map(), linjeIds: new Set(), turer: {}, turLinjer: [], idmap: { omraden: {}, siter: {} } };

async function hamtaRelease() {
  let meta;
  try {
    meta = await (await fetch(RELEASE + 'meta.json', { signal: AbortSignal.timeout(30000) })).json();
  } catch (e) { logg('release: meta.json gick inte att hämta', e.message); }
  const lokal = existsSync(join(REL, 'meta.json')) ? JSON.parse(readFileSync(join(REL, 'meta.json'), 'utf8')) : null;
  if (meta && meta.byggd !== lokal?.byggd) {
    for (const f of DATAFILER) {
      try {
        const r = await fetch(RELEASE + f, { signal: AbortSignal.timeout(120000) });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        writeFileSync(join(REL, f), Buffer.from(await r.arrayBuffer()));
      } catch (e) { logg('release:', f, e.message); }
    }
    logg('release: hämtade', meta.byggd, meta.gtfs?.version);
  }
  const las = f => { try { return JSON.parse(readFileSync(join(REL, f), 'utf8')); } catch { return null; } };
  const L = las('lines.json')?.linjer || [];
  release = {
    meta: las('meta.json'), linjer: L,
    linjeAvRoute: new Map(L.flatMap(l => l.route_ids.map(r => [r, l.id]))),
    linjeIds: new Set(L.map(l => l.id)),
    turer: las('trips.json')?.turer || {}, turLinjer: las('trips.json')?.linjer || [],
    idmap: las('idmap.json') || { omraden: {}, siter: {} },
  };
  gzCache.clear();
  platser?.satLinjer(L);
}

// --- Realtid ---------------------------------------------------------------------------------
const vakt = new Kvotvakt({ fil: join(DATA, 'kvot.json'), budget: +process.env.RT_BUDGET || 30000 });
const avkoda = buf => RT.FeedMessage.toObject(RT.FeedMessage.decode(buf), { longs: Number, enums: String });
const floden = Object.fromEntries([['TripUpdates', 30], ['VehiclePositions', 30], ['ServiceAlerts', 120]].map(([namn, s]) =>
  [namn, new Flode({ namn, url: RT_URL + namn + '.pb', nyckel: NYCKEL, minIntervall: +process.env[`RT_${namn.toUpperCase()}_S`] || s, vakt, katalog: join(DATA, 'rt'), avkoda })]));

// Snapshot byggs om bara när något flöde eller releasen är ny; JSON och gzip sparas för samma nyckel
// så att många klienter (SSE och vanliga anrop) inte serialiserar och komprimerar samma data om och om igen.
let snapshotCache = { nyckel: '', data: null, json: null, gz: null };
const snapshotJson = () => snapshotCache.json ??= JSON.stringify(snapshotCache.data);
const snapshotGz = () => snapshotCache.gz ??= gzipSync(snapshotJson());
async function snapshot() {
  await Promise.all([floden.VehiclePositions.hamta(), floden.TripUpdates.hamta()]);
  const vp = floden.VehiclePositions, tu = floden.TripUpdates;
  const nyckel = `${vp.hamtad}-${tu.hamtad}-${release.meta?.byggd}`;
  if (snapshotCache.nyckel === nyckel) return snapshotCache.data;
  const v = vp.avkodat(), t = tu.avkodat();
  const fordon = (v?.entity || []).filter(e => e.vehicle?.position).map(({ vehicle: x }) => {
    const tur = release.turer[x.trip?.tripId];
    return {
    fordon: x.vehicle?.id || null, trip_id: x.trip?.tripId || null, route_id: x.trip?.routeId || null,
    linje: (tur && release.turLinjer[tur[0]]) || release.linjeAvRoute.get(x.trip?.routeId) || null,
    direction_id: x.trip?.directionId ?? (tur ? tur[1] : null),
    lat: +x.position.latitude.toFixed(6), lon: +x.position.longitude.toFixed(6),
    bearing: x.position.bearing ?? null, hastighet: x.position.speed ?? null,
    stop_id: x.stopId || null, status: x.currentStatus || null, tid: x.timestamp || null,
    };
  });
  const tus = (t?.entity || []).filter(e => e.tripUpdate);
  const data = {
    vehicle_positions: { hamtad: vp.hamtad ? new Date(vp.hamtad).toISOString() : null, feed_tid: v?.header?.timestamp || null },
    trip_updates: {
      hamtad: tu.hamtad ? new Date(tu.hamtad).toISOString() : null, feed_tid: t?.header?.timestamp || null,
      turer: tus.length, installda: tus.filter(e => e.tripUpdate.trip?.scheduleRelationship === 'CANCELED').length,
    },
    fordon,
  };
  snapshotCache = { nyckel, data, json: null, gz: null };
  return data;
}

// SSE: medan någon är ansluten hämtas data i flödenas takt (kvotvakten bestämmer).
const sse = new Set();
setInterval(async () => {
  if (!sse.size) return;
  try {
    await snapshot();
    const id = snapshotCache.nyckel;
    for (const k of sse) if (k.senast !== id) { k.senast = id; k.res.write(`event: snapshot\nid: ${id}\ndata: ${snapshotJson()}\n\n`); }
    for (const k of sse) k.res.write(': ping\n\n');
  } catch (e) { logg('sse', e.message); }
}, 15000).unref();

// --- Störningar och platser ------------------------------------------------------------------
const storningar = new Storningar();
let platser = null;
async function laddaPlatser() {
  const kat = join(DATA, 'platser');
  try { await hamtaData(kat); } catch (e) { logg('platser: hämtning misslyckades', e.message); }
  try {
    const t = performance.now();
    const ny = new Platsuppslag({ sokmotor: SOKMOTOR, katalog: kat, linjer: release.linjer });
    platser = ny;
    logg('platser: index', JSON.stringify(ny.index.counts), Math.round(performance.now() - t), 'ms');
  } catch (e) { logg('platser: kunde inte bygga index', e.message); }
}

// --- Linjebevakningar (ntfy) ---------------------------------------------------------------
// Sparas på volymen. Medan någon bevakning är aktiv (restiden, och 30 min före) kontrolleras de varje minut
// och navet stängs inte av; annars väcker GitHub Actions navet var 10:e minut (/v1/bevakningar/kontroll).
const bevakningar = new Bevakningar({ fil: join(DATA, 'bevakningar.json'), logg });
const hamtaTrafik = () => storningar.lista({ kategori: ['trafik'], linjeIds: release.linjeIds });
let kontrollPagar = null;
const kontrollera = () => kontrollPagar ??= bevakningar.kontrollera(hamtaTrafik)
  .catch(e => { logg('bevakningar', e.message); return { fel: e.message }; }).finally(() => { kontrollPagar = null; });
setInterval(() => { if (bevakningar.aktiv()) kontrollera(); }, 60000).unref();

async function lasJson(req, max = 64 * 1024) {
  let n = 0; const delar = [];
  for await (const d of req) { n += d.length; if (n > max) throw Object.assign(new Error('för stort'), { status: 413 }); delar.push(d); }
  try { return JSON.parse(Buffer.concat(delar).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('ogiltig JSON'), { status: 400 }); }
}

// --- HTTP ------------------------------------------------------------------------------------
const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-hamtad, x-alder' };
const gzCache = new Map();
function svara(req, res, status, body, typ = 'application/json; charset=utf-8', extra = {}) {
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { 'content-type': typ, ...CORS, ...extra };
  if (buf.length > 1024 && /gzip/.test(req.headers['accept-encoding'] || '') && !typ.includes('protobuf')) {
    buf = gzipSync(buf); h['content-encoding'] = 'gzip'; h.vary = 'accept-encoding';
  }
  res.writeHead(status, h); res.end(buf);
}
const lista = v => (v ? v.split(',').map(s => s.trim()).filter(Boolean) : null);

// Gemensamt UI: filerna i ui/ (ingår i imagen). Kort cache så att en ändring når alla prototyper inom några minuter.
const UI_TYP = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const uiCache = new Map();
function uiFil(p) {
  if (p === '/ui' || p === '/ui/') return { flytta: '/ui/v1/' };
  let rel = decodeURIComponent(p.slice('/ui/'.length));
  if (rel.endsWith('/') || /^v\d+$/.test(rel)) return rel.endsWith('/') ? uiFilLas(rel + 'index.html') : { flytta: `/ui/${rel}/` };
  return uiFilLas(rel);
}
function uiFilLas(rel) {
  const fil = normalize(join(UI, rel));
  if (!fil.startsWith(UI + sep) || !UI_TYP[extname(fil)]) return null;
  let c = uiCache.get(fil);
  if (!c) {
    try { if (!statSync(fil).isFile()) return null; } catch { return null; }
    const buf = readFileSync(fil);
    c = { buf, gz: gzipSync(buf), etag: `"${createHash('sha1').update(buf).digest('base64url').slice(0, 16)}"`, typ: UI_TYP[extname(fil)] };
    uiCache.set(fil, c);
  }
  return c;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p !== '/health' && p !== '/v1/bevakningar/kontroll') senastAnrop = Date.now();
  try {
    // Testbänkens testfall underhålls i typeahead-repot och hämtas hit med platsdatan (packages/places)
    if (p === '/ui/platsuppslag/tests.txt') {
      try { return svara(req, res, 200, readFileSync(join(DATA, 'platser', 'tests.txt')), 'text/plain; charset=utf-8', { 'cache-control': 'no-cache' }); }
      catch { return svara(req, res, 404, { fel: 'testfallen är inte hämtade ännu' }); }
    }
    if (p === '/ui' || p.startsWith('/ui/')) {
      const f = uiFil(p);
      if (!f) return svara(req, res, 404, { fel: 'finns inte' });
      if (f.flytta) { res.writeHead(301, { location: f.flytta, ...CORS }); return res.end(); }
      const h = { 'content-type': f.typ, etag: f.etag, 'cache-control': 'public, max-age=300, stale-while-revalidate=86400', vary: 'accept-encoding', ...CORS };
      if (req.headers['if-none-match'] === f.etag) { res.writeHead(304, h); return res.end(); }
      const gz = /gzip/.test(req.headers['accept-encoding'] || '');
      res.writeHead(200, gz ? { ...h, 'content-encoding': 'gzip' } : h);
      return res.end(req.method === 'HEAD' ? undefined : gz ? f.gz : f.buf);
    }
    if (p !== '/health' && p !== '/api/health') await releaseKlar;
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS' }); return res.end(); }

    const m = p.match(/^\/v1\/rt\/(TripUpdates|VehiclePositions|ServiceAlerts)\.pb$/);
    if (m) {
      const f = floden[m[1]];
      const { buf, hamtad } = await f.hamta();
      if (!buf) return svara(req, res, 503, { fel: f.fel || 'ingen data ännu' });
      return svara(req, res, 200, buf, 'application/x-protobuf', {
        'cache-control': 'no-store', 'x-hamtad': new Date(hamtad).toISOString(), 'x-alder': String(Math.round((Date.now() - hamtad) / 1000)),
      });
    }
    if (p === '/v1/rt/snapshot') {
      await snapshot();
      const gz = /gzip/.test(req.headers['accept-encoding'] || '');
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding', ...CORS, ...(gz ? { 'content-encoding': 'gzip' } : {}) });
      return res.end(gz ? snapshotGz() : snapshotJson());
    }
    if (p === '/v1/rt/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', ...CORS });
      const k = { res, senast: null };
      sse.add(k);
      req.on('close', () => sse.delete(k));
      snapshot().then(() => { k.senast = snapshotCache.nyckel; res.write(`event: snapshot\nid: ${k.senast}\ndata: ${snapshotJson()}\n\n`); }).catch(() => {});
      return;
    }
    if (p === '/v1/alerts') {
      let stopomraden = lista(url.searchParams.get('stopomrade'));
      const siter = lista(url.searchParams.get('site'));
      if (siter) stopomraden = [...(stopomraden || []), ...siter.flatMap(s => release.idmap.siter?.[s]?.omraden || [])];
      const d = await storningar.lista({
        linje: lista(url.searchParams.get('linje')), trafikslag: lista(url.searchParams.get('trafikslag')),
        stopomraden, kategori: lista(url.searchParams.get('kategori')), linjeIds: release.linjeIds,
      });
      return svara(req, res, 200, d, undefined, { 'cache-control': 'no-store' });
    }
    if (p === '/v1/bevakningar/kontroll') {
      if (bevakningar.aktiv()) await kontrollera();
      return svara(req, res, 200, bevakningar.status(), undefined, { 'cache-control': 'no-store' });
    }
    if (p === '/v1/bevakningar/testa' && req.method === 'POST') return svara(req, res, ...(await bevakningar.testa(await lasJson(req))));
    if (p === '/v1/bevakningar' && req.method === 'POST') return svara(req, res, ...bevakningar.skapa(await lasJson(req)));
    const bv = p.match(/^\/v1\/bevakningar\/([\w-]{4,20})$/);
    if (bv) {
      const nyckel = req.headers['x-nyckel'] || '';
      if (req.method === 'GET') return svara(req, res, ...bevakningar.hamta(bv[1], nyckel), undefined, { 'cache-control': 'no-store' });
      if (req.method === 'PUT') return svara(req, res, ...bevakningar.andra(bv[1], nyckel, await lasJson(req)));
      if (req.method === 'DELETE') return svara(req, res, ...bevakningar.taBort(bv[1], nyckel));
    }
    if (p === '/v1/places' || p === '/api/places') {
      if (!platser) return svara(req, res, 503, { fel: 'platsuppslaget laddas' });
      return svara(req, res, 200, platser.sok(url.searchParams), undefined, { 'cache-control': 'no-store' });
    }
    const d = p.match(/^\/v1\/data\/([\w.]+)$/);
    if (d) {
      if (d[1] === 'gtfs.zip') { res.writeHead(302, { location: RELEASE + 'gtfs.zip', ...CORS }); return res.end(); }
      if (!DATAFILER.includes(d[1]) || !existsSync(join(REL, d[1]))) return svara(req, res, 404, { fel: 'okänd fil' });
      let gz = gzCache.get(d[1]);
      if (!gz) { gz = gzipSync(readFileSync(join(REL, d[1]))); gzCache.set(d[1], gz); }
      res.writeHead(200, { 'content-type': d[1].endsWith('json') || d[1].endsWith('geojson') ? 'application/json; charset=utf-8' : 'application/octet-stream',
        'content-encoding': 'gzip', 'cache-control': 'public, max-age=900', ...CORS });
      return res.end(gz);
    }
    if (p === '/health') return svara(req, res, 200, { ok: true });
    // /api/health som platsuppslag.fly.dev gav: antal platser och datans ålder (testbänken visar dem)
    if (p === '/api/health') return platser ? svara(req, res, 200, { ok: true, ...platser.index.counts, ...platser.meta }, undefined, { 'cache-control': 'no-store' })
      : svara(req, res, 503, { fel: 'platsuppslaget laddas' });
    if (p === '/status') return svara(req, res, 200, {
      upptid_s: Math.round((Date.now() - start) / 1000),
      kvot: vakt.status(),
      floden: Object.fromEntries(Object.entries(floden).map(([k, f]) => [k, f.status()])),
      storningar: storningar.status(),
      bevakningar: bevakningar.status(),
      platser: platser?.status() || null,
      release: release.meta ? { byggd: release.meta.byggd, gtfs: release.meta.gtfs?.version, referensdag: release.meta.referensdag } : null,
      sse_klienter: sse.size,
      stangs_om_min: IDLE_MIN ? Math.max(0, Math.round(IDLE_MIN - (Date.now() - senastAnrop) / 60000)) : null,
      nyckel: !!NYCKEL,
    }, undefined, { 'cache-control': 'no-store' });
    // Webbläsare som öppnar roten får landningssidan med alla prototyper
    // Platsuppslagets testbänk (tidigare platsuppslag.fly.dev)
    if (p === '/platsuppslag' || p === '/platsuppslag/') { res.writeHead(302, { location: '/ui/platsuppslag/' + url.search, ...CORS }); return res.end(); }
    if ((p === '/' && /text\/html/.test(req.headers.accept || '')) || p === '/projekt' || p === '/projekt/') {
      res.writeHead(302, { location: '/ui/projekt/', ...CORS }); return res.end();
    }
    if (p === '/') return svara(req, res, 200, { tjanst: 'navet-api', dokumentation: 'https://github.com/bangzulu/navet#navet-api' });
    return svara(req, res, 404, { fel: 'finns inte' });
  } catch (e) {
    if (e.status) { if (!res.headersSent) svara(req, res, e.status, { fel: e.message }); return; }
    logg('fel', p, e.stack || e.message);
    if (!res.headersSent) svara(req, res, 500, { fel: 'internt fel' });
  }
});

// Servern svarar direkt (UI och hälsa); övriga anrop väntar tills releasen är inläst.
const releaseKlar = hamtaRelease().catch(e => logg('release', e.message));
server.listen(PORT, () => logg(`navet-api på :${PORT}, nyckel ${NYCKEL ? 'finns' : 'saknas'}`));
laddaPlatser();
if (IDLE_MIN) setInterval(() => {
  if (sse.size || bevakningar.aktiv() || Date.now() - senastAnrop < IDLE_MIN * 60000) return;   // vaken under bevakade restider
  logg(`inga anrop på ${IDLE_MIN} min, stänger av (Fly startar igen vid nästa anrop)`);
  server.close(); process.exit(0);
}, 60000).unref();
setInterval(() => hamtaRelease().catch(e => logg('release', e.message)), 3 * 3600e3).unref();
// Platsuppslagets data byggs om varje natt i typeahead-repot; läs om den en gång per dygn kl ~06.
setInterval(() => { const h = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit' }); if (h === '06') laddaPlatser(); }, 3600e3).unref();
