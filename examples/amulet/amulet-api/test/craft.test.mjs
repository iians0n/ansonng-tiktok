import test from "node:test";
import assert from "node:assert/strict";
import { createApiServer } from "../server.mjs";

async function withApi(run) {
  const server = createApiServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("catalog lists four stones and three designs", async () =>
  withApi(async (base) => {
    const response = await fetch(`${base}/api/catalog`);
    const catalog = await response.json();
    assert.equal(response.status, 200);
    assert.equal(catalog.materials.length, 4);
    assert.equal(catalog.designs.length, 3);
  }));

test("craft returns a stable, inspectable keepsake", async () =>
  withApi(async (base) => {
    const response = await fetch(`${base}/api/craft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "North Star", kind: "compass", materialId: "moonstone" }),
    });
    const amulet = await response.json();
    assert.equal(response.status, 201);
    assert.equal(amulet.name, "North Star");
    assert.equal(amulet.element, "Tide");
    assert.equal(amulet.power, "Finds a gentle next step");
    assert.equal(amulet.id, "amulet-moonstone-compass");
  }));

test("invalid choices and malformed JSON return helpful client errors", async () =>
  withApi(async (base) => {
    const unknown = await fetch(`${base}/api/craft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Wish", kind: "dragon", materialId: "moonstone" }),
    });
    assert.equal(unknown.status, 400);
    assert.match((await unknown.json()).error, /choose/i);
    const malformed = await fetch(`${base}/api/craft`, { method: "POST", body: "{" });
    assert.equal(malformed.status, 400);
  }));
