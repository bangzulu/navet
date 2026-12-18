// navet/ui v1 – ikoner som SVG-strängar (24×24, currentColor). Inga hårdkodade färger: fyllningar använder tokens.
// Används direkt (ikon('hiss')) eller som <sl-ikon namn="hiss" etikett="Hiss">.

const s = (inner, extra = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"${extra}>${inner}</svg>`;
const linje = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';

export const IKONER = {
  // Trafikslag (som symbol; i brickor används bokstäverna T, J, L, B)
  tunnelbana: s(`<path d="M5 6h14M12 6v13" ${linje}/>`),
  pendeltag: s(`<path d="M15 5v9a4 4 0 0 1-8 0" ${linje}/>`),
  lokalbana: s(`<path d="M8 5v14h9" ${linje}/>`),
  sparvag: s(`<path d="M8 5v14h9" ${linje}/>`),
  buss: s(`<path d="M8 5h5a3.5 3.5 0 0 1 0 7H8zm0 7h6a3.5 3.5 0 0 1 0 7H8z" ${linje}/>`),
  bat: s(`<path d="M3 9c3-2 6 2 9 0s6-2 9 0M3 15c3-2 6 2 9 0s6-2 9 0" ${linje}/>`),
  // Stationsmiljö
  hiss: s(`<rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor"/><path d="M9 7.5 7 10h4zM9 16.5 7 14h4z" fill="var(--page)"/><path d="M14 6.5h4v11h-4z" fill="none" stroke="var(--page)" stroke-width="1.6"/>`),
  rulltrappa: s(`<path d="M3 19h4l9-11h5" ${linje}/><circle cx="9.5" cy="6" r="1.8" fill="currentColor"/><path d="M9.5 9v4" ${linje}/>`),
  trappa: s(`<path d="M3 20h5v-5h5v-5h5V5h3" ${linje}/>`),
  uppgang: s(`<path d="M4 20V4h9M13 12h7m-3-3 3 3-3 3" ${linje}/><path d="M9 4v16" ${linje}/>`),
  gang: s(`<circle cx="13.5" cy="3.8" r="2.2" fill="currentColor"/><path d="M12.6 8.2 10.4 15l-2.9 6.2M12.6 8.2l3 3.2 3.1 1M12.6 8.2l-3.4 1.9-1.6 3.6M11.3 13.2l3.1 3 1.2 5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`),
  rullstol: s(`<circle cx="10" cy="4" r="2" fill="currentColor"/><path d="M10 7v6h6l2 6M10 10h5" ${linje}/><path d="M7.5 11.5a5 5 0 1 0 7 6" ${linje}/>`),
  // Meddelanden
  storning: s(`<path d="M12 3 2 21h20z" fill="var(--varning)" stroke="var(--varning-ink)" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 10v5M12 17.6v.1" stroke="var(--varning-ink)" stroke-width="2.2" stroke-linecap="round"/>`),
  info: s(`<rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor"/><path d="M12 10.5v6M12 7.2v.1" stroke="var(--page)" stroke-width="2.4" stroke-linecap="round"/>`),
  // Gränssnitt
  ner: s(`<path d="m6 9 6 6 6-6" ${linje}/>`),
  upp: s(`<path d="m6 15 6-6 6 6" ${linje}/>`),
  hoger: s(`<path d="m9 6 6 6-6 6" ${linje}/>`),
  stang: s(`<path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`),
  byt: s(`<path d="M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7" ${linje}/>`),
  paus: s(`<path d="M8 5v14M16 5v14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`),
  spela: s(`<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>`),
};

/** SVG-sträng för en ikon. Okänt namn ger tom sträng. */
export const ikon = namn => IKONER[namn] || '';
