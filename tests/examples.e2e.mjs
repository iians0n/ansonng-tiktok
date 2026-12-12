import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { chromium } from "playwright";
import { createWeatherServer } from "../examples/weather/weather-api/server.mjs";
import { createWeatherWebServer } from "../examples/weather/weather-web/server.mjs";
import { createApiServer } from "../examples/amulet/amulet-api/server.mjs";
import { createWebServer as createAmuletWebServer } from "../examples/amulet/amulet-web/server.mjs";

function listen(server) {
  server.listen(0, "127.0.0.1");
  return once(server, "listening").then(() => `http://127.0.0.1:${server.address().port}`);
}

async function close(server) {
  if (!server?.listening) return;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

test("the offline weather and amulet apps work through their local browser flows", async (t) => {
  const servers = [];
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  t.after(async () => {
    await browser.close();
    await Promise.all(servers.reverse().map(close));
  });

  const weatherApi = createWeatherServer();
  servers.push(weatherApi);
  const weatherApiUrl = await listen(weatherApi);
  const weatherWeb = createWeatherWebServer(weatherApiUrl);
  servers.push(weatherWeb);
  const weatherWebUrl = await listen(weatherWeb);

  const amuletApi = createApiServer();
  servers.push(amuletApi);
  const amuletApiUrl = await listen(amuletApi);
  const amuletWeb = createAmuletWebServer(amuletApiUrl);
  servers.push(amuletWeb);
  const amuletWebUrl = await listen(amuletWeb);

  const weatherPage = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const browserErrors = [];
  weatherPage.on("pageerror", (error) => browserErrors.push(error.message));
  await weatherPage.goto(weatherWebUrl, { waitUntil: "networkidle" });
  await weatherPage.locator("#place").waitFor({ state: "visible" });
  await weatherPage.waitForFunction(
    () =>
      document.querySelector("#place")?.textContent === "Seattle" &&
      document.querySelector("#temp")?.textContent === "14°",
  );
  assert.equal((await weatherPage.locator("#temp").innerText()).trim(), "14°");
  await weatherPage.locator('[data-unit="F"]').click();
  await weatherPage.waitForFunction(() => document.querySelector("#temp")?.textContent === "57°");
  assert.equal((await weatherPage.locator("#temp").innerText()).trim(), "57°");
  await weatherPage.locator('[data-unit="C"]').click();
  await weatherPage.locator('[data-city="kyoto"]').click();
  await weatherPage.waitForFunction(
    () =>
      document.querySelector("#place")?.textContent === "Kyoto" &&
      document.querySelector("#temp")?.textContent === "19°",
  );
  assert.equal((await weatherPage.locator("#temp").innerText()).trim(), "19°");

  // The latest city wins even when an earlier forecast arrives last.
  const held = weatherPage.waitForRequest((r) => r.url().endsWith("city=seattle"));
  const release = Promise.withResolvers();
  await weatherPage.route("**/api/weather?city=seattle", async (route) => {
    await release.promise;
    await route.continue();
  });
  await weatherPage.locator('[data-city="seattle"]').click();
  await held;
  const late = weatherPage.waitForResponse((r) => r.url().endsWith("city=seattle"));
  try {
    await weatherPage.locator('[data-city="marrakesh"]').click();
    await weatherPage.waitForFunction(
      () => document.querySelector("#place").textContent === "Marrakesh",
    );
  } finally {
    release.resolve();
  }
  await (await late).finished();
  await weatherPage.waitForLoadState("networkidle");
  assert.equal(await weatherPage.locator("#place").innerText(), "Marrakesh");

  const amuletPage = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  amuletPage.on("pageerror", (error) => browserErrors.push(error.message));
  let submittedPayload;
  amuletPage.on("request", (request) => {
    if (request.url() === `${amuletWebUrl}/api/craft` && request.method() === "POST") {
      submittedPayload = request.postDataJSON();
    }
  });
  await amuletPage.goto(amuletWebUrl, { waitUntil: "networkidle" });
  await amuletPage.locator('#designs input[name="kind"]').first().waitFor();
  await amuletPage.locator("#amulet-name").fill("  Dusk Lantern  ");
  await amuletPage.locator('input[name="kind"][value="ward"]').check();
  await amuletPage.locator('input[name="materialId"][value="labradorite"]').check();
  const craftResponse = amuletPage.waitForResponse(
    (response) =>
      response.url() === `${amuletWebUrl}/api/craft` && response.request().method() === "POST",
  );
  await amuletPage.locator("#craft").click();
  const response = await craftResponse;
  assert.equal(response.status(), 201);
  assert.deepEqual(submittedPayload, {
    name: "Dusk Lantern",
    kind: "ward",
    materialId: "labradorite",
  });
  const crafted = await response.json();
  assert.equal(crafted.name, "Dusk Lantern");
  assert.equal(crafted.kind, "Keepsake ward");
  assert.equal(crafted.material, "Labradorite");
  await amuletPage.locator("#amulet-title").getByText("Dusk Lantern").waitFor();
  assert.match(
    await amuletPage.locator("#amulet-kind").innerText(),
    /Keepsake ward \/ Labradorite/,
  );
  assert.deepEqual(browserErrors, []);
});
