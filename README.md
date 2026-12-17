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
| `lines.json` | linjer (`metro:13`, `ferry:13@2071` för andra företag än SL) med namn, alias, variant (27S → 27) och per `direction_id` körmönster med stopområden, andel turer och shape |
| `stops.json` | stopområden (trafikslag, linjer, avgångar på referensdagen, lägen) och hållplatslägen (läge, linjer) |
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

Byggprinciperna finns i [PRINCIPER.md](PRINCIPER.md).

## Använd av

- [typeahead](https://github.com/bangzulu/typeahead) – `gtfs.zip`
- [tidtabell](https://github.com/bangzulu/tidtabell) – `gtfs.zip`, `sl_sites.json`, `sl_stop_points.json`, `places.json`
- [otp](https://github.com/bangzulu/otp) – `gtfs.zip` till den nattliga grafen

Källor: GTFS © SL/Samtrafiken via Trafiklab (CC0 1.0).
