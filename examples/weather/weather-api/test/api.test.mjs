import test from "node:test";
import assert from "node:assert/strict";
import { createWeatherServer } from "../server.mjs";

test("offline fixture has hourly and weekly forecast data", async (t) => {
  const server = createWeatherServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${base}/api/weather?city=kyoto`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.temp, 19);
  assert.equal(data.hourly.length, 8);
  assert.equal(data.daily.length, 7);
});

test("cities are listed and unknown or inherited property names are rejected", async (t) => {
  const server = createWeatherServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const places = await fetch(`${base}/api/cities`).then((response) => response.json());
  assert.equal(places.length, 4);
  for (const name of ["atlantis", "constructor", "__proto__"]) {
    const response = await fetch(`${base}/api/weather?city=${name}`);
    assert.equal(response.status, 404);
    assert.ok((await response.json()).available.includes("kyoto"));
  }
});
