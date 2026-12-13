import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, mkdir, readFile, rm, writeFile, chmod, symlink, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const cli = join(root, "cli/baton.mjs");

async function fixture(t, installed = ["codex", "gemini"]) {
  const dir = await mkdtemp(join(tmpdir(), "baton-agent-switch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  await mkdir(bin);
  const calls = join(dir, "calls.jsonl");
  for (const name of installed) {
    const stub = `#!/usr/bin/env node
const fs=require('node:fs');
const args=process.argv.slice(2);
let prompt='';
process.stdin.setEncoding('utf8');process.stdin.on('data',c=>prompt+=c);
process.stdin.on('end',()=>{
 if(${JSON.stringify(name)}==='gemini'){prompt=args.at(-1)||prompt;}
 fs.appendFileSync(process.env.BATON_FAKE_CALLS,JSON.stringify({name:${JSON.stringify(name)},args,cwd:process.cwd(),prompt})+'\\n');
 if(${JSON.stringify(name)}==='gemini'&&prompt.includes('invalid auth probe')){process.stderr.write('API_KEY_INVALID test-secret-fixture\\n');process.exit(1);}
 if(${JSON.stringify(name)}==='codex'){const i=args.indexOf('-o');if(i>=0)fs.writeFileSync(args[i+1],'codex reply');}
 process.stdout.write(${JSON.stringify(name)}+' reply');
});
`;
    const file = join(bin, name);
    await writeFile(file, stub);
    await chmod(file, 0o755);
  }
  await symlink(process.execPath, join(bin, process.platform === "win32" ? "node.exe" : "node"));
  const repos = [];
  for (const [index, agent] of [[0, "Gemini CLI"], [1, "Codex CLI"]]) {
    const repo = join(dir, `repo-${index}`);
    await mkdir(join(repo, ".baton"), { recursive: true });
    await writeFile(
      join(repo, ".baton/state.json"),
      JSON.stringify({
        nodeId: `pod-${index}`,
        name: `repo-${index}`,
        activeAgent: agent,
        humanOwner: "Test Engineer",
        serverUrl: "http://127.0.0.1",
        authToken: "",
        contextVersion: 1,
        syncAgentFiles: false,
      }),
    );
    repos.push(await realpath(repo));
  }
  let postSync = 0;
  const remoteRequests = [];
  const mentions = [];
  const messages = [];
  const server = createServer((req, res) => {
    remoteRequests.push(`${req.method} ${req.url}`);
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.method === "GET" && req.url.startsWith("/api/context/")) {
        const nodeId = decodeURIComponent(req.url.split("/").at(-1));
        res.end(JSON.stringify({ node: { id: nodeId, activeAgent: nodeId === "pod-1" ? "Codex CLI" : "Gemini CLI", humanOwner: "Test Engineer" } }));
      } else if (req.method === "POST" && req.url === "/api/mcp/sync") {
        postSync++;
        const body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
        res.end(JSON.stringify({
          node: { id: body.nodeId, name: body.nodeId, activeAgent: body.nodeId === "pod-1" ? "Codex CLI" : "Gemini CLI", humanOwner: "Test Engineer" },
          globalContext: { contextVersion: 1, constraints: [] },
          syncedRuleVersion: 1,
          ackedNewRules: false,
          unreadSpaceMentions: mentions,
          inboxMessages: [],
          pendingDelegatedTasks: [],
        }));
      } else if (req.method === "POST" && req.url === "/api/spaces/messages") {
        messages.push(JSON.parse(Buffer.concat(chunks).toString()));
        res.end(JSON.stringify({ message: { id: "reply-1" } }));
      } else {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Not found" }));
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose())));
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  for (const [index, repo] of repos.entries()) {
    const statePath = join(repo, ".baton/state.json");
    const state = JSON.parse(await readFile(statePath, "utf8"));
    state.serverUrl = origin;
    await writeFile(statePath, JSON.stringify(state));
  }
  const children = new Set();
  t.after(() => Promise.all([...children].map((child) => stopChild(child))));
  return { dir, bin, calls, repos, origin, children, remoteRequests, mentions, messages, get postSync() { return postSync; } };
}

function startBridge(f, repo, extraArgs = []) {
  const child = spawn(process.execPath, [cli, "connect", repo, "--interactive", "--interval", "500", ...extraArgs], {
    cwd: repo,
    env: { HOME: f.dir, PATH: f.bin, BATON_FAKE_CALLS: f.calls, NO_COLOR: "1", BATON_URL: "", BATON_TOKEN: "" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  f.children.add(child);
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (s) => { output += s; });
  child.stderr.on("data", (s) => { output += s; });
  child.output = () => output.replace(/\x1b\[[0-9;]*m/g, "");
  return child;
}

async function waitFor(child, pattern, timeout = 5000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (pattern.test(child.output())) return child.output();
    if (child.exitCode !== null) throw new Error(`Bridge exited before ${pattern}: ${child.output()}`);
    await delay(20);
  }
  throw new Error(`Timed out waiting for ${pattern}: ${child.output()}`);
}

async function send(child, line, promptPattern) {
  const previous = child.output().length;
  child.stdin.write(`${line}\n`);
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const suffix = child.output().slice(previous);
    if (promptPattern.test(suffix)) return suffix;
    if (child.exitCode !== null) throw new Error(`Bridge exited after ${line}: ${child.output()}`);
    await delay(20);
  }
  throw new Error(`No response to ${line}: ${child.output()}`);
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, "exit");
  child.stdin.write("/quit\n");
  let timer;
  await Promise.race([done, new Promise((resolveTimer) => {
    timer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      resolveTimer();
    }, 1500);
  })]);
  clearTimeout(timer);
}

