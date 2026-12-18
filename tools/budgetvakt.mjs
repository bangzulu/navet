// Budgetvakt för Fly (Pay As You Go har inget kostnadstak). Körs varje timme av .github/workflows/budget.yml.
//
// Räknar månadens kostnad genom att varje körning lägga till (tid sedan förra körningen) × timpriset för de maskiner
// som är igång just nu, plus volymer. Priserna är Flys listpriser (iad) med ett regionpåslag, så uppskattningen
// hellre är för hög än för låg.
//   ≥ VARNA  (80 %)  → GitHub-issue (mejl till dig)
//   ≥ 100 %          → stänger av allt utom BEHALL (OTP, spårkartan, platsuppslaget …)
//   ≥ STOPPA_ALLT    → stänger av allt
// "Stänga av" = stoppa maskinen och spärra den (cordon), så att Flys proxy inte startar den igen vid nästa anrop.
// Ny månad → spärrarna hävs och maskiner som var igång startas igen.
//
//   node tools/budgetvakt.mjs <state.json>      (FLY_API_TOKEN, BUDGET_KR …; TORRKORNING=1 ändrar inget)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = 'https://api.machines.dev/v1';
const TOKEN = process.env.FLY_API_TOKEN || '';
const ORG = process.env.FLY_ORG || 'personal';
const BUDGET_KR = +(process.env.BUDGET_KR || 150);
const SEK_PER_USD = +(process.env.SEK_PER_USD || 11);          // hellre för högt
const REGIONPASLAG = +(process.env.REGIONPASLAG || 1.25);        // arn kostar mer än listpriset (iad)
const VARNA = 0.8, STOPPA_ALLT = 1.1;
const BEHALL = (process.env.BEHALL || 'navet-api,tabellen,resesok,sl-resesok').split(',');
const TORR = process.env.TORRKORNING === '1';
const fil = process.argv[2] || 'budget.json';

