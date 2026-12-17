# Navet – instruktioner för Claude

Läs `PRINCIPER.md` först. Svara Oskar kort, på svenska.

## Vad som finns
- `packages/gtfs/` – läser uppackad GTFS strömmande (ingen extra npm-modul).
- `data-build/` – nattligt bygge. `node data-build/bygg.mjs <gtfs-mapp> <ut-mapp>` skriver datareleasens filer.
- `services/api/` – navet-api (Node, inga ramverk) med `packages/realtime`, `packages/alerts`, `packages/places`. Deployas av `.github/workflows/api.yml` till Fly (`navet-api`), som också röktestar live och skriver resultatet som annotations.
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
