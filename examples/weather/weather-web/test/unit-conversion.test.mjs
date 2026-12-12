import test from "node:test";
import assert from "node:assert/strict";
import { createWeatherServer } from "../../weather-api/server.mjs";
import { createWeatherWebServer } from "../server.mjs";
import { formatTemperature } from "../src/unit-conversion.js";

function listen(server) {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)),
  );
}

test("formats Celsius and Fahrenheit from canonical Celsius values", () => {
  assert.equal(formatTemperature(14), "14°");
  assert.equal(formatTemperature(14, "F"), "57°");
  assert.equal(formatTemperature(-1, "F"), "30°");
});

test("serves its module and proxies city data from the offline API", async (t) => {
  const api = createWeatherServer();
  const apiUrl = await listen(api);
  const web = createWeatherWebServer(apiUrl);
  const webUrl = await listen(web);
  t.after(async () => {
    await Promise.all([api, web].map((server) => new Promise((resolve) => server.close(resolve))));
  });

  const page = await fetch(webUrl).then((response) => response.text());
  assert.match(page, /id="place"/);
  assert.match(
    await fetch(`${webUrl}/app.js`).then((response) => response.text()),
    /formatTemperature/,
  );
  assert.equal((await fetch(`${webUrl}/src/unit-conversion.js`)).status, 200);
  const weather = await fetch(`${webUrl}/api/weather?city=seattle`).then((response) =>
    response.json(),
  );
  assert.equal(weather.temp, 14);
  assert.equal((await fetch(`${webUrl}/api/weather?city=constructor`)).status, 404);
  assert.equal((await fetch(`${webUrl}/%E0%A4%A`)).status, 400);
  assert.equal(
    (await fetch(webUrl)).status,
    200,
    "the server remains available after a malformed path",
  );
});
