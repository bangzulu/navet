// navet/ui v1 – webbkomponenter utan ramverk (light DOM, så att sl-stil.css gäller).
//
//   <link rel="stylesheet" href="https://navet-api.fly.dev/ui/v1/sl-stil.css">
//   <script type="module" src="https://navet-api.fly.dev/ui/v1/komponenter.js"></script>
//
//   <sl-ikon namn="hiss" etikett="Hiss"></sl-ikon>
//   <sl-linjebricka linje-id="metro:14"></sl-linjebricka>   eller trafikslag="bus" linje="4" / mode="RAIL" linje="41"
//   <sl-platsuppslag etikett="Från" typer="stop,address,poi"></sl-platsuppslag>   händelse "sl-val"
//   <sl-storning linje="metro:14" kategori="trafik"></sl-storning>   hämtar /v1/alerts (samma filter som API:t)
//   <sl-avgang linje-id="bus:4" mot="Radiohuset" lage="A" tid="12:04" ny-tid="12:07"></sl-avgang>
//   <sl-karta lat="59.33" lon="18.06" zoom="13" carto-nyckel="…"></sl-karta>   el.karta är Leaflet-kartan (await el.klar)
//
// Allt går också att använda som funktioner: import { linjeInfo, linjebrickaHtml, ikon, Platsuppslag } from '…/komponenter.js'.
import { ikon, IKONER } from './ikoner.js';
import { linjeInfo, linjebrickaHtml, trafikslagHtml, farg, arMorkt, TRAFIKSLAG } from './linjer.js';
import { Platsuppslag, SlPlatsuppslag, NAVET } from './platsuppslag.js';

export { ikon, IKONER, linjeInfo, linjebrickaHtml, trafikslagHtml, farg, arMorkt, TRAFIKSLAG, Platsuppslag, NAVET };
export const VERSION = '1.0.0';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linjeArg = el => ({ id: el.getAttribute('linje-id'), trafikslag: el.getAttribute('trafikslag'), mode: el.getAttribute('mode'), linje: el.getAttribute('linje') });

class SlIkon extends HTMLElement {
  static observedAttributes = ['namn', 'etikett'];
  connectedCallback() { this.rita(); }
  attributeChangedCallback() { if (this.isConnected) this.rita(); }
  rita() {
    const etikett = this.getAttribute('etikett');
    this.innerHTML = `<span class="sl-ikon">${ikon(this.getAttribute('namn'))}</span>${etikett ? `<span class="sl-sr">${esc(etikett)}</span>` : ''}`;
  }
}

class SlLinjebricka extends HTMLElement {
  static observedAttributes = ['linje-id', 'trafikslag', 'mode', 'linje', 'utan-slag'];
  connectedCallback() { this.rita(); }
  attributeChangedCallback() { if (this.isConnected) this.rita(); }
  rita() { this.innerHTML = linjebrickaHtml(linjeArg(this), { utanSlag: this.hasAttribute('utan-slag') }); }
}

// Störningsruta: hämtar från navet-api eller visar det som sätts i el.storningar.
export function storningHtml(s) {
  const ikonNamn = s.kategori === 'trafik' ? 'storning' : 'info';
  const linjer = (s.linjer || []).map(l => linjebrickaHtml({ id: l.id })).join(' ');
  return `<div class="sl-notis ${esc(s.kategori || '')}" role="group" aria-label="${esc(s.kategori === 'tillganglighet' ? 'Tillgänglighet' : s.kategori === 'trafik' ? 'Störning' : 'Information')}">
    <span class="sl-ikon">${ikon(ikonNamn)}</span>
    <div><div class="rubrik">${esc(s.rubrik)}</div>${linjer ? `<div>${linjer}</div>` : ''}${s.text ? `<p>${esc(s.text).replace(/\n+/g, '<br>')}</p>` : ''}</div>
  </div>`;
}
class SlStorning extends HTMLElement {
  static observedAttributes = ['linje', 'trafikslag', 'site', 'stopomrade', 'kategori'];
  connectedCallback() { if (!this._data) this.hamta(); }
  attributeChangedCallback() { if (this.isConnected && !this._data) this.hamta(); }
  set storningar(lista) { this._data = lista; this.rita(lista); }
  get storningar() { return this._data || []; }
  async hamta() {
    const p = new URLSearchParams();
    for (const a of SlStorning.observedAttributes) if (this.getAttribute(a)) p.set(a, this.getAttribute(a));
    const api = (this.getAttribute('api') || NAVET).replace(/\/$/, '');
    try {
      const r = await fetch(`${api}/v1/alerts?${p}`);
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      this.rita(d.storningar || []);
      this.dispatchEvent(new CustomEvent('sl-laddad', { detail: d, bubbles: true }));
    } catch { this.innerHTML = this.hasAttribute('tyst') ? '' : '<p class="sl-hjalp">Störningsinformationen kunde inte hämtas.</p>'; }
  }
  rita(lista) {
    const max = +this.getAttribute('max') || Infinity;
    this.innerHTML = lista.length ? lista.slice(0, max).map(storningHtml).join('')
      : (this.hasAttribute('tyst') ? '' : `<p class="sl-hjalp">${esc(this.getAttribute('tom') || 'Inga störningar just nu.')}</p>`);
  }
}

