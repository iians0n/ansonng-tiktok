import test from "node:test";
import assert from "node:assert/strict";
import { createApiServer } from "../../amulet-api/server.mjs";
import { createWebServer } from "../server.mjs";

function listen(server) {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)),
  );
}
function close(server) {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

test("web app serves its page and proxy forwards the crafting workflow", async () => {
  const apiServer = createApiServer();
  const apiUrl = await listen(apiServer);
  const webServer = createWebServer(apiUrl);
  const webUrl = await listen(webServer);
  try {
    const page = await fetch(webUrl);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Make this amulet/);
    const source = await fetch(webUrl + "/src/craft-request.js");
    assert.equal(source.status, 200);
    assert.match(await source.text(), /buildCraftRequest/);
    const catalog = await fetch(webUrl + "/api/catalog");
    assert.equal((await catalog.json()).materials.length, 4);
    const craft = await fetch(webUrl + "/api/craft", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "North Star", kind: "compass", materialId: "moonstone" }),
    });
    assert.equal(craft.status, 201);
    assert.equal((await craft.json()).name, "North Star");
    assert.equal((await fetch(webUrl + "/unknown")).status, 404);
    assert.equal((await fetch(webUrl + "/%E0%A4%A")).status, 400);
  } finally {
    await close(webServer);
    await close(apiServer);
  }
});
