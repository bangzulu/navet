// navet/ui v1 – platsuppslagsfält (combobox enligt ARIA APG) mot navet-api /v1/places.
// Flyttat från resesöket (bangzulu/otp/web/typeahead.js).
//
//   import { Platsuppslag } from 'https://navet-api.fly.dev/ui/v1/platsuppslag.js';
//   const fran = new Platsuppslag(document.getElementById('f-from'), { id: 'from', onChange: v => … });
//   await fran.resolve();   // {name, label, lat, lon, type, modes} eller null
//
// Valfritt: minPlats: true ger "Min plats" som första förslag (hämtar positionen med GPS), och
// sparade: () => [{namn, lat, lon, label, ikon: "hem"|"kontor"|"stjarna"}] lägger användarens sparade platser direkt under.
//
// eller som element: <sl-platsuppslag id="fran" etikett="Från" typer="stop,address,poi" min-plats></sl-platsuppslag>
// (händelsen "sl-val" har platsen i event.detail).
import { trafikslagHtml } from './linjer.js';
import { ikon } from './ikoner.js';

export const NAVET = 'https://navet-api.fly.dev';
const MODE_LONG = { metro: "tunnelbana", train: "pendeltåg", tram: "spårväg/lokalbana", ferry: "båt", bus: "buss", other: "övrigt" };
const MODE_ORDER = ["metro", "train", "tram", "ferry", "bus", "other"];

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fold = c => c.normalize("NFD")[0].toLowerCase();

