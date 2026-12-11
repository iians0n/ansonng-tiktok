import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..");

async function getFreePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

test("Replay falls back without a fixture and the handoff survives restart", { timeout: 30000 }, async () => {
  // Exercise a production build with no replay fixture, without touching the real data directory.
  const dir = await mkdtemp(path.join(os.tmpdir(), "baton-no-replay-"));
  let child;
  let startupLog = "";
  const env = { ...process.env, BATON_DB_PATH: path.join(dir, "workspace.db"), NEXT_TELEMETRY_DISABLED: "1" };
  for (const name of ["BATON_ACCESS_TOKEN", "BATON_CLOUD_MODE", "OPENAI_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"]) {
    delete env[name];
  }
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    await exited;
  }
  async function start() {
    const port = await getFreePort();
    const base = "http://127.0.0.1:" + port;
    startupLog = "";
    child = spawn(process.execPath, [path.join(root, "node_modules", "next", "dist", "bin", "next"),
      "start", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: dir, env, stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk) => { startupLog = (startupLog + chunk).slice(-4000); });
    }
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && child.exitCode === null) {
      const res = await fetch(base + "/api/health", { signal: AbortSignal.timeout(1000) }).catch(() => null);
      if (res?.ok) return base;
      await sleep(100);
    }
    throw new Error("Local fallback server did not start:\n" + startupLog);
  }
  async function post(base, route, data) {
    const response = await fetch(base + route, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data), signal: AbortSignal.timeout(5000),
    });
    const json = await response.json();
    assert.equal(response.status, 200, JSON.stringify(json));
    return json;
  }
  try {
    for (const file of [".next", "node_modules", "package.json", "next.config.ts"]) {
      await symlink(path.join(root, file), path.join(dir, file));
    }
    let base = await start();
    await post(base, "/api/reset", { seedProfile: "real_repos" });
    const first = await post(base, "/api/handoff", { nodeId: "api-gateway", mode: "replay" });
    assert.equal(first.executionMode, "replay");
    assert.match(first.traceLabel, /^\[LOCAL DETERMINISTIC SYNTHESIS\]/);
    assert.ok(first.humanBrief.currentGoal);
    assert.ok(first.agentPayload.nextActionTask);
    await stop();

    base = await start();
    const second = await post(base, "/api/handoff", { nodeId: "api-gateway", mode: "replay" });
    assert.equal(second.generatedAt, first.generatedAt, "unchanged state uses the persisted handoff");
    assert.deepEqual(second.humanBrief, first.humanBrief);
  } finally {
    await stop();
    await rm(dir, { recursive: true, force: true });
  }
});