async function records(file) {
  try {
    return (await readFile(file, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

test("interactive Baton connect switches local agents, preserves unavailable-agent selection, and runs each prompt with the selected CLI", { timeout: 20_000 }, async (t) => {
  const f = await fixture(t, ["codex", "gemini"]);
  const bridge = startBridge(f, f.repos[0]);
  t.after(() => stopChild(bridge));
  await waitFor(bridge, /you \(pod-0 · gemini\) >/i);
  assert.match(await send(bridge, "/help", /you \(pod-0 · gemini\) >/i), /\/codex|switch/i);
  const available = await send(bridge, "/agents", /you \(pod-0 · gemini\) >/i);
  assert.match(available, /codex: installed/i);
  assert.match(available, /gemini: installed \(active\)/i);
  await send(bridge, "/codex", /you \(pod-0 · codex\) >/i);
  await send(bridge, "first Codex task", /you \(pod-0 · codex\) >/i);
  await send(bridge, "/gemini", /you \(pod-0 · gemini\) >/i);
  await send(bridge, "second Gemini task", /you \(pod-0 · gemini\) >/i);
  const callLog = await records(f.calls);
  assert.deepEqual(callLog.map(({ name }) => name), ["codex", "gemini"]);
  assert.equal(callLog[0].cwd, f.repos[0]);
  assert.ok(callLog[0].args.includes("exec"));
  assert.match(callLog[0].prompt || callLog[0].args.at(-1), /first Codex task/);
  assert.ok(callLog[1].args.includes("-p"));
  assert.ok(callLog[1].args.includes("second Gemini task"));
});

test("interactive agent switching does not silently fall back when a CLI is unavailable", { timeout: 15_000 }, async (t) => {
  const f = await fixture(t, ["codex"]);
  const bridge = startBridge(f, f.repos[0], ["--agent", "codex"]);
  t.after(() => stopChild(bridge));
  await waitFor(bridge, /you \(pod-0 · codex\) >/i);
  const before = f.postSync;
  assert.match(await send(bridge, "/gemini", /you \(pod-0 · codex\) >/i), /gemini is not installed/i);
  assert.match(bridge.output(), /codex ·.*>|you \(pod-0 · codex\) >/i);
  await send(bridge, "still Codex", /you \(pod-0 · codex\) >/i);
  assert.deepEqual((await records(f.calls)).map(({ name }) => name), ["codex"]);
  for (let i = 0; i < 60 && f.postSync === before; i++) await delay(50);
  assert.ok(f.postSync > before, "background Baton syncing remains active while switching is rejected");
});

test("authentication failure hides provider diagnostics and recovers through auth guidance or another local agent", { timeout: 20_000 }, async (t) => {
  const f = await fixture(t, ["codex", "gemini"]);
  const bridge = startBridge(f, f.repos[0]);
  t.after(() => stopChild(bridge));
  await waitFor(bridge, /you \(pod-0 · gemini\) >/i);

  const failed = await send(bridge, "invalid auth probe", /you \(pod-0 · gemini\) >/i);
  assert.match(failed, /gemini sign-in failed.*\/auth gemini.*\/codex/is);
  assert.doesNotMatch(bridge.output(), /API_KEY_INVALID|test-secret-fixture/);

  const auth = await send(bridge, "/auth gemini", /you \(pod-0 · gemini\) >/i);
  assert.match(auth, /sign-in requires an interactive terminal/i);
  await send(bridge, "/codex", /you \(pod-0 · codex\) >/i);
  const recovered = await send(bridge, "recovered with Codex", /you \(pod-0 · codex\) >/i);
  assert.match(recovered, /codex reply/i);
  assert.doesNotMatch(bridge.output(), /API_KEY_INVALID|test-secret-fixture/);

  const callLog = await records(f.calls);
  assert.deepEqual(callLog.map(({ name }) => name), ["gemini", "codex"]);
  assert.match(callLog[1].prompt || callLog[1].args.at(-1), /recovered with Codex/);
  assert.ok(f.remoteRequests.length > 0);
  assert.ok(f.remoteRequests.every((request) => request.startsWith("GET /api/context/") || request === "POST /api/mcp/sync"),
    `unexpected remote requests: ${f.remoteRequests.join(", ")}`);
});

test("two Codex bridges in different repositories keep their prompts and working directories separate", { timeout: 20_000 }, async (t) => {
  const f = await fixture(t, ["codex"]);
  const api = startBridge(f, f.repos[0], ["--agent", "codex"]);
  const web = startBridge(f, f.repos[1], ["--agent", "codex"]);
  t.after(async () => { await stopChild(api); await stopChild(web); });
  await Promise.all([
    waitFor(api, /you \(pod-0 · codex\) >/i),
    waitFor(web, /you \(pod-1 · codex\) >/i),
  ]);
  await Promise.all([
    send(api, "/codex", /you \(pod-0 · codex\) >/i),
    send(web, "web task", /you \(pod-1 · codex\) >/i),
  ]);
  await send(api, "api task", /you \(pod-0 · codex\) >/i);
  const callLog = await records(f.calls);
  assert.equal(callLog.length, 2);
  assert.deepEqual(callLog.map(({ cwd }) => cwd).sort(), [...f.repos].sort());
  assert.deepEqual(callLog.map(({ prompt }) => prompt).sort(), ["api task", "web task"]);
});

test("queued work stays pending across a failed sign-in and is delivered once by the new provider", { timeout: 20_000 }, async (t) => {
  const f = await fixture(t);
  const stateFile = join(f.repos[0], ".baton/state.json");
  const before = await readFile(stateFile, "utf8");
  f.mentions.push({ messageId: "thread-1", from: "Web team", body: "invalid auth probe", spaceId: "space-core" });
  const bridge = startBridge(f, f.repos[0]);
  const gemini = /you \(pod-0 · gemini\) >/i;
  const codex = /you \(pod-0 · codex\) >/i;
  await waitFor(bridge, gemini);
  assert.match(await send(bridge, "/pending", gemini), /Web team/);
  assert.deepEqual(await records(f.calls), []);
  assert.match(await send(bridge, "yes", gemini), /sign-in failed/);
  assert.equal(f.messages.length, 0);
  await send(bridge, "/codex", codex);
  assert.match(await send(bridge, "/pending", codex), /Web team/);
  await send(bridge, "yes", codex);
  assert.match(await send(bridge, "/pending", codex), /No pending Baton/);
  assert.deepEqual((await records(f.calls)).map(({ name }) => name), ["gemini", "codex"]);
  assert.equal(f.messages.length, 1);
  assert.equal(f.messages[0].authorName, "codex");
  assert.equal(f.messages[0].nodeId, "pod-0");
  assert.equal(f.messages[0].parentMessageId, "thread-1");
  assert.equal(f.messages[0].body, "codex reply");
  assert.equal(await readFile(stateFile, "utf8"), before);
});
