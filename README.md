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
| `meta.json` | byggtid, GTFS-version och giltighet |
| `gtfs.zip` | SL:s GTFS Regional (statisk), som den hämtades från Trafiklab |

Fler filer läggs till i fas 1. Byggprinciperna finns i [PRINCIPER.md](PRINCIPER.md).

Källor: GTFS © SL/Samtrafiken via Trafiklab (CC0 1.0).
