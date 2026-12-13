import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { startWorkspace } from "../scripts/workspace.mjs";

const uri = "baton://team/updates";
const pass = "isolated-test-only";
const headers = { Authorization: `Bearer ${pass}` };

async function connect(origin, name, extraHeaders = {}) {
  const client = new Client({ name, version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("/api/mcp", origin), {
    requestInit: { headers: extraHeaders },
  });
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const response = await client.callTool({ name, arguments: args });
    assert.ok(!response.isError, name + ": " + response.content[0].text);
    return response.content[0].text;
  };
  return {
    client,
    transport,
    call,
    json: async (...args) => JSON.parse(await call(...args)),
    async close() {
      try {
        if (transport.sessionId) await transport.terminateSession();
      } finally {
        await client.close();
      }
    },
  };
}

test(
  "A single HTTP URL connects two teams, pushes changes, and retains chat through a server restart",
  { timeout: 30000 },
  async (t) => {
    const app = await startWorkspace({ BATON_CLOUD_MODE: "1", BATON_ACCESS_TOKEN: pass });
    const active = new Set();
    t.after(async () => {
      await Promise.allSettled([...active].map((c) => c.close()));
      await app.close();
    });
    const add = async (name) => {
      const user = await connect(app.origin, name, headers);
      active.add(user);
      return user;
    };
    const web = await add("Web");
    const api = await add("API");
    assert.notEqual(web.transport.sessionId, api.transport.sessionId);
    const catalog = await web.client.listTools();
    assert.equal(new Set(catalog.tools.map((t) => t.name)).size, 13);
    assert.equal((await api.client.listResources()).resources[0].uri, uri);
    const initial = await web.json("baton_catch_up");
    assert.equal(initial.members.length, 0);
    const identity = { name: "Rin", team: "Weather API" };
    const owner = await api.json("baton_join_team", identity);
    const peer = await web.json("baton_join_team", { name: "Lee", team: "Weather Web" });
    assert.notEqual(owner.nodeId, peer.nodeId);
    await api.call("baton_sync_context", {
      nodeId: owner.nodeId,
      currentTask: "Confirm response schema",
    });
    const prior = await web.json("baton_catch_up");
    const same = await api.json("baton_join_team", { name: " rin ", team: "weather api" });
    assert.equal(same.nodeId, owner.nodeId);
    assert.equal(same.revision, prior.revision);
    assert.equal(same.members.find((m) => m.id === owner.nodeId).task, "Confirm response schema");
    assert.match(await web.call("baton_list_pods"), /Weather API/);
    const q = await web.json("baton_ask_peer", {
      fromNodeId: peer.nodeId,
      toNodeId: owner.nodeId,
      subject: "Temperature unit",
      body: "What does the API send?",
    });
    await api.call("baton_reply_peer", {
      messageId: q.messageId,
      reply: "Celsius only.",
      repliedBy: "Rin",
    });
    const notifications = [];
    web.client.setNotificationHandler(ResourceUpdatedNotificationSchema, (n) => {
      notifications.push(n.params.uri);
    });
    await web.client.subscribeResource({ uri });
    const message = {
      name: "Rin",
      message: "Handoff: keep the API in Celsius. Convert once in the web UI.",
      requestId: "weather-1",
    };
    const posted = await api.json("baton_chat", message);
    assert.match(posted.reply, /saved/i);
    const retried = await api.json("baton_chat", message);
    assert.equal(retried.revision, posted.revision);
    assert.equal(retried.userMessageId, posted.userMessageId);
    for (let i = 0; !notifications.length && i < 60; i++) await delay(100);
    assert.deepEqual(notifications, [uri]);
    const resource = await web.client.readResource({ uri });
    const latest = JSON.parse(resource.contents[0].text);
    assert.equal(latest.messages.filter((m) => m.body === message.message).length, 1);
    await web.client.unsubscribeResource({ uri });
    assert.match(
      (await web.json("baton_chat", { name: "Lee", message: "What changed?" })).reply,
      /Celsius/,
    );
    for (const user of active) await user.close();
    active.clear();
    await app.restart();
    const newcomer = await add("Mobile");
    const history = await newcomer.json("baton_catch_up");
    assert.equal(history.members.length, 2);
    assert.ok(history.messages.some((m) => m.body === message.message));
    assert.ok(history.updates.some((u) => /Celsius/.test(u.detail)));
    assert.ok(!JSON.stringify(history).includes(pass));
  },
);

test("Protected workspace guards chat, MCP sessions, origins and invalid writes", async (t) => {
  const app = await startWorkspace({ BATON_ACCESS_TOKEN: pass });
  t.after(() => app.close());
  const get = (path, h = {}) => fetch(app.origin + path, { headers: h, redirect: "manual" });
  assert.equal((await get("/team?connect=1")).status, 307);
  for (const path of ["/api/mcp", "/api/team"]) {
    assert.equal((await get(path)).status, 401);
    assert.equal((await get(path, { ...headers, origin: "https://other.invalid" })).status, 403);
  }
  assert.equal((await get("/api/mcp", { ...headers, "mcp-session-id": "expired" })).status, 404);
  const initial = await get("/api/team", headers);
  assert.equal(initial.status, 200);
  const tag = initial.headers.get("etag");
  const post = (body) =>
    fetch(app.origin + "/api/team", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await post({ action: "join", name: " ", team: "Test" })).status, 400);
  assert.equal((await post({ action: "chat", name: "A", message: "a".repeat(2001) })).status, 400);
  assert.equal((await get("/api/team", { ...headers, "If-None-Match": tag })).status, 304);
  const note = { action: "chat", name: "A", message: "Publish the unit.", requestId: "note1" };
  assert.equal((await post(note)).status, 200);
  assert.equal((await post({ ...note, message: "Different message" })).status, 409);
  assert.equal((await get("/api/team", { ...headers, "If-None-Match": tag })).status, 200);
});

test("Local MCP needs no setup and rejects invalid tools and demo joins", async (t) => {
  const app = await startWorkspace({ BATON_DEMO_MODE: "1" });
  t.after(() => app.close());
  const { client, close } = await connect(app.origin, "Demo");
  try {
    for (const [name, args] of [
      ["baton_join_team", { name: "Rin", team: "Weather" }],
      ["baton_chat", { message: "" }],
      ["baton_catch_up", { mutate: true }],
    ]) {
      const result = await client.callTool({ name, arguments: args });
      assert.equal(result.isError, true);
    }
    await assert.rejects(client.readResource({ uri: "baton://unknown" }), /Unknown team resource/);
  } finally {
    await close();
  }
});
