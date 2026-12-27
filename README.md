# Navet

Gemensam backend för SL-prototyperna (tabellen, spårkartan, tidtabell, platsuppslaget, OTP-resesöket).
Statisk data byggs en gång per natt och publiceras som filer. Realtid och störningar (fas 2) hämtas på
ett ställe och delas ut, så att Trafiklab-kvoten (Bronze) räcker.

## Datareleasen

Senaste versionen, utan nyckel:

```
https://github.com/bangzulu/navet/releases/latest/download/<fil>
```

| Fil | Innehåll |
|---|---|
| `meta.json` | byggtid, referensdag, GTFS-version, antal och kontrollsumma per fil |
| `gtfs.zip` | SL:s GTFS Regional (statisk) som den hämtades från Trafiklab – för OTP och egna byggen |
| `ul-gtfs.zip`, `ul-gtfs.datum` | UL:s (Uppsala län) GTFS Regional, hämtas en gång per vecka – för resor till Uppsala, Knivsta och Arlanda i OTP |
| `lines.json` | linjer (`metro:13`, `ferry:13@2071` för andra företag än SL) med namn, alias, variant (27S → 27) och per `direction_id` körmönster med stopområden, andel turer och shape |
| `stops.json` | stopområden (trafikslag, linjer, avgångar på referensdagen, lägen) och hållplatslägen (läge, linjer) |
| `trips.json` | tur → linje och `direction_id`: `{linjer: [id…], turer: {trip_id: [linjeindex, direction_id]}}` (för realtid, där SL bara anger trip_id) |
| `shapes.geojson` | förenklade linjesträckningar (ca 5 m) för varje körmönster i `lines.json` |
| `idmap.json` | korsreferens: GTFS-stopområde ↔ SL:s stopområdesnummer ↔ SL-site (ägare + alla) ↔ platsuppslagets plats; siter med sina stopområden |
| `sl_sites.json`, `sl_stop_points.json` | SL Transport-API:ts siter (med stopområden) och stoppunkter, hämtade en gång per natt |
| `places.json` | platsuppslagets platser (samma format som `bangzulu/typeahead/data/places.json`) |

**Referensdag** är nästa tisdag–torsdag: turer och avgångar räknas för den dagen, så att siffrorna speglar en vardag.

### Exempel

```js
const BAS = 'https://github.com/bangzulu/navet/releases/latest/download/';
const { linjer } = await (await fetch(BAS + 'lines.json')).json();
const roda = linjer.find(l => l.id === 'metro:14');
roda.riktningar[0].monster[0].stopp; // GTFS-stopområden i ordning
```

I webbläsaren går filerna inte att hämta direkt från GitHub (CORS); läs dem i ett bygge eller via navet-api (fas 2).

## navet-api

`https://navet-api.fly.dev` – en liten maskin i Stockholm (Fly). Startar vid anrop och stänger av sig själv efter 60 min utan anrop. Allt svarar med CORS, så det går att
anropa direkt från en webbsida.

| Anrop | Svar |
|---|---|
| `GET /v1/rt/TripUpdates.pb`, `VehiclePositions.pb`, `ServiceAlerts.pb` | rå GTFS-RT, samma format som Trafiklab, utan nyckel. Huvudet `x-hamtad`/`x-alder` säger hur färskt |
| `GET /v1/rt/snapshot` | fordon (avkodade, med navets linje-id) och antal turer/inställda |
| `GET /v1/rt/stream` | Server-Sent Events: ett `snapshot` varje gång ny data finns |
| `GET /v1/alerts?linje=metro:14&trafikslag=metro&site=9192&stopomrade=…&kategori=trafik` | störningar från SL Deviations: kategori (trafik/tillganglighet/info), akut, enskild avgång, linjer och stopområden med navets id |
| `GET /v1/places?q=…&types=stop,poi,address,extra,line` | platsuppslaget plus linjer (samma svar som tidigare platsuppslag.fly.dev/api/places; `debug=1` ger alla fält). `/api/places` fungerar också. Testbänken: `/platsuppslag/` |
| `GET /v1/data/<fil>` | datareleasens filer, t.ex. `lines.json` (komprimerade, cache 15 min) |
| `GET /ui/v1/<fil>` | gemensamt UI: `sl-stil.css`, `komponenter.js` m.fl. (cache 5 min). Se [ui/README.md](ui/README.md) |
| `POST /v1/bevakningar` | linjebevakning: trafikhindrande störningar på valda linjer och sträckor, valda dagar och tider, till ntfy. Svarar med `id` och `nyckel` |
| `GET`/`PUT`/`DELETE /v1/bevakningar/<id>` | läs, ändra eller ta bort (huvudet `x-nyckel`). `POST /v1/bevakningar/testa` skickar en provavisering |
| `GET /v1/bevakningar/kontroll` | väcker navet och kontrollerar bevakningarna (`.github/workflows/bevakning.yml`, var 10:e minut) |
| `GET /status` | kvot, flödenas ålder, störningar, bevakningar, platser, release |

**Kvotvakten:** realtid hämtas bara när någon frågar, högst var 30:e sekund (ServiceAlerts var 120:e). Varje hämtning
kostar en pollett ur en hink som fylls med 29 500 per månad och rymmer 1 000, så det blir tätt när någon tittar men
aldrig mer än Bronze-kvoten (30 000/månad). När hinken är tom skickas senaste data.

## Budgetvakt för Fly

Fly har inget kostnadstak på Pay As You Go, så `.github/workflows/budget.yml` kör `tools/budgetvakt.mjs` varje timme.
Den uppskattar månadens kostnad för alla appar i organisationen (Flys listpriser + 25 % regionpåslag, 11 kr/USD,
alltså hellre för högt) och:

- vid **80 %** öppnar den en issue här (du får mejl)
- vid **100 %** stänger den av allt utom `navet-api`, `tabellen` och `resesok` (OTP först i praktiken)
- vid **110 %** stänger den av allt

Avstängda maskiner spärras (cordon), så att Flys proxy inte väcker dem, och släpps den 1:a nästa månad.
Taket ändras med `BUDGET_KR` i workflowen (nu **150 kr**); höjer du det släpps spärrarna vid nästa körning.
Senaste läget finns i releasen `budget` (`budget-rapport.json`) och i körningens sammanfattning.

Byggprinciperna finns i [PRINCIPER.md](PRINCIPER.md).

## Använd av

- [typeahead](https://github.com/bangzulu/typeahead) – `gtfs.zip`
- [tidtabell](https://github.com/bangzulu/tidtabell) – `gtfs.zip`, `sl_sites.json`, `sl_stop_points.json`, `places.json`
- [otp](https://github.com/bangzulu/otp) – `gtfs.zip` och `ul-gtfs.zip` till den nattliga grafen; realtid och platsuppslag via navet-api
- [tabellen](https://github.com/bangzulu/tabellen) – `gtfs.zip`; realtid via navet-api
- [sparkarta](https://github.com/bangzulu/sparkarta) – `gtfs.zip`; realtid via navet-api

Källor: GTFS © SL/Samtrafiken via Trafiklab (CC0 1.0).
