// Bygger shadcn/ui-registret (ui/shadcn/r/*.json) från SL-stilen i ui/v1/sl-stil.css, så att färgerna bara finns på ett
// ställe. Kör: node ui/shadcn/bygg.mjs   (testet test/ui.test.mjs kontrollerar att r/ är uppdaterad)
import { readFileSync, writeFileSync } from 'node:fs';

const HAR = new URL('./', import.meta.url);
const BAS = 'https://navet-api.fly.dev/ui/shadcn/r';

// Tokens ur :root, upplösta till { ljust, morkt }
export function lasTokens(css = readFileSync(new URL('../v1/sl-stil.css', HAR), 'utf8')) {
  const start = css.indexOf(':root{');
  const rot = css.slice(start, css.indexOf('\n}\n', start)).replace(/\/\*[\s\S]*?\*\//g, '');
  const ra = {};
  for (const m of rot.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) ra[m[1]] = m[2].trim();
  const losUpp = (v, tema, djup = 0) => {
    const ld = /^light-dark\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/.exec(v);
    if (ld) v = tema === 'ljust' ? ld[1] : ld[2];
    const ref = /^var\((--[\w-]+)\)$/.exec(v);
    if (ref && djup < 5 && ra[ref[1]]) return losUpp(ra[ref[1]], tema, djup + 1);
    return v;
  };
  const ut = {};
  for (const [k, v] of Object.entries(ra)) ut[k] = { ljust: losUpp(v, 'ljust'), morkt: losUpp(v, 'morkt') };
  return ut;
}

// shadcn:s variabler ← SL-tokens
const KARTA = {
  background: '--page', foreground: '--text',
  card: '--card', 'card-foreground': '--text',
  popover: '--surface', 'popover-foreground': '--text',
  primary: '--cta', 'primary-foreground': '--cta-ink',
  secondary: '--chip', 'secondary-foreground': '--text',
  muted: '--section', 'muted-foreground': '--muted',
  accent: '--card-hover', 'accent-foreground': '--text',
  destructive: '--late', 'destructive-foreground': '--page',
  border: '--line', input: '--field-border', ring: '--focus',
  'chart-1': '--tb-bla', 'chart-2': '--tb-rod', 'chart-3': '--tb-gron', 'chart-4': '--pendeltag', 'chart-5': '--tvarbanan',
  sidebar: '--section', 'sidebar-foreground': '--text', 'sidebar-primary': '--header', 'sidebar-primary-foreground': '--header-ink',
  'sidebar-accent': '--card-hover', 'sidebar-accent-foreground': '--text', 'sidebar-border': '--line', 'sidebar-ring': '--focus',
};
// SL-tokens som följer med som egna variabler (linjefärger, status m.m.)
const EXTRA = ['--brand', '--header', '--header-ink', '--topbar', '--topbar-ink', '--link', '--late', '--ok', '--varning', '--varning-ink',
  '--alert-bg', '--chip', '--tb-rod', '--tb-gron', '--tb-bla', '--pendeltag', '--tag', '--tvarbanan', '--tvarbanan-ink', '--sparvag-city',
  '--nockebybanan', '--lidingobanan', '--saltsjobanan', '--roslagsbanan', '--bat', '--linje-ink', '--bus', '--bus-ink',
  '--trafikslag-bg', '--trafikslag-ink'];

export function byggRegister(t = lasTokens()) {
  const light = {}, dark = {}, theme = {};
  for (const [s, sl] of Object.entries(KARTA)) { light[s] = t[sl].ljust; dark[s] = t[sl].morkt; }
  for (const sl of EXTRA) {
    const n = sl.slice(2);
    light[n] = t[sl].ljust; dark[n] = t[sl].morkt;   // shadcn gör dem till Tailwind-färger: bg-tb-rod, text-link …
  }
  light.radius = '0.25rem';
  theme['font-sans'] = '"SL Gothic", "Instrument Sans Variable", "Instrument Sans", ui-sans-serif, system-ui, sans-serif';
  theme['font-heading'] = 'var(--font-sans)';
  const schema = 'https://ui.shadcn.com/schema/registry-item.json';
  const tema = {
    $schema: schema, name: 'sl-tema', type: 'registry:theme', title: 'SL-stil',
    description: 'SL-stilen från navet/ui: ljust tema som sl.se, mörkt enligt egen design (WCAG 2.2 AA), linjefärger och SL-tokens som Tailwind-färger (bg-tb-rod, text-link …).',
    dependencies: ['@fontsource-variable/instrument-sans'],
    cssVars: { theme, light, dark },
    css: {
      // Tailwind tar bort @import från andra webbplatser, så typsnittet kommer från npm (fontsource)
      '@import "@fontsource-variable/instrument-sans"': {},
      '@layer base': {
        body: { 'font-weight': '450', 'font-size': '0.87rem', 'line-height': '1.6' },
        'h1, h2, h3, h4, strong, b, label, th, legend': { 'font-weight': '625' },
        a: { color: 'var(--link)' },
      },
    },
  };
  const bricka = {
    $schema: schema, name: 'sl-linjebricka', type: 'registry:ui', title: 'SL-linjebricka',
    description: 'Linjebricka med trafikslag (T, J, L, B, båt) och SL:s linjefärger, med skärmläsartext.',
    registryDependencies: [`${BAS}/sl-tema.json`],
    files: [{ path: 'registry/sl/linjebricka.tsx', type: 'registry:ui', target: 'components/ui/sl-linjebricka.tsx',
      content: readFileSync(new URL('src/linjebricka.tsx', HAR), 'utf8') }],
  };
  const register = {
    $schema: 'https://ui.shadcn.com/schema/registry.json', name: 'sl', homepage: 'https://navet-api.fly.dev/ui/v1/',
    items: [tema, bricka].map(({ $schema, cssVars, css, files, ...rest }) => ({ ...rest, ...(files ? { files: files.map(({ content, ...f }) => f) } : {}) })),
  };
  return { 'sl-tema.json': tema, 'sl-linjebricka.json': bricka, 'registry.json': register };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [namn, data] of Object.entries(byggRegister())) writeFileSync(new URL(`r/${namn}`, HAR), JSON.stringify(data, null, 2) + '\n');
  console.log('ui/shadcn/r uppdaterad');
}
