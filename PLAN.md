# Navet – plan och läge (överlämning till Claude Code)

Läs först `PRINCIPER.md`, `CLAUDE.md` och `README.md` i det här repot. Svara Oskar kort, på svenska.

## Vad navet är
Ett monorepo (`bangzulu/navet`) med små Node-tjänster som alla SL-prototyper läser från. Statisk data byggs en gång
per natt till en datarelease (filer i GitHub Releases). navet-api på Fly delar ut realtid, störningar och platsuppslag.
Bara navet har Trafiklab-nycklar; prototyperna har inga.

```
Källor                         Navet (monorepo)                      navet-api (Fly, Node)            Prototyper
GTFS Regional statisk  ─┐      Nattligt bygge (Actions)              Realtid: kvotvakt, REST,         Tabellen (Läget i kollektivtrafiken)
  kvot, tak 50/mån      │        GTFS 1 gång/dygn, berikar             SSE och .pb till OTP           Spårkartan
GTFS-RT TU + VP        ─┤        linjer, körmönster, varianter,      Störningar: Deviations 1/min,    Tidtabell + platssida
  kvot, tak 30 000/mån  ├──▶     lägen, id-korsreferens  ──▶         klassning från tabellen    ──▶ OTP-resesök (OTP på Fly)
SL Deviations +        ─┤      Datarelease v1 (filer)                Platsuppslag: types=stop, poi,   Typeahead
  Transport (utan nyckel)│        gtfs.zip, lines, stops, trips,        address, extra, line           Nya prototyper
OSM, Overture,         ─┤        shapes.geojson, idmap, sl_sites,    Status: färskhet, kvot,
  Skolverket            │        sl_stop_points, places                omatchade turer
SL-registret: sites,   ─┘      Delat i repot: PRINCIPER.md,          Startar vid anrop, stänger
  synonymer                      CLAUDE.md, sl-stil, ikoner,           sig efter 60 min
                                 webbkomponenter, workflows
```

## Beslut
- Monorepo med små tjänster.
- Node där det går; OSM-fixen (Python, pyosmium) och OTP (Java) får vara som de är.
- Bara navet har Trafiklab-nycklar.
- Platsuppslaget ligger i navet-api (maskinen är ändå igång, så ingen extra kallstart).
- Prototyperna lämnas inte över till SL som kod, bara som koncept.
- Fly-appar startar vid anrop och stänger sig själva efter ca 60 min utan trafik. Kallstart är ok.
- Fly-kostnaden har ett tak på 150 kr/mån (budgetvakten `tools/budgetvakt.mjs`, körs varje timme).

## Kvotbudget, Trafiklab Bronze
- Statisk: 50 hämtningar/mån → nattligt bygge, högst 1 gång/dygn (återanvänder dagens fil).
- Realtid: 30 000 anrop/mån ≈ 1 000/dygn ≈ 500 hämtningar av TripUpdates + VehiclePositions. Med 90 s mellan
  hämtningar räcker det till ca 12 timmars tittande per dygn (60 s → ca 8 h). Kvotvakten (token bucket, hårt tak 29 500)
  glesar ut takten om månaden går för fort, och realtid hämtas bara när någon lyssnar.

## Faser
1. **Grund** – klar 17 dec. Monorepo, PRINCIPER.md, nattlig datarelease. Tidtabell och typeahead läser från releasen.
2. **Realtid + störningar** – klar 17 dec. navet-api med kvotvakt. Tabellen, spårkartan och OTP läser från navet.
3. **Nästa: Gemensamt UI.** Lägg i navet så att alla prototyper kan hämta det i stället för att ha egna kopior:
   - `sl-stil`: SL-stilen (ljus och mörk) som en CSS-fil med färgtokens. Utgå från CSS:en som används i prototyperna
     (tabellen, resesöket i `bangzulu/otp/web/style.css`) och samla den på ett ställe.
   - Ikoner: färdsätt (T, J, L, B, båt, spårvagn), hiss, rulltrappa, trappa, uppgång, gång, störning.
   - Webbkomponenter utan ramverk, t.ex. linjebricka, avgångsrad, platsuppslagsfält (mot `/v1/places`),
     störningsruta och en kartbakgrund (Leaflet med CARTO när nyckel finns, annars OSM färgat i CSS).
   - Publiceras som filer (release eller GitHub Pages) med versionsnummer, så att v1 aldrig går sönder.
   - Flytta minst en prototyp (förslagsvis resesöket) till de gemensamma filerna och verifiera live.
4. **Utbyggnad:** arkiv (spara realtid/störningar över tid), kartlager, hisstatus, uttalslexikon.

## Läge just nu (18 dec)
- Datareleasen byggs varje natt (`.github/workflows/data.yml`, 02:23 UTC): `https://github.com/bangzulu/navet/releases/latest/download/<fil>`.
- navet-api: `https://navet-api.fly.dev` – `/v1/rt/*.pb`, `/v1/rt/snapshot`, `/v1/rt/stream` (SSE), `/v1/alerts`,
  `/v1/places`, `/v1/data/<fil>`, `/status`, `/health`.
- OTP (`bangzulu/otp`): grafen byggs varje natt i Actions (03:47 UTC) och deployas till Fly (`sl-otp`, privat) och
  resesöket (`sl-resesok.fly.dev`). Resesöket beskriver byten och utgångar utifrån OSM (`web/byte.py`): hiss/rulltrappa/
  trappa i tågets färdriktning, vilken del av tåget man ska åka i, vilken uppgång, och stegfri ruttning som undviker
  ensamma rulltrappor med växlande riktning.

## Secrets (namn, aldrig värden)
- navet: `STATIC` (Trafiklab statisk), `REALTIME` (Trafiklab realtid), `FLY` (Fly org-token).
- otp: `FLY`, `CARTO` (kartnyckel till resesöket).
- Gamla nycklar i tabellen, typeahead, tidtabell och sparkarta ska vara borttagna; ingen prototyp behöver en Trafiklab-nyckel.

## Arbetssätt
- Workflows startas av push eller manuellt. Verifiera live efter varje deploy (workflows skriver resultat som annotations).
- Lokalt: ladda ner `gtfs.zip` från senaste releasen, `npm run bygg -- <mapp> ut`, sedan `npm test`.
