# Navet – instruktioner för Claude

Läs `PRINCIPER.md` först, sedan `PLAN.md` (faser och läge). Svara Oskar kort, på svenska.

## Vad som finns
- `packages/gtfs/` – läser uppackad GTFS strömmande (ingen extra npm-modul).
- `data-build/` – nattligt bygge. `node data-build/bygg.mjs <gtfs-mapp> <ut-mapp>` skriver datareleasens filer.
- `services/api/` – navet-api (Node, inga ramverk) med `packages/realtime`, `packages/alerts`, `packages/places` och `packages/bevakning` (linjebevakningar till ntfy, sparas på volymen; `bevakning.yml` väcker navet var 10:e minut och navet håller sig vaket under bevakade restider). Deployas av `.github/workflows/api.yml` till Fly (`navet-api`), som också röktestar live och skriver resultatet som annotations.
- `ui/v1/` – gemensamt UI (SL-stil, ikoner, webbkomponenter), serveras av navet-api på `/ui/v1/`. Se `ui/README.md`.
- `.github/workflows/data.yml` – hämtar GTFS (högst 1 gång/dygn), bygger, röktestar och publicerar release `data-ÅÅÅÅ-MM-DD`, markerad som latest.

Datareleasen nås utan nyckel: `https://github.com/bangzulu/navet/releases/latest/download/<fil>`. Filerna beskrivs i README.

## Secrets
- `STATIC` – Trafiklab GTFS Regional Static (Bronze: 50 hämtningar/månad)
- `REALTIME` – Trafiklab GTFS Regional Realtime (Bronze: 30 000 anrop/månad), används först i fas 2
- `FLY` – Fly organisationstoken, fas 2

## Sandlådan
- Når GitHub (även release-filer) men inte opendata.samtrafiken.se, SL:s API:er eller *.fly.dev. Hämta riktig data via releasen.
- Lokalt test: ladda ner `gtfs.zip` från senaste releasen, packa upp och kör `npm run bygg -- <mapp> ut`, sedan `npm test`.
- Workflows startas av en push som rör dem. Körningar läses med `gh api repos/bangzulu/navet/actions/runs`.

## Syfte
En central backend så att nya prototyper går snabbare att bygga. Används av tabellen, sparkarta, typeahead, tidtabell och otp.

## Ansvar
- Hämta statisk data en gång per dygn (tidtabeller, linjegeometri, stationsinfo) och dela den med de andra tjänsterna (datareleasen).
- Erbjuda en realtidsström som flera tjänster kan använda.
- Hämta störningsinformation centralt.
- Berika och modellera data centralt.
- Gemensamma resurser: stilmall, ett md-dokument med byggprinciper (`PRINCIPER.md`), bilder och ikoner.
- Platsuppslag (typeahead) där anroparen väljer objekttyper (hållplats/site, linje, adress, POI). Typeahead-tjänsten har flyttats hit (`packages/places`).
- Eventuellt: optimerade kartor/linjekarta, att servera OTP.

## Beslut
- Monorepo med mikrotjänster. Node framför Python där det är likvärdigt.
- Trafiklab Bronze: all API-hämtning sker här, med kvotvakt och cache, så att tjänsterna delar på kvoten.
- Koden lämnas inte över till SL, men konceptet kan göra det.

## Drift
- Fly-app: `navet-api`. Skala till noll och tillåt kallstart: appen startar vid anrop och stänger av sig själv efter 60 min utan anrop (därför `auto_stop_machines = "off"` i `fly.toml`). Att öppna resesöket ska också väcka typeahead och liknande.
- Kostnadstak: 150 kr/månad för alla Fly-appar tillsammans (`budget.yml`).