const auth = TOKEN.startsWith('FlyV1 ') ? TOKEN : `Bearer ${TOKEN}`;
async function api(path, opt = {}) {
  const r = await fetch(API + path, { ...opt, headers: { authorization: auth, 'content-type': 'application/json', ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`${opt.method || 'GET'} ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// USD per timme för en igång-maskin (Flys listpris: delad CPU 0,70 USD/mån, RAM 6 USD/GB/mån; dedikerad CPU ca 32 USD/mån)
function timpris(guest = {}) {
  const cpus = guest.cpus || 1, gb = (guest.memory_mb || 256) / 1024;
  const cpu = guest.cpu_kind === 'performance' ? 32 * cpus : 0.7 * cpus;
  return (cpu + 6 * gb) / 730 * REGIONPASLAG;
}
const volymTimpris = gb => 0.15 * gb / 730;

const manad = d => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }).slice(0, 7);
const nu = new Date();
let s = existsSync(fil) ? JSON.parse(readFileSync(fil, 'utf8')) : null;
const handelser = [];

// --- Läs av alla appar ---
const appar = (await api(`/apps?org_slug=${ORG}`)).apps || [];
const lage = [];
for (const a of appar) {
  const maskiner = await api(`/apps/${a.name}/machines`).catch(() => []);
  const volymer = await api(`/apps/${a.name}/volumes`).catch(() => []);
  lage.push({ app: a.name, maskiner, volymer });
}
const igang = l => l.maskiner.filter(m => m.state === 'started');
const appTimpris = l => igang(l).reduce((x, m) => x + timpris(m.config?.guest), 0)
  + l.volymer.reduce((x, v) => x + volymTimpris(v.size_gb || 1), 0);

// --- Ny månad: häv spärrar ---
if (s && s.manad !== manad(nu)) {
  for (const b of s.spärrade || []) {
    handelser.push(`Ny månad: släpper ${b.app}/${b.id}`);
    if (!TORR) {
      await api(`/apps/${b.app}/machines/${b.id}/uncordon`, { method: 'POST' }).catch(e => handelser.push('  ' + e.message));
      if (b.var_igang) await api(`/apps/${b.app}/machines/${b.id}/start`, { method: 'POST' }).catch(e => handelser.push('  ' + e.message));
    }
  }
  s = null;
}

// --- Första körningen i månaden: uppskatta det som redan förbrukats (bara apparna som alltid är igång) ---
if (!s) {
  const start = new Date(`${manad(nu)}-01T00:00:00+01:00`);
  const timmar = Math.max(0, (nu - start) / 3600e3);
  const perApp = {};
  for (const l of lage) if (BEHALL.includes(l.app)) perApp[l.app] = appTimpris(l) * timmar;
  s = { manad: manad(nu), senast: nu.toISOString(), usd: perApp, spärrade: [], varnad: false, nivå: 0, uppskattad_start: true };
  handelser.push(`Ny period ${s.manad}: startvärde uppskattat för ${timmar.toFixed(0)} h`);
} else {
  const timmar = Math.min(12, Math.max(0, (nu - new Date(s.senast)) / 3600e3));
  for (const l of lage) s.usd[l.app] = (s.usd[l.app] || 0) + appTimpris(l) * timmar;
  s.senast = nu.toISOString();
}

const totalKr = Object.values(s.usd).reduce((a, b) => a + b, 0) * SEK_PER_USD;
const andel = totalKr / BUDGET_KR;
const timKr = lage.reduce((x, l) => x + appTimpris(l), 0) * SEK_PER_USD;

// --- Spärra ---
async function sparra(filter, niva) {
  for (const l of lage) {
    if (!filter(l.app)) continue;
    for (const m of l.maskiner) {
      if (s.spärrade.some(b => b.id === m.id)) continue;
      handelser.push(`Stänger av ${l.app}/${m.id} (${m.state})`);
      if (!TORR) {
        await api(`/apps/${l.app}/machines/${m.id}/cordon`, { method: 'POST' }).catch(e => handelser.push('  ' + e.message));
        if (m.state === 'started') await api(`/apps/${l.app}/machines/${m.id}/stop`, { method: 'POST' }).catch(e => handelser.push('  ' + e.message));
      }
      s.spärrade.push({ app: l.app, id: m.id, var_igang: m.state === 'started' || BEHALL.includes(l.app), niva });
    }
  }
}
// Har taket höjts så att vi är under nivån igen: släpp de spärrar som inte längre behövs
for (const b of [...s.spärrade]) {
  if ((b.niva === 1 && andel < 1) || (b.niva === 2 && andel < STOPPA_ALLT)) {
    handelser.push(`Under taket igen: släpper ${b.app}/${b.id}`);
    if (!TORR) {
      await api(`/apps/${b.app}/machines/${b.id}/uncordon`, { method: 'POST' }).catch(e => handelser.push('  ' + e.message));
      if (b.var_igang && BEHALL.includes(b.app)) await api(`/apps/${b.app}/machines/${b.id}/start`, { method: 'POST' }).catch(e => handelser.push('  ' + e.message));
    }
    s.spärrade = s.spärrade.filter(x => x.id !== b.id);
  }
}
if (andel < 1) s.nivå = 0; else if (andel < STOPPA_ALLT) s.nivå = Math.min(s.nivå || 0, 1);
if (andel >= 1) await sparra(app => !BEHALL.includes(app), 1);
if (andel >= STOPPA_ALLT) await sparra(() => true, 2);
const nyNiva = andel >= STOPPA_ALLT ? 2 : andel >= 1 ? 1 : 0;

const rapport = {
  manad: s.manad, budget_kr: BUDGET_KR, kostnad_kr: Math.round(totalKr), andel: +andel.toFixed(3),
  just_nu_kr_per_timme: +timKr.toFixed(3),
  per_app_kr: Object.fromEntries(Object.entries(s.usd).map(([k, v]) => [k, Math.round(v * SEK_PER_USD * 10) / 10]).sort((a, b) => b[1] - a[1])),
  igang: lage.flatMap(l => igang(l).map(m => `${l.app} (${m.config?.guest?.cpus}×${m.config?.guest?.cpu_kind}, ${m.config?.guest?.memory_mb} MB)`)),
  spärrade: s.spärrade.map(b => b.app), handelser, torrkorning: TORR,
};
// Signaler till workflowen: varning (en gång per månad) och ny spärrnivå
rapport.varna = andel >= VARNA && !s.varnad;
if (rapport.varna) s.varnad = true;
rapport.ny_sparr = nyNiva > (s.nivå || 0);
s.nivå = Math.max(s.nivå || 0, nyNiva);
writeFileSync(fil, JSON.stringify(s, null, 1));
writeFileSync('budget-rapport.json', JSON.stringify(rapport, null, 1));
console.log(JSON.stringify(rapport, null, 1));
