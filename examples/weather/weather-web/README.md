# Fieldnotes Weather UI

A small responsive browser interface for the sibling [weather API](../weather-api/README.md). It keeps Celsius as the API value and converts values for display with `src/unit-conversion.js`.

## Run both services

Open two terminals in the example folders. Node.js 22 is sufficient. The app uses built-in Node modules and fixed fixture data, with no package install, API key, or network forecast dependency.

```sh
# Terminal 1, from examples/weather/weather-api
PORT=4181 npm start

# Terminal 2, from examples/weather/weather-web
API_URL=http://127.0.0.1:4181 PORT=4180 npm start
```

Then open <http://127.0.0.1:4180>. Select a city, switch °C/°F, or refresh. The UI service forwards `/api/*` requests to `API_URL`. It serves the browser's conversion module from `/src/unit-conversion.js`.

## Verify without running either service

```sh
npm test
```

The tests start both servers on temporary loopback ports and stop them when finished. The displayed forecasts are illustrative fixed samples, not weather observations.
