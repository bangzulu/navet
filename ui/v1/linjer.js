// navet/ui v1 – trafikslag och linjefärger. Färgerna är tokens i sl-stil.css (var(--…)), aldrig hex.
//
//   linjeInfo({ trafikslag: 'metro', linje: '14' })         navets trafikslag (metro, train, tram, ferry, bus)
//   linjeInfo({ mode: 'SUBWAY', linje: '14' })              GTFS/OTP-läge (SUBWAY, RAIL, TRAM, FERRY, BUS …)
//   linjeInfo({ id: 'metro:14' })                           navets linje-id
//   → { trafikslag, namn, bokstav, linje, bg, fg }

const LOKALBANA = { 12: '--nockebybanan', 21: '--lidingobanan', 25: '--saltsjobanan', 26: '--saltsjobanan', 27: '--roslagsbanan', 28: '--roslagsbanan', 29: '--roslagsbanan' };
const FRAN_MODE = { SUBWAY: 'metro', METRO: 'metro', RAIL: 'train', TRAIN: 'train', MONORAIL: 'train', TRAM: 'tram', FERRY: 'ferry', SHIP: 'ferry', BUS: 'bus', COACH: 'bus', TROLLEYBUS: 'bus' };

export const TRAFIKSLAG = {
  metro: { namn: 'Tunnelbana', bokstav: 'T' },
  train: { namn: 'Pendeltåg', bokstav: 'J' },
  tram: { namn: 'Spårväg', bokstav: 'L' },
  ferry: { namn: 'Båt', bokstav: '≈' },
  bus: { namn: 'Buss', bokstav: 'B' },
  other: { namn: 'Övrigt', bokstav: '?' },
};

const v = t => `var(${t})`;

export function linjeInfo({ id, trafikslag, mode, linje } = {}) {
  if (id && id.includes(':')) { [trafikslag, linje] = id.split(':'); linje = linje.split('@')[0]; }
  let slag = trafikslag || FRAN_MODE[String(mode || '').toUpperCase()] || 'other';
  const n = String(linje ?? ''), num = parseInt(n, 10);
  let namn = TRAFIKSLAG[slag]?.namn || 'Linje', bg = v('--tag'), fg = v('--linje-ink');
  if (slag === 'metro') bg = v(num === 13 || num === 14 ? '--tb-rod' : num >= 17 && num <= 19 ? '--tb-gron' : '--tb-bla');
  else if ((slag === 'train' || slag === 'tram') && LOKALBANA[num]) { slag = 'tram'; namn = 'Lokalbana'; bg = v(LOKALBANA[num]); }
  else if ((slag === 'train' || slag === 'tram') && (num === 30 || num === 31)) { slag = 'tram'; namn = 'Tvärbanan'; bg = v('--tvarbanan'); fg = v('--tvarbanan-ink'); }
  else if ((slag === 'train' || slag === 'tram') && (num === 7 || num === 22)) { slag = 'tram'; namn = 'Spårväg'; bg = v('--sparvag-city'); }
  else if (slag === 'train') { const pendel = num >= 40 && num <= 48; namn = pendel ? 'Pendeltåg' : 'Tåg'; bg = v(pendel ? '--pendeltag' : '--tag'); }
  else if (slag === 'tram') bg = v('--sparvag-city');
  else if (slag === 'ferry') bg = v('--bat');
  else if (slag === 'bus') { bg = v('--bus'); fg = v('--bus-ink'); }
  return { trafikslag: slag, namn, bokstav: TRAFIKSLAG[slag]?.bokstav || '?', linje: n, bg, fg };
}

/** Löser upp var(--x) till en riktig färg (för t.ex. Leaflet, som inte förstår CSS-variabler). */
export function farg(c, el = document.documentElement) {
  const m = /^var\((--[\w-]+)\)$/.exec(String(c).trim());
  if (!m) return c;
  const prov = document.createElement('span');
  prov.style.color = c; prov.hidden = true; el.append(prov);
  const ut = getComputedStyle(prov).color; prov.remove();
  return ut;
}

/** Är sidan i mörkt tema just nu (data-tema eller systemets inställning)? */
export function arMorkt() {
  const t = document.documentElement.dataset.tema;
  if (t) return t === 'morkt';
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** HTML för en linjebricka (trafikslag + linjenummer) med skärmläsartext. */
export function linjebrickaHtml(arg, { utanSlag = false } = {}) {
  const l = linjeInfo(arg);
  return `<span class="sl-linje" title="${esc(l.namn)} ${esc(l.linje)}">`
    + (utanSlag ? '' : `<span class="sl-trafikslag" aria-hidden="true">${esc(l.bokstav)}</span>`)
    + `<span class="nr" style="--lc:${l.bg};--lt:${l.fg}" aria-hidden="true">${esc(l.linje)}</span>`
    + `<span class="sl-sr">${esc(l.namn)} ${esc(l.linje)}</span></span>`;
}

/** HTML för en trafikslagssymbol (T, J, L, B, båt). narhet = trafikslag i närheten (bara ring). */
export function trafikslagHtml(slag, { narhet = false } = {}) {
  const t = TRAFIKSLAG[slag] || TRAFIKSLAG.other;
  return `<span class="sl-trafikslag${narhet ? ' narhet' : ''}" title="${esc(t.namn)}${narhet ? ' i närheten' : ''}">${esc(t.bokstav)}</span>`;
}
