import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const CLI_SCRIPT = path.join(ROOT_DIR, "cli", "baton.mjs");
const MCP_SCRIPT = path.join(ROOT_DIR, "cli", "baton-mcp.mjs");
const TEST_PORT = 3202;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

let serverProc = null;
let tempDir = null;

async function waitForServer(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Collaboration test server at ${url} did not start in time`);
}

function runMcpSession(requests, extraArgs = []) {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      process.execPath,
      [MCP_SCRIPT, "--url", BASE_URL, ...extraArgs],
      { stdio: ["pipe", "pipe", "pipe"] }
    );
    const responses = [];
    let buf = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error(`MCP session timed out (${responses.length} replies)`));
    }, 15000);

    proc.stdout.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          responses.push(JSON.parse(line));
        } catch {
          // ignore
        }
      }
      if (responses.length >= requests.length) {
        clearTimeout(timer);
        proc.stdin.end();
        proc.kill("SIGTERM");
        resolve(responses);
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    for (const req of requests) {
      proc.stdin.write(`${JSON.stringify(req)}\n`);
    }
  });
}

describe("Baton Autonomous Tool-Calling & 2-Hop Agent Collaboration Suite", () => {
  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-collab-test-"));
    const dbPath = path.join(tempDir, "baton-collab.db");
    const nextBin = path.join(ROOT_DIR, "node_modules", ".bin", "next");

    serverProc = spawn(nextBin, ["start", "-H", "127.0.0.1", "-p", String(TEST_PORT)], {
      cwd: ROOT_DIR,
      env: { ...process.env, BATON_DB_PATH: dbPath },
      stdio: ["ignore", "pipe", "pipe"],
    });

    await waitForServer(BASE_URL);

    // Connect 2 real demo repos (session-vault with Claude Code + realtime-notifier with Codex)
    const conn = await fetch(`${BASE_URL}/api/repos/connect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ createDemo: true }),
    });
    assert.equal(conn.status, 200);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 300));
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test("Plain-English delegation triggers Agent A MCP tools (baton_delegate_task) AND auto-wakes Peer Agent B (baton_complete_task) with persisted traces", async () => {
    // 1. Human posts plain-English delegation message in #General
    const postRes = await fetch(`${BASE_URL}/api/spaces/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId: "space-core",
        authorType: "human",
        authorName: "Anson Ng",
        body: "@Claude Code work with @Codex to align the tenant_region contract and delegate the notification consumer update to @Codex",
      }),
    });
    assert.equal(postRes.status, 200);
    const { message } = await postRes.json();

    // 2. Run Agent A (session-vault / Claude Code)
    const agentRes = await fetch(`${BASE_URL}/api/spaces/agent-respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId: "session-vault",
        parentMessageId: message.id,
        mode: "replay",
      }),
    });
    assert.equal(agentRes.status, 200);
    const data = await agentRes.json();

    // Verify Agent A called real MCP tools including baton_delegate_task
    const toolNamesA = (data.toolCalls || []).map((t) => t.tool);
    assert.ok(toolNamesA.includes("baton_sync_context"));
    assert.ok(toolNamesA.includes("baton_list_pods"));
    assert.ok(toolNamesA.includes("baton_delegate_task"));
    assert.equal(data.delegatedTasks.length, 1);
    assert.equal(data.delegatedTasks[0].toNodeId, "realtime-notifier");

    // Verify Hop-2 automatically woke Agent B (Codex on realtime-notifier) and completed the task
    assert.equal(data.peerFollowUps.length, 1);
    assert.equal(data.peerFollowUps[0].nodeId, "realtime-notifier");
    const toolNamesB = (data.peerFollowUps[0].toolCalls || []).map((t) => t.tool);
    assert.ok(toolNamesB.includes("baton_sync_context"));
    assert.ok(toolNamesB.includes("baton_complete_task"));

    // Verify full persistence in GET /api/state (tasks completed + thread has BOTH agent replies with toolCalls)
    const stateRes = await fetch(`${BASE_URL}/api/state`);
    const state = await stateRes.json();
    const persistedTask = state.tasks.find(
      (t) => t.id === data.delegatedTasks[0].id
    );
    assert.ok(persistedTask, "Delegated task must be persisted in state.tasks");
    assert.equal(persistedTask.status, "completed");
    assert.ok(persistedTask.resultSummary && persistedTask.resultSummary.length > 10);

    const hydratedParent = state.chatMessages.find((m) => m.id === message.id);
    assert.equal(hydratedParent.replies.length, 2);
    assert.ok(hydratedParent.replies[0].toolCalls.length >= 3);
    assert.ok(hydratedParent.replies[1].toolCalls.length >= 2);
  });

  test("Plain-English dead-end & handoff instruction runs baton_log_dead_end and baton_get_handoff autonomously", async () => {
    const res = await fetch(`${BASE_URL}/api/spaces/agent-respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId: "session-vault",
        spaceId: "space-core",
        prompt: "@Claude Code log cookie-only JWT fallback as a dead end and compile handoff",
        mode: "replay",
      }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    const tools = (data.toolCalls || []).map((t) => t.tool);
    assert.ok(tools.includes("baton_log_dead_end"));
    assert.ok(tools.includes("baton_get_handoff"));

    const state = await (await fetch(`${BASE_URL}/api/state`)).json();
    const vault = state.nodes.find((n) => n.id === "session-vault");
    assert.ok(
      vault.ruledOut.some((r) =>
        r.approach.toLowerCase().includes("cookie-only jwt fallback")
      )
    );
  });

  test("Stdio MCP Server exposes all 10 tools and executes baton_delegate_task -> baton_sync_context -> baton_complete_task end-to-end", async () => {
    const [initRes, listRes, delegateRes] = await runMcpSession([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "baton_delegate_task",
          arguments: {
            fromNodeId: "session-vault",
            toNodeId: "realtime-notifier",
            title: "Add EU region header validation",
            instructions: "Verify x-tenant-region matches session-vault before dispatching push.",
            priority: "high",
          },
        },
      },
    ]);

    assert.equal(initRes.result.serverInfo.name, "baton-orchestrator");
    const toolNames = listRes.result.tools.map((t) => t.name);
    assert.equal(toolNames.length, 10);
    assert.ok(toolNames.includes("baton_delegate_task"));
    assert.ok(toolNames.includes("baton_complete_task"));

    const delegatedPayload = JSON.parse(delegateRes.result.content[0].text);
    assert.equal(delegatedPayload.status, "TASK_DELEGATED");
    const taskId = delegatedPayload.taskId;
    assert.ok(taskId);

    // Now Peer Pod B calls baton_sync_context -> sees pendingDelegatedTasks -> calls baton_complete_task
    const [syncRes, completeRes] = await runMcpSession([
      {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "baton_sync_context",
          arguments: { nodeId: "realtime-notifier" },
        },
      },
      {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "baton_complete_task",
          arguments: {
            taskId,
            status: "completed",
            resultSummary: "Validated x-tenant-region in dispatch/notify.ts and added unit guard.",
            exposedContract: "WS notify.v2 requires header x-tenant-region",
          },
        },
      },
    ]);

    const syncText = syncRes.result.content[0].text;
    assert.ok(syncText.includes(taskId), "Peer sync must surface pendingDelegatedTasks");
    const completePayload = JSON.parse(completeRes.result.content[0].text);
    assert.equal(completePayload.status, "TASK_UPDATED");
    assert.equal(completePayload.taskStatus, "completed");
  });

  test("baton init installs idempotent native hooks (.codex, .claude, .gemini) & baton hook injects live tasks/questions", async () => {
    const repoDir = path.join(tempDir, "hook-worker-pod");
    fs.mkdirSync(path.join(repoDir, ".codex"), { recursive: true });
    fs.writeFileSync(
      path.join(repoDir, "package.json"),
      JSON.stringify({ name: "hook-worker-pod", version: "1.0.0" }),
      "utf8"
    );
    // Seed a pre-existing user hook to prove non-destructive merge + idempotency
    fs.writeFileSync(
      path.join(repoDir, ".codex", "hooks.json"),
      JSON.stringify(
        {
          hooks: {
            UserPromptSubmit: [
              { hooks: [{ type: "command", command: "echo user-hook" }] },
            ],
          },
        },
        null,
        2
      ),
      "utf8"
    );

    const runInitOnce = () =>
      spawnSync(
        process.execPath,
        [
          CLI_SCRIPT,
          "init",
          repoDir,
          "--url",
          BASE_URL,
          "--agent",
          "Gemini CLI",
          "--owner",
          "Anson Ng",
        ],
        { encoding: "utf8", timeout: 20000 }
      );

    const init1 = runInitOnce();
    assert.equal(init1.status, 0, `baton init failed: ${init1.stderr}`);
    const init2 = runInitOnce();
    assert.equal(init2.status, 0, `second baton init failed: ${init2.stderr}`);

    // Verify .codex/hooks.json preserved user hook and did not duplicate Baton hook
    const codexHooks = JSON.parse(
      fs.readFileSync(path.join(repoDir, ".codex", "hooks.json"), "utf8")
    );
    assert.equal(codexHooks.hooks.SessionStart.length, 1);
    assert.equal(codexHooks.hooks.UserPromptSubmit.length, 2);
    assert.equal(
      codexHooks.hooks.UserPromptSubmit[0].hooks[0].command,
      "echo user-hook"
    );
    assert.ok(
      codexHooks.hooks.UserPromptSubmit[1].hooks[0].command.includes("hook --event UserPromptSubmit")
    );

    // Verify .claude/settings.json and .gemini/settings.json + GEMINI.md
    const claudeSettings = JSON.parse(
      fs.readFileSync(path.join(repoDir, ".claude", "settings.json"), "utf8")
    );
    assert.equal(claudeSettings.hooks.SessionStart.length, 1);
    assert.equal(claudeSettings.hooks.UserPromptSubmit.length, 1);

    const geminiSettings = JSON.parse(
      fs.readFileSync(path.join(repoDir, ".gemini", "settings.json"), "utf8")
    );
    assert.equal(geminiSettings.tools.enableHooks, true);
    assert.equal(geminiSettings.mcpServers.baton.trust, true);
    assert.equal(geminiSettings.hooks.BeforeAgent[0].hooks[0].timeout, 5000);
    assert.ok(fs.existsSync(path.join(repoDir, "GEMINI.md")));

    // Create a real delegated task + open peer question targeting hook-worker-pod
    const taskRes = await fetch(`${BASE_URL}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId: "session-vault",
        toNodeId: "hook-worker-pod",
        title: "Verify live hook task injection",
        instructions: "Confirm hookSpecificOutput carries pending delegated task IDs.",
        priority: "high",
      }),
    });
    assert.equal(taskRes.status, 201);
    const { task } = await taskRes.json();

    const askRes = await fetch(`${BASE_URL}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId: "session-vault",
        toNodeId: "hook-worker-pod",
        subject: "Hook sync check",
        body: "Can you see this open peer question automatically on BeforeAgent?",
      }),
    });
    assert.equal(askRes.status, 200);
    const { message } = await askRes.json();

    // Invoke `baton hook` the exact way Gemini CLI invokes BeforeAgent (stdin JSON + cwd)
    const hookRun = spawnSync(
      process.execPath,
      [CLI_SCRIPT, "hook", "--event", "BeforeAgent"],
      {
        cwd: repoDir,
        input: JSON.stringify({ cwd: repoDir, hook_event_name: "BeforeAgent" }),
        encoding: "utf8",
        timeout: 10000,
      }
    );
    assert.equal(hookRun.status, 0, `baton hook failed: ${hookRun.stderr}`);
    const hookJson = JSON.parse(hookRun.stdout);
    assert.equal(hookJson.hookSpecificOutput.hookEventName, "BeforeAgent");
    const ctx = hookJson.hookSpecificOutput.additionalContext;
    assert.ok(ctx.includes(task.id), "Hook context must include pending taskId");
    assert.ok(ctx.includes("baton_complete_task"), "Hook context must include baton_complete_task hint");
    assert.ok(ctx.includes(message.id), "Hook context must include open peer question messageId");
    assert.ok(ctx.includes("baton_reply_peer"), "Hook context must include baton_reply_peer hint");

    // Uninitialized directory must fail open cleanly with `{}` and exit code 0
    const uninitDir = path.join(tempDir, "not-a-baton-repo");
    fs.mkdirSync(uninitDir, { recursive: true });
    const uninitHook = spawnSync(
      process.execPath,
      [CLI_SCRIPT, "hook", "--event", "UserPromptSubmit"],
      { cwd: uninitDir, input: "{}", encoding: "utf8", timeout: 5000 }
    );
    assert.equal(uninitHook.status, 0);
    assert.deepEqual(JSON.parse(uninitHook.stdout), {});
  });
});
