# Byggprinciper

Gäller navet och alla SL-prototyper som använder det.

## Data och kvot
- Trafiklab Bronze är taket. Allt som hämtas från Trafiklab går via navet; prototyperna behöver aldrig en Trafiklab-nyckel.
- Statisk GTFS hämtas högst en gång per dygn (nattligt bygge). Körs bygget igen samma dygn återanvänds dagens fil.
- Statisk data byggs i GitHub Actions och publiceras som filer, aldrig när en sida körs.
- Dataformaten versioneras. Ett fält i v1 ändras aldrig så att något går sönder: nya fält är ok, brytande ändring blir v2 bredvid.
- Prototyperna sparar senast hämtade data och har en reservlösning när navet inte svarar.

## Säkerhet och drift
- Publika repon. Nycklar finns bara som secrets (`STATIC`, `REALTIME`, `FLY`), aldrig i koden eller i chatten.
- Inget GitHub-användarnamn i publika URL:er.
- Fly i `arn`, minsta maskin. Auto-stop där kallstart är ok; alltid igång bara när det ger tydlig nytta. Kostnaden stäms av först.
- Testbart lokalt på Macen och flyttbart till NAS eller Fly.
- Verifiera live efter varje deploy.

## Gränssnitt
- WCAG 2.2 AA: axe utan anmärkningar, fungerar i 320 px bredd, skärmläsartext, paus för allt som uppdateras av sig självt.
- SL-stil (ljus och mörk) med färgtokens, aldrig hårdkodade hex-värden. Instrument Sans som reserv för SL Gothic.
- Riktning enligt GTFS `direction_id` (Riktning 1/2), inte norr/söder.
- Svenska i gränssnitt och dokumentation.

## Arbetssätt
- Node där det går. Python bara där det inte är utbytbart (OSM-bearbetning med pyosmium m.m.).
- Inga beroenden utan anledning; Node:s inbyggda moduler och testlöpare räcker långt.
- Inställningar görs hellre i webbgränssnitt (GitHub, Fly, Trafiklab) än i terminalen.
