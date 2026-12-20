# Gemensamt UI (navet/ui)

SL-stil, ikoner och webbkomponenter för alla prototyper. Ändra här, så får alla tjänster som använder filerna
ändringen inom ungefär 5 minuter (navet-api deployas av `api.yml` när `ui/` ändras).

Exempelsida med allt: **https://navet-api.fly.dev/ui/v1/**

| Fil | Innehåll |
|---|---|
| `v1/sl-stil.css` | tokens (ljust och mörkt tema i ett block med `light-dark()`), typskala, sidhuvud, formulär, knappar, notiser, avgångsrader, tabeller, platsuppslag, kartbakgrund |
| `v1/komponenter.js` | definierar `<sl-ikon>`, `<sl-linjebricka>`, `<sl-platsuppslag>`, `<sl-storning>`, `<sl-avgang>`, `<sl-karta>` och exporterar allt nedan |
| `v1/linjer.js` | `linjeInfo()`, `linjebrickaHtml()`, `trafikslagHtml()`, `farg()` (token → färg för Leaflet), `arMorkt()` |
| `v1/ikoner.js` | `ikon(namn)` och `IKONER`: trafikslag, hiss, rulltrappa, trappa, uppgång, gång, rullstol, störning, info, pilar m.m. |
| `v1/platsuppslag.js` | `Platsuppslag` (combobox mot `/v1/places`) och `<sl-platsuppslag>`. Valfritt `minPlats: true` (första förslaget hämtar positionen med GPS) och `sparade: () => [{namn, lat, lon, label, ikon}]` (Hem/Jobb m.fl. under Min plats; ikonerna `hem`, `kontor`, `stjarna`) |

## Använda

```html
<link rel="stylesheet" href="https://navet-api.fly.dev/ui/v1/sl-stil.css"
      onerror="this.onerror=null;this.href='ui/sl-stil.css'">
<script type="module">
  const ui = await import('https://navet-api.fly.dev/ui/v1/komponenter.js').catch(() => import('./ui/komponenter.js'));
  document.querySelector('#linje').innerHTML = ui.linjebrickaHtml({ id: 'metro:14' });
</script>
<sl-linjebricka linje-id="metro:14"></sl-linjebricka>
<sl-storning linje="metro:14" kategori="trafik"></sl-storning>
```

- **Tema:** följer systemet. `<html data-tema="ljust">` eller `data-tema="morkt"` tvingar.
- **Typsnitt:** ladda Instrument Sans (Google Fonts). Finns SL Gothic: `<html class="sl-gothic">` stänger av kalibreringen.
- **Färger:** bara tokens (`var(--brand)`, `var(--tb-rod)` …). Testet `test/ui.test.mjs` stoppar hex-värden utanför `:root`.
- **Klasser** börjar med `sl-` (`sl-in`, `sl-topbar`, `sl-sidhuvud`, `sl-falt`, `sl-knapp`, `sl-notis` …), så att de inte krockar med prototypernas egna.

## Reservkopia

Principen är att prototyperna fungerar när navet inte svarar. Lägg därför en kopia bredvid sidan när den driftsätts
(`ui/` i exemplet ovan), till exempel i workflowen:

```sh
mkdir -p web/ui && curl -fsSL https://github.com/bangzulu/navet/archive/refs/heads/main.tar.gz \
  | tar xz --strip-components=3 -C web/ui navet-main/ui/v1
```

Kopian används bara om navet-api inte svarar. Den uppdateras vid nästa deploy av prototypen.

## Versioner

- `v1` ändras bara bakåtkompatibelt: nya tokens, klasser, ikoner och komponenter är ok. Inget tas bort eller byter betydelse.
- Brytande ändring blir `v2/` bredvid. `v1` ligger kvar.
- `VERSION` i `komponenter.js` räknas upp vid varje ändring (1.0.0 → 1.1.0 för nytt, 1.0.1 för rättelser).

## shadcn/ui (React-projekt)

För nya projekt med React och Tailwind finns SL-stilen som ett shadcn-register. Färgerna byggs från `v1/sl-stil.css`
(`node ui/shadcn/bygg.mjs`), så det finns fortfarande bara ett ställe att ändra.

```sh
npx shadcn@latest init -b radix -p nova
npx shadcn@latest add https://navet-api.fly.dev/ui/shadcn/r/sl-tema.json          # SL-tema, ljust och mörkt (.dark)
npx shadcn@latest add https://navet-api.fly.dev/ui/shadcn/r/sl-linjebricka.json   # <Linjebricka id="metro:14" />
```

- Temat sätter shadcn:s variabler (`primary` = SL:s knappfärg, `ring` = fokusfärg …) och lägger till SL:s tokens som
  Tailwind-färger: `bg-tb-rod`, `text-link`, `border-varning`, `bg-alert-bg` …
- Typsnitt: Instrument Sans från npm (`@fontsource-variable/instrument-sans`), SL Gothic först om den finns.
- shadcn kopierar in filerna i projektet. Ändras SL-stilen här: kör `add` igen med `-o` för att skriva över.
- Prototyperna utan ramverk (resesöket, tabellen …) använder `v1/` direkt, inte shadcn.
