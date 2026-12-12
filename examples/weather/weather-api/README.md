# Weather API

An offline, deterministic Node HTTP service for the companion dashboard. No install or credentials required.

```sh
PORT=4181 npm start
```

- `GET /api/cities` lists four selectable cities.
- `GET /api/weather?city=seattle` returns a city snapshot, conditions, hourly outlook and seven-day forecast. `temp`, `high`, `low`, and hourly and daily values use Celsius as the canonical unit. Valid IDs: `seattle`, `kyoto`, `reykjavik`, `marrakesh`.
- Unknown cities return HTTP 404 with JSON `{ "error", "available" }`.
- Values are fixture data and are consistent across requests. They describe an illustrative day, not live weather.

Fixtures are illustrative, fixed sample data rather than live forecasts.