// Fetstil på de delar av namnet som matchar sökorden (början av ord, å/ä/ö = a/o).
function highlight(name, query) {
  const n = [...name].map(fold).join("");
  const words = [...new Set(query.trim().split(/\s+/).filter(Boolean).map(w => [...w].map(fold).join("")))];
  const marks = new Array(name.length).fill(false);
  for (const w of words) {
    let i = -1;
    while ((i = n.indexOf(w, i + 1)) !== -1) {
      if (i === 0 || /[\s\-(/.]/.test(n[i - 1])) { for (let k = i; k < i + w.length; k++) marks[k] = true; break; }
    }
  }
  let out = "", open = false;
  [...name].forEach((ch, i) => {
    if (marks[i] && !open) { out += "<mark>"; open = true; }
    if (!marks[i] && open) { out += "</mark>"; open = false; }
    out += esc(ch);
  });
  return out + (open ? "</mark>" : "");
}

const modeIcons = (modes = [], nearby = []) =>
  [...modes].sort((a, b) => MODE_ORDER.indexOf(a) - MODE_ORDER.indexOf(b)).map(m => trafikslagHtml(m)).join("")
  + nearby.filter(m => !modes.includes(m)).map(m => trafikslagHtml(m, { narhet: true })).join("");

const typeTag = r => r.type === "poi" ? (r.category || "Plats") : r.type === "address" ? "Adress" : "Hållplats";
const labelOf = r => r.hint ? `${r.name} (${r.hint})` : r.name;
// Gata utan husnummer (id "a123"; en adress med nummer har "a123:12")
const isStreet = r => r && r.type === "address" && /^a\d+$/.test(r.id || "");

// Delad cache och senaste platser för alla fält på sidan
const CACHE = new Map();
const RECENT_KEY = "navet.platser.senaste";
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
function remember(r) {
  try {
    const list = [r, ...recent().filter(x => !(x.name === r.name && x.hint === r.hint))].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* privat läge e.d. */ }
}
// Väck platsuppslaget (Fly stänger det när det inte används; kallstart tar flera sekunder)
let warm = null;
const wake = api => warm ??= fetch(`${api}/health`, { cache: "no-store" }).catch(() => { warm = null; });

export class Platsuppslag {
  /** @param {HTMLElement} field  .field-elementet (med <label for=id>) som komponenten läggs i */
  constructor(field, { id, api = NAVET, typer = null, placeholder = "", onChange = () => {}, minPlats = false, sparade = null }) {
    this.api = api.replace(/\/$/, ""); this.typer = typer; this.onChange = onChange;
    this.minPlats = minPlats; this.sparade = sparade;
    this.items = []; this.active = -1; this.value = null; this.ctrl = null; this.timer = null; this.seq = 0;
    this.street = null;   // vald gata {id, name, hint}: markören står efter gatunamnet så att man kan skriva husnummer
    const wrap = document.createElement("div");
    wrap.className = "sl-ta";
    wrap.innerHTML = `<input type="text" id="${id}" role="combobox" aria-autocomplete="list" aria-expanded="false"
        aria-controls="${id}-lb" spellcheck="false" autocapitalize="off" placeholder="${esc(placeholder)}">
      <button type="button" class="rensa" aria-label="Rensa" hidden><span class="sl-ikon">${ikon("stang")}</span></button>
      <ul role="listbox" id="${id}-lb" hidden></ul>
      <span class="sl-sr" aria-live="polite"></span>`;
    field.append(wrap);
    wake(api);
    this.input = wrap.querySelector("input");
    this.lb = wrap.querySelector("ul");
    this.clearBtn = wrap.querySelector(".rensa");
    this.live = wrap.querySelector(".sl-sr");

    this.input.addEventListener("beforeinput", e => this.spaceBeforeNumber(e));
    this.input.addEventListener("input", () => {
      if (this.street && !this.input.value.startsWith(this.street.name)) this.street = null;
      this.value = null; this.onChange(null); this.updateClear();
      clearTimeout(this.timer); this.timer = setTimeout(() => this.search(), 60);
    });
    this.input.addEventListener("keydown", e => this.key(e));
    this.input.addEventListener("blur", () => setTimeout(() => this.close(), 120));
    this.input.addEventListener("focus", () => {
      wake(this.api);
      if (this.value && this.street) { setTimeout(() => this.caretAfterStreet()); return; }   // gata: markören efter gatunamnet
      if (this.value) { this.input.select(); return; }       // ifyllt: markera så att man kan skriva direkt
      if (this.input.value.trim()) this.search(); else this.showRecent();
    });
    this.input.addEventListener("click", () => { if (!this.input.value.trim() && this.lb.hidden) this.showRecent(); });
    this.lb.addEventListener("mousedown", e => {
      const li = e.target.closest("li[data-i]");
      if (li) { e.preventDefault(); this.choose(this.items[+li.dataset.i]); }
    });
    this.lb.addEventListener("mousemove", e => {
      const li = e.target.closest("li[data-i]");
      if (li && +li.dataset.i !== this.active) this.setActive(+li.dataset.i);
    });
    this.clearBtn.addEventListener("click", () => { this.set(null); this.input.focus(); });
  }

  async fetch(q, limit = 8) {
    const key = `${this.api}|${this.typer}|${limit}|${q.trim().toLowerCase()}`;
    if (CACHE.has(key)) return CACHE.get(key);
    const p = new URLSearchParams({ q, limit });
    if (this.typer) p.set("types", this.typer);
    const r = await fetch(`${this.api}/v1/places?${p}`, { signal: this.ctrl?.signal });
    if (!r.ok) throw new Error(`platsuppslag ${r.status}`);
    const res = (await r.json()).results || [];
    if (CACHE.size > 300) CACHE.clear();
    CACHE.set(key, res);
    return res;
  }

  // Text i fältet -> sökfråga. Har man valt en gata och skriver husnummer står ortsnamnet kvar sist,
  // "Ältavägen 12 (Älta)": det tas bort ur frågan och träffar på samma gata sorteras först.
  query() {
    const t = this.input.value, st = this.street;
    if (!st || !t.startsWith(st.name)) return t;
    let rest = t.slice(st.name.length);
    const suffix = st.hint ? ` (${st.hint})` : "";
    if (suffix && rest.endsWith(suffix)) rest = rest.slice(0, -suffix.length);
    return (st.name + rest).replace(/\s+$/, "");
  }
  rankStreet(items) {
    const st = this.street;
    if (!st) return items;
    const same = r => r.id === st.id || (r.id || "").startsWith(st.id + ":");
    return [...items.filter(same), ...items.filter(r => !same(r))];
  }
  caretAfterStreet() {
    if (!this.street || !this.input.value.startsWith(this.street.name)) return;
    const pos = this.street.name.length;
    this.input.setSelectionRange(pos, pos);
  }
  // Skriver man direkt efter gatunamnet läggs ett mellanslag in först: "Ältavägen" + "12" -> "Ältavägen 12"
  spaceBeforeNumber(e) {
    const st = this.street, el = this.input;
    if (!st || e.inputType !== "insertText" || !e.data || /^\s/.test(e.data)) return;
    const pos = st.name.length;
    const after = el.value.slice(pos);
    if (el.selectionStart !== pos || el.selectionEnd !== pos || !el.value.startsWith(st.name)
        || !(after === "" || (st.hint && after === ` (${st.hint})`))) return;
    e.preventDefault();
    el.setRangeText(" " + e.data, pos, pos, "end");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** Min plats och sparade platser, filtrerade på det man skrivit (tom fråga = alla). */
  egna(q = "") {
    const f = s => [...s].map(fold).join("");
    const m = f(q.trim());
    const ok = namn => !m || f(namn).split(/\s+/).some(w => w.startsWith(m)) || f(namn).startsWith(m);
    const out = [];
    if (this.minPlats && navigator.geolocation && ok("Min plats position")) out.push({ type: "gps", name: "Min plats", ikon: "minplats", _grupp: "" });
    let sp = [];
    try { sp = (this.sparade?.() || []).filter(x => x && ok(x.namn)); } catch { sp = []; }
    for (const x of sp) out.push({ type: "sparad", name: x.namn, hint: x.label && x.label !== x.namn ? x.label : "", lat: x.lat, lon: x.lon, ikon: x.ikon || "stjarna", _grupp: "Mina platser" });
    return out;
  }

  showRecent() {
    const items = [...this.egna(), ...recent().map(r => ({ ...r, _grupp: "Senaste" }))];
    if (!items.length) return;
    this.items = items; this.active = -1; this.recentMode = true;
    this.render("");
  }

  async search() {
    const q = this.query();
    if (!q.trim()) { this.items = []; this.close(); return; }
    this.ctrl?.abort(); this.ctrl = new AbortController();
    const seq = ++this.seq;
    this.recentMode = false;
    // Visa att något händer om svaret dröjer (t.ex. kallstart på Fly)
    clearTimeout(this.waitTimer); clearTimeout(this.coldTimer);
    this.waitTimer = setTimeout(() => { if (seq === this.seq) { this.items = []; this.render(q, "Söker …"); } }, 250);
    this.coldTimer = setTimeout(() => { if (seq === this.seq) { this.items = []; this.render(q, "Startar platsuppslaget, det tar några sekunder …"); } }, 1500);
    try {
      const egna = this.street ? [] : this.egna(q);
      const items = [...egna, ...this.rankStreet(await this.fetch(q))];
      clearTimeout(this.waitTimer); clearTimeout(this.coldTimer);
      if (seq !== this.seq || q !== this.query()) return;
      this.items = items; this.active = items.length ? 0 : -1;
      this.render(q);
      this.live.textContent = items.length ? `${items.length} förslag` : "Inga träffar";
    } catch (e) {
      if (e.name !== "AbortError") { clearTimeout(this.waitTimer); clearTimeout(this.coldTimer); this.items = []; this.render(q, "Platsuppslaget svarar inte"); }
    }
  }

  render(q, msg, heading) {
    let grupp = null;
    const rubrik = r => {   // gruppens rubrik före dess första förslag (Mina platser, Senaste)
      const g = r._grupp ?? null;
      if (g === grupp) return "";
      grupp = g;
      return g ? `<li class="ingen rubrik" aria-hidden="true">${esc(g)}</li>` : "";
    };
    const egen = r => r.type === "gps" || r.type === "sparad";
    this.lb.innerHTML = (heading && this.items.length ? `<li class="ingen rubrik" aria-hidden="true">${esc(heading)}</li>` : "") + (this.items.length
      ? this.items.map((r, i) => `${rubrik(r)}<li role="option" id="${this.input.id}-o${i}" data-i="${i}" aria-selected="${i === this.active}"${egen(r) ? ` class="egen"` : ""}>
          ${egen(r) ? `<span class="sl-ikon egen-ikon">${ikon(r.ikon)}</span>` : ""}
          <span class="nm">${highlight(r.name, q)}${r.hint ? ` <span class="hint">(${esc(r.hint)})</span>` : ""}</span>
          ${egen(r) ? `<span class="sl-sr">${r.type === "gps" ? ", använder din position" : ", sparad plats"}</span>` : `<span class="slag" aria-hidden="true">${r.type === "stop" ? modeIcons(r.modes, r.nearbyModes) : `<span class="tagg">${esc(typeTag(r))}</span>`}</span>
          <span class="sl-sr">, ${r.type === "stop" ? (r.modes || []).map(m => MODE_LONG[m]).join(", ") : esc(typeTag(r))}</span>`}</li>`).join("")
      : `<li class="ingen" aria-disabled="true">${esc(msg || "Inga träffar")}</li>`);
    this.lb.hidden = false;
    this.input.setAttribute("aria-expanded", "true");
    this.syncActive();
  }

  setActive(i) {
    this.active = i;
    for (const li of this.lb.querySelectorAll("li[data-i]")) li.setAttribute("aria-selected", String(+li.dataset.i === i));
    this.syncActive();
    this.lb.querySelector(`li[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" });
  }
  syncActive() {
    if (this.active >= 0) this.input.setAttribute("aria-activedescendant", `${this.input.id}-o${this.active}`);
    else this.input.removeAttribute("aria-activedescendant");
  }

  key(e) {
    const open = !this.lb.hidden && this.items.length;
    if (e.key === "ArrowDown" && open) { e.preventDefault(); this.setActive((this.active + 1) % this.items.length); }
    else if (e.key === "ArrowUp" && open) { e.preventDefault(); this.setActive((this.active - 1 + this.items.length) % this.items.length); }
    else if (e.key === "Enter" && open && this.active >= 0) { e.preventDefault(); this.choose(this.items[this.active]); }
    else if (e.key === "Escape") { this.close(); }
  }

  close() {
    this.lb.hidden = true; this.lb.innerHTML = "";
    this.input.setAttribute("aria-expanded", "false"); this.input.removeAttribute("aria-activedescendant");
  }

  /** Min plats: hämta positionen (GPS) och sätt den som värde. */
  minPosition() {
    this.close();
    this.input.value = "Hämtar din position …"; this.updateClear();
    this.live.textContent = "Hämtar din position";
    navigator.geolocation.getCurrentPosition(pos => {
      this.set({ name: "Min plats", label: "Min plats", type: "gps",
        lat: +pos.coords.latitude.toFixed(6), lon: +pos.coords.longitude.toFixed(6), acc: pos.coords.accuracy });
      this.live.textContent = "Min plats vald";
    }, e => {
      this.set(null);
      this.live.textContent = e.code === 1 ? "Du behöver tillåta platsåtkomst för att använda Min plats." : "Positionen kunde inte hämtas.";
      this.input.placeholder = this.live.textContent;
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }

  choose(r) {
    if (r.type === "gps") { this.minPosition(); return; }
    if (r.type === "sparad") {
      this.set({ name: r.name, label: r.name, lat: r.lat, lon: r.lon, type: "sparad", modes: [] });
      this.close();
      if (document.activeElement === this.input) this.input.select();
      return;
    }
    remember({ id: r.id, name: r.name, hint: r.hint, type: r.type, modes: r.modes || [], nearbyModes: r.nearbyModes || [], category: r.category, lat: r.lat, lon: r.lon });
    this.set({ name: r.name, label: labelOf(r), lat: r.lat, lon: r.lon, type: r.type, modes: r.modes || [] });
    this.close();
    if (isStreet(r)) {
      // gatan är vald, men markören hamnar efter gatunamnet (före ortsnamnet) så att man kan skriva husnummer
      this.street = { id: r.id, name: r.name, hint: r.hint };
      if (document.activeElement === this.input) this.caretAfterStreet();
      this.live.textContent = `${r.name} vald. Skriv husnummer eller gå vidare.`;
    } else if (document.activeElement === this.input) this.input.select();   // skriver man igen ersätts valet
  }

  /** Sätt eller rensa värdet. v = {name, label, lat, lon} */
  set(v) {
    this.value = v;
    this.street = null;
    this.input.value = v ? v.label : "";
    this.updateClear();
    this.onChange(v);
  }
  updateClear() { this.clearBtn.hidden = !this.input.value; }

  /** Om användaren skrivit men inte valt: ta första förslaget. */
  async resolve() {
    if (this.value) return this.value;
    const q = this.query().trim();
    if (!q) return null;
    this.ctrl?.abort(); this.ctrl = new AbortController();
    const [r] = this.rankStreet(await this.fetch(q, this.street ? 8 : 1));
    if (r) this.choose(r);
    return this.value;
  }
}

// <sl-platsuppslag etikett="Från" typer="stop,address,poi" platshallare="…" api="…">
export class SlPlatsuppslag extends HTMLElement {
  connectedCallback() {
    if (this.falt) return;
    const id = this.getAttribute("falt-id") || (this.id ? `${this.id}-falt` : `sl-pu-${Math.random().toString(36).slice(2, 8)}`);
    this.classList.add("sl-falt");
    this.innerHTML = `<label for="${id}">${esc(this.getAttribute("etikett") || "Sök plats")}</label>`;
    this.falt = new Platsuppslag(this, {
      id, api: this.getAttribute("api") || NAVET, typer: this.getAttribute("typer"), minPlats: this.hasAttribute("min-plats"),
      placeholder: this.getAttribute("platshallare") || "",
      onChange: v => this.dispatchEvent(new CustomEvent("sl-val", { detail: v, bubbles: true })),
    });
  }
  get value() { return this.falt?.value ?? null; }
  set value(v) { this.falt?.set(v); }
  resolve() { return this.falt?.resolve(); }
}