// Avgångsrad. ny-tid = beräknad tid när den skiljer sig från tidtabellen; installd = inställd avgång.
export function avgangHtml({ linje, mot, lage, tid, nyTid, installd } = {}) {
  const tidHtml = installd ? `Inställd<span class="sl-sr">, skulle gått ${esc(tid)}</span>`
    : nyTid && nyTid !== tid ? `<span class="ny">${esc(nyTid)}</span><s aria-label="tidtabell ${esc(tid)}">${esc(tid)}</s>` : esc(tid);
  return `<div class="sl-avgang${installd ? ' installd' : ''}">${linjebrickaHtml(linje)}
    <div><span class="mot">${esc(mot)}</span>${lage ? ` <span class="lage">Läge ${esc(lage)}</span>` : ''}</div>
    <div class="tid">${tidHtml}</div></div>`;
}
class SlAvgang extends HTMLElement {
  static observedAttributes = ['linje-id', 'trafikslag', 'mode', 'linje', 'mot', 'lage', 'tid', 'ny-tid', 'installd'];
  connectedCallback() { this.rita(); }
  attributeChangedCallback() { if (this.isConnected) this.rita(); }
  rita() {
    this.innerHTML = avgangHtml({ linje: linjeArg(this), mot: this.getAttribute('mot'), lage: this.getAttribute('lage'),
      tid: this.getAttribute('tid'), nyTid: this.getAttribute('ny-tid'), installd: this.hasAttribute('installd') });
  }
}

// Leaflet laddas bara när en karta används.
const LEAFLET = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
let leaflet = null;
export function laddaLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return leaflet ??= new Promise((ok, fel) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = LEAFLET + 'leaflet.min.css';
    document.head.prepend(css);
    const js = document.createElement('script'); js.src = LEAFLET + 'leaflet.min.js';
    js.onload = () => ok(window.L); js.onerror = () => { leaflet = null; fel(new Error('Leaflet laddades inte')); };
    document.head.append(js);
  });
}
/** Kartbakgrund: CARTO Positron/Dark Matter med nyckel, annars OSM färgad i CSS (.karta-ljus/.karta-mork). */
export function kartbakgrund(L, { cartoNyckel = '', morkt = arMorkt() } = {}) {
  if (cartoNyckel) return L.tileLayer(`https://basemaps.cartocdn.com/rastertiles/${morkt ? 'dark_all' : 'light_all'}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoNyckel)}`,
    { maxZoom: 19, maxNativeZoom: 18, className: morkt ? 'karta-mork carto' : '', attribution: '© OpenStreetMap contributors, © CARTO' });
  return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: 19, className: morkt ? 'karta-mork' : 'karta-ljus', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
}
class SlKarta extends HTMLElement {
  connectedCallback() {
    if (this.klar) return;
    this.klar = laddaLeaflet().then(L => {
      this.karta = L.map(this, { scrollWheelZoom: false, zoomControl: true });
      kartbakgrund(L, { cartoNyckel: this.getAttribute('carto-nyckel') || '' }).addTo(this.karta);
      this.karta.setView([+(this.getAttribute('lat') || 59.3293), +(this.getAttribute('lon') || 18.0686)], +(this.getAttribute('zoom') || 12));
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Karta');
      this.setAttribute('role', 'region');
      return this.karta;
    });
  }
}

const definiera = (namn, klass) => { if (!customElements.get(namn)) customElements.define(namn, klass); };
definiera('sl-ikon', SlIkon);
definiera('sl-linjebricka', SlLinjebricka);
definiera('sl-platsuppslag', SlPlatsuppslag);
definiera('sl-storning', SlStorning);
definiera('sl-avgang', SlAvgang);
definiera('sl-karta', SlKarta);
