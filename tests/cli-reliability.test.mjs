import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { after, before } from "node:test";
import { startWorkspace } from "../scripts/workspace.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(repoRoot, "cli", "baton.mjs");
const testToken = "cli-reliability-test-passcode";
let workspace;

before(async () => {
  workspace = await startWorkspace({ BATON_ACCESS_TOKEN: testToken });
});

after(async () => {
  await workspace?.close();
});

function fixture() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "baton-cli-review-"));
}

test("init preview lists planned files without writing to the repository", () => {
  const dir = fixture();
  try {
    const result = spawnSync(process.execPath, [cli, "init", dir, "--plan"], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const plan = JSON.parse(result.stdout);
    assert.equal(plan.plan, true);
    assert.ok(plan.files.includes(".mcp.json"));
    assert.equal(fs.existsSync(path.join(dir, ".baton")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("init refuses malformed agent JSON before creating Baton files", () => {
  const dir = fixture();
  try {
    fs.writeFileSync(path.join(dir, ".mcp.json"), "{broken");
    const result = spawnSync(process.execPath, [cli, "init", dir], { encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Cannot safely update/);
    assert.equal(fs.readFileSync(path.join(dir, ".mcp.json"), "utf8"), "{broken");
    assert.equal(fs.existsSync(path.join(dir, ".baton")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("mcp-config never embeds a command-line token", () => {
  const result = spawnSync(process.execPath, [cli, "mcp-config", "--token", "test-secret"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /test-secret/);
});

function runOnboard(dir) {
  return spawnSync(process.execPath, [
    cli, "init", dir,
    "--url", workspace.origin,
    "--token", testToken,
    "--mode", "replay",
    "--agent", "Codex",
    "--no-agent-files",
  ], { encoding: "utf8", timeout: 30_000 });
}

test("same-named repositories get distinct IDs and repeated onboarding of one path reuses its ID", async () => {
  const root = fixture();
  const first = path.join(root, "one", "sample-service");
  const second = path.join(root, "two", "sample-service");
  fs.mkdirSync(first, { recursive: true });
  fs.mkdirSync(second, { recursive: true });
  fs.writeFileSync(path.join(first, "README.md"), "First disposable repo fixture.\n");
  fs.writeFileSync(path.join(second, "README.md"), "Second disposable repo fixture.\n");

  try {
    const initial = runOnboard(first);
    assert.equal(initial.status, 0, `${initial.stdout}\n${initial.stderr}`);
    assert.match(initial.stdout, /Agent configuration skipped/);
    assert.doesNotMatch(initial.stdout, /MCP Wired|zero more CLI commands|Agent Files Installed/i);
    assert.equal(fs.existsSync(path.join(first, ".mcp.json")), false);
    const firstState = JSON.parse(fs.readFileSync(path.join(first, ".baton", "state.json"), "utf8"));
    assert.equal(Object.hasOwn(firstState, "authToken"), false);
    assert.doesNotMatch(JSON.stringify(firstState), new RegExp(testToken));

    const repeat = runOnboard(first);
    assert.equal(repeat.status, 0, `${repeat.stdout}\n${repeat.stderr}`);
    const repeatedState = JSON.parse(fs.readFileSync(path.join(first, ".baton", "state.json"), "utf8"));
    assert.equal(repeatedState.nodeId, firstState.nodeId, "same canonical path should retain its pod ID");

    const other = runOnboard(second);
    assert.equal(other.status, 0, `${other.stdout}\n${other.stderr}`);
    const secondState = JSON.parse(fs.readFileSync(path.join(second, ".baton", "state.json"), "utf8"));
    assert.notEqual(secondState.nodeId, firstState.nodeId, "different paths with the same basename must not collide");

    const stateResponse = await fetch(`${workspace.origin}/api/state`, {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    assert.equal(stateResponse.status, 200);
    const state = await stateResponse.json();
    const matching = state.nodes.filter((node) => node.repoPath === first || node.repoPath === second);
    assert.equal(matching.length, 2, "repeat onboarding must update the same path registration");
    assert.equal(new Set(matching.map((node) => node.id)).size, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("connect honors the agent-file preference through rule updates and re-registration", async () => {
  const first = fixture();
  try {
    const initial = runOnboard(first);
    assert.equal(initial.status, 0, initial.stderr);
    const addedRule = await fetch(`${workspace.origin}/api/admin/rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${testToken}` },
      body: JSON.stringify({ action: "add", rule: "Keep agent configuration disabled during routine bridge sync.", severity: "hard" }),
    });
    assert.equal(addedRule.status, 200);
    const bridge = spawnSync(process.execPath, [cli, "connect", first, "--once"], {
      encoding: "utf8", timeout: 30_000,
      env: { ...process.env, BATON_URL: workspace.origin, BATON_TOKEN: testToken },
    });
    assert.equal(bridge.status, 0, `${bridge.stdout}\n${bridge.stderr}`);
    assert.match(bridge.stdout, /Local Replay Reply/);
    assert.doesNotMatch(bridge.stdout, /Live Local Disk Code Scan/);
    assert.equal(fs.existsSync(path.join(first, ".mcp.json")), false, "plain connect must retain no-agent-files choice");
    assert.equal(fs.existsSync(path.join(first, "AGENTS.md")), false, "rule sync must not add agent instruction files");
    const syncedState = JSON.parse(fs.readFileSync(path.join(first, ".baton", "state.json"), "utf8"));
    assert.equal(syncedState.syncAgentFiles, false);
    assert.match(fs.readFileSync(path.join(first, ".baton", "SKILL.md"), "utf8"), /Keep agent configuration disabled/);

    fs.writeFileSync(path.join(first, ".baton", "state.json"), JSON.stringify({ ...syncedState, nodeId: "missing-after-reset" }));
    const restored = spawnSync(process.execPath, [cli, "connect", first, "--once"], {
      encoding: "utf8", timeout: 30_000,
      env: { ...process.env, BATON_URL: workspace.origin, BATON_TOKEN: testToken },
    });
    assert.equal(restored.status, 0, `${restored.stdout}\n${restored.stderr}`);
    assert.match(restored.stdout, /re-registering via/);
    assert.equal(fs.existsSync(path.join(first, ".mcp.json")), false, "re-registration must retain no-agent-files choice");
    assert.equal(JSON.parse(fs.readFileSync(path.join(first, ".baton", "state.json"), "utf8")).syncAgentFiles, false);

    const optedIn = spawnSync(process.execPath, [cli, "init", first, "--url", workspace.origin, "--mode", "replay", "--agent", "Codex"], {
      encoding: "utf8", timeout: 30_000,
      env: { ...process.env, BATON_URL: workspace.origin, BATON_TOKEN: testToken },
    });
    assert.equal(optedIn.status, 0, `${optedIn.stdout}\n${optedIn.stderr}`);
    assert.equal(JSON.parse(fs.readFileSync(path.join(first, ".baton", "state.json"), "utf8")).syncAgentFiles, true);
    assert.equal(fs.existsSync(path.join(first, ".mcp.json")), true, "explicit init opts into agent config installation");

    // The explicit flag must still override an earlier opt-in.
    const statePath = path.join(first, ".baton", "state.json");
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    fs.writeFileSync(statePath, JSON.stringify({ ...state, contextVersion: 0 }));
    fs.unlinkSync(path.join(first, ".mcp.json"));
    const skipped = spawnSync(process.execPath, [cli, "connect", first, "--once", "--no-agent-files"], {
      encoding: "utf8", timeout: 30_000,
      env: { ...process.env, BATON_URL: workspace.origin, BATON_TOKEN: testToken },
    });
    assert.equal(skipped.status, 0, skipped.stderr);
    assert.equal(fs.existsSync(path.join(first, ".mcp.json")), false);
    assert.equal(JSON.parse(fs.readFileSync(statePath, "utf8")).syncAgentFiles, false);
  } finally {
    fs.rmSync(first, { recursive: true, force: true });
  }
});

test("connect bridge retries transient sync failures", async () => {
  let syncCalls = 0;
  const fake = createServer((req, res) => {
    if (req.method === "GET" && req.url.startsWith("/api/context/")) {
      res.writeHead(200, { "Content-Type": "application/json" }).end("{}");
      return;
    }
    if (req.method === "POST" && req.url === "/api/mcp/sync") {
      syncCalls++;
      if (syncCalls === 1) {
        res.writeHead(503, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "temporary failure" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({
        node: { id: "retry-pod" },
        globalContext: { contextVersion: 0 },
        syncedRuleVersion: 0,
        inboxMessages: [],
        pendingDelegatedTasks: [],
        unreadSpaceMentions: [],
      }));
      return;
    }
    res.writeHead(404).end();
  });
  fake.listen(0, "127.0.0.1");
  await once(fake, "listening");
  const address = fake.address();
  const origin = `http://127.0.0.1:${address.port}`;
  const dir = fixture();
  fs.mkdirSync(path.join(dir, ".baton"));
  fs.writeFileSync(path.join(dir, ".baton", "state.json"), JSON.stringify({ nodeId: "retry-pod", serverUrl: origin }));
  const child = spawn(process.execPath, [cli, "connect", dir, "--url", origin, "--interval", "500"], {
    env: { ...process.env, BATON_URL: origin, BATON_TOKEN: "" },
    stdio: "ignore",
  });

  try {
    const deadline = Date.now() + 10_000;
    while (syncCalls < 2 && Date.now() < deadline && child.exitCode === null) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(syncCalls >= 2, "bridge should retry after a transient 503 and reach the successful cycle");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
    await new Promise((resolve) => fake.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
