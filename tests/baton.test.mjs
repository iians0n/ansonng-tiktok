import assert from "node:assert/strict";
import { execFileSync, execSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const CLI_PATH = path.join(ROOT_DIR, "cli", "baton.mjs");
const TEST_PORT = 3199;
const BASE_URL = process.env.BATON_TEST_URL || `http://127.0.0.1:${TEST_PORT}`;

let serverProc = null;
let tempDir = null;

async function waitForServer(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/state`);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(
    `Test server at ${url} did not become ready within ${timeoutMs}ms`
  );
}

async function apiPost(route, body, rawString = false) {
  const res = await fetch(`${BASE_URL}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: rawString ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

async function apiGet(route) {
  const res = await fetch(`${BASE_URL}${route}`);
  return { status: res.status, json: await res.json() };
}

describe("Baton CLI Extractor & Regression Suite", () => {
  test("baton init --dry-run scans depth-5 nested @intent comments, deduplicates README on macOS, preserves pipes in commits, and caps skeleton depth <= 3", () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-cli-fixture-"));
    try {
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "fixture-svc", version: "1.0.0" }, null, 2)
      );
      fs.writeFileSync(
        path.join(repoDir, "README.md"),
        "# Fixture Service\nSingle README.\n"
      );
      fs.writeFileSync(path.join(repoDir, "tsconfig.tsbuildinfo"), "{}");

      const deepDir = path.join(repoDir, "src", "app", "api", "v1", "orders");
      fs.mkdirSync(deepDir, { recursive: true });
      fs.writeFileSync(
        path.join(deepDir, "handler.ts"),
        [
          "// @intent: Validate idempotency key before invoking downstream settlement.",
          "const fake = `// @intent: Ignore template string content`;",
          "export const ok = `don't`; // @ruled-out: Synchronous third-party carrier quote in hot path",
        ].join("\n")
      );

      execSync(
        "git init -b main && git config user.name 'Test Author' && git config user.email 'test@example.com'",
        { cwd: repoDir, stdio: "ignore" }
      );
      execSync('git add -A && git commit -m "feat: support A | B pipe syntax"', {
        cwd: repoDir,
        stdio: "ignore",
      });

      const out = execFileSync(
        process.execPath,
        [CLI_PATH, "init", repoDir, "--dry-run"],
        { encoding: "utf8" }
      );
      const jsonStart = out.indexOf("{");
      const snapshot = JSON.parse(out.slice(jsonStart));

      assert.equal(
        snapshot.docs.length,
        1,
        "README.md should be harvested exactly once"
      );
      assert.equal(snapshot.docs[0].filename, "README.md");

      assert.equal(snapshot.intentComments.length, 2);
      assert.equal(
        snapshot.intentComments[0].file,
        "src/app/api/v1/orders/handler.ts"
      );
      assert.equal(snapshot.intentComments[0].tag, "@intent");
      assert.equal(snapshot.intentComments[1].tag, "@ruled-out");

      assert.ok(
        snapshot.directoryTree.every(
          (p) => p.replace(/\/$/, "").split("/").length <= 3
        ),
        "Directory skeleton must not exceed depth 3"
      );
      assert.ok(
        !snapshot.directoryTree.includes("tsconfig.tsbuildinfo"),
        "tsbuildinfo should be excluded from skeleton"
      );

      assert.equal(snapshot.recentCommits.length, 1);
      assert.equal(
        snapshot.recentCommits[0].message,
        "feat: support A | B pipe syntax"
      );
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});

describe("Baton Full-Stack Autonomous MCP, Peer Relay & PM Rules Suite", () => {
  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-test-db-"));
    if (!process.env.BATON_TEST_URL) {
      const nextBin = path.join(ROOT_DIR, "node_modules", ".bin", "next");
      const hasBuild = fs.existsSync(path.join(ROOT_DIR, ".next", "BUILD_ID"));
      const args = hasBuild
        ? ["start", "-H", "127.0.0.1", "-p", String(TEST_PORT)]
        : ["dev", "-H", "127.0.0.1", "-p", String(TEST_PORT)];

      serverProc = spawn(nextBin, args, {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          BATON_DB_PATH: path.join(tempDir, "baton-test.db"),
          BATON_FAST_REPLAY: "1",
          OPENAI_API_KEY: "",
          GEMINI_API_KEY: "",
          ANTHROPIC_API_KEY: "",
        },
        stdio: "ignore",
      });
      await waitForServer(BASE_URL);
    }
  });

  after(() => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
    }
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test("Landing page (/), live workspace (/dashboard), and legacy /?node= redirect all work cleanly", async () => {
    const landingRes = await fetch(`${BASE_URL}/`);
    assert.equal(landingRes.status, 200);
    const landingHtml = await landingRes.text();
    assert.ok(landingHtml.includes("Launch Live Orchestrator Hub"));

    const dashRes = await fetch(`${BASE_URL}/dashboard`);
    assert.equal(dashRes.status, 200);

    const deepLinkRes = await fetch(`${BASE_URL}/?node=auth-service`, {
      redirect: "manual",
    });
    assert.ok([307, 308, 302, 303].includes(deepLinkRes.status));
    assert.ok(
      (deepLinkRes.headers.get("location") || "").includes(
        "/dashboard?node=auth-service"
      )
    );
  });

  test("GET /api/state seeds 5 parallel pods, peer messages, edges, events, and valid Mermaid diagram", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const { status, json } = await apiGet("/api/state");
    assert.equal(status, 200);
    assert.equal(json.nodes.length, 5);
    assert.ok(json.messages.length >= 2);
    assert.ok(json.spaces.length >= 4, "Must seed Spaces for collaborative chat");
    assert.ok(json.chatMessages.length >= 5, "Must seed Space chat messages with threads");
    assert.ok(json.edges.some((e) => e.kind === "peer_message"));
    assert.ok(json.mermaidDiagram.startsWith("flowchart TD"));
    assert.equal(json.llmStatus.configured, false);
  });

  test("OpenMeld-style Spaces, @Baton Brain live reply, Thread replies, and MCP baton_post_space_message work end-to-end", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // 1. Create a new Space
    const spaceRes = await apiPost("/api/spaces", { name: "EU Launch" });
    assert.equal(spaceRes.status, 200);
    const spaceId = spaceRes.json.space.id;

    // 2. Human posts message mentioning @Baton Brain -> Brain replies automatically
    const msgRes = await apiPost("/api/spaces/messages", {
      spaceId,
      authorType: "human",
      authorName: "Maya Lin",
      body: "@Baton Brain summarize active PM rules for this launch",
    });
    assert.equal(msgRes.status, 200);
    assert.equal(msgRes.json.autoResponses.length, 1);
    assert.ok(msgRes.json.autoResponses[0].body.includes("PM Global Rules"));

    // 3. Post a thread reply
    const replyRes = await apiPost(
      `/api/spaces/messages/${msgRes.json.message.id}/replies`,
      {
        authorType: "agent",
        authorName: "Claude Code",
        authorRole: "Maya Lin",
        body: "Verified all 24 auth tests against PM Rules v4.",
        mcpTool: "baton_post_space_message",
      }
    );
    assert.equal(replyRes.status, 200);
    assert.equal(replyRes.json.reply.authorName, "Claude Code");

    // Verify persisted in GET /api/state
    const state = (await apiGet("/api/state")).json;
    const savedMsg = state.chatMessages.find((m) => m.id === msgRes.json.message.id);
    assert.ok(savedMsg);
    assert.equal(savedMsg.replies.length, 1);

    // 4. Mention @Claude Code in Space -> POST /api/spaces/agent-respond produces a real codebase/contract-grounded answer
    const askAuth = await apiPost("/api/spaces/messages", {
      spaceId: "space-checkout",
      authorType: "human",
      authorName: "Priya Nair",
      body: "@Claude Code Which files own JWT issuance and what claims are exposed?",
    });
    assert.equal(askAuth.status, 200);

    const agentResp = await apiPost("/api/spaces/agent-respond", {
      nodeId: "auth-service",
      parentMessageId: askAuth.json.message.id,
      mode: "replay",
    });
    assert.equal(agentResp.status, 200);
    assert.ok(
      agentResp.json.text.includes("jwt-issuer.ts") &&
        agentResp.json.text.includes("tenant_region"),
      "Agent response must cite real pod files and exposed contracts from SQLite, never canned strings"
    );
  });

  test("Malformed JSON returns 400 across all POST routes and unconfigured Live API returns 400 without faking", async () => {
    const routes = [
      "/api/onboard",
      "/api/handoff",
      "/api/admin/rules",
      "/api/mcp/sync",
      "/api/mcp/publish",
      "/api/messages",
      "/api/reset",
    ];
    for (const r of routes) {
      const res = await apiPost(r, "{not-json", true);
      assert.equal(res.status, 400, `Expected 400 for malformed JSON on ${r}`);
    }

    const liveHandoff = await apiPost("/api/handoff", {
      nodeId: "auth-service",
      mode: "live",
    });
    assert.equal(liveHandoff.status, 400);
    assert.match(liveHandoff.json.error, /LIVE_API_NOT_CONFIGURED/);
  });

  test("Mermaid generator strips XSS payloads from onboarded owner & repoName", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const ob = await apiPost("/api/onboard", {
      repoName: "xss-<script>alert(1)</script>-svc",
      owner: '<img src=x onerror="alert(1)">',
      branch: "main",
      directoryTree: ["index.ts"],
      manifests: {},
      docs: [],
      intentComments: [],
      recentCommits: [],
      capturedAt: new Date().toISOString(),
      mode: "replay",
    });
    assert.equal(ob.status, 200);

    const { json } = await apiGet("/api/state");
    assert.ok(!json.mermaidDiagram.includes("<img"));
    assert.ok(!json.mermaidDiagram.includes("<script"));
    assert.ok(!json.mermaidDiagram.includes('onerror="'));
  });

  test("Stable node ordering prevents node teleporting after mutations", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const beforeIds = (await apiGet("/api/state")).json.nodes.map((n) => n.id);

    const ro = await apiPost("/api/node/ruled-out", {
      nodeId: beforeIds[0],
      approach: "Test dead end",
      reasonRejected: "Testing stable radial ordering",
    });
    assert.equal(ro.status, 200);

    const afterIds = (await apiGet("/api/state")).json.nodes.map((n) => n.id);
    assert.deepEqual(afterIds, beforeIds);
  });

  test("PM / Admin Rules API adds, edits, and deletes rules, bumps contextVersion, marks all pods rule_update, and broadcasts message", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // 1. Add PM rule -> v4 -> v5
    const addRes = await apiPost("/api/admin/rules", {
      action: "add",
      rule: "All EU user PII must persist exclusively in eu-central-1.",
      severity: "hard",
      adminName: "Alex (PM)",
    });
    assert.equal(addRes.status, 200);
    assert.equal(addRes.json.globalContext.contextVersion, 5);
    assert.equal(addRes.json.nodes.length, 5);
    assert.ok(addRes.json.nodes.every((n) => n.status === "rule_update"));
    assert.ok(addRes.json.nodes.every((n) => n.ackedContextVersion === 4));
    assert.equal(addRes.json.broadcastMessage.kind, "rule_broadcast");

    const addedRuleId = addRes.json.globalContext.constraints[0].id;

    // 2. Update that rule -> v5 -> v6
    const editRes = await apiPost("/api/admin/rules", {
      action: "update",
      ruleId: addedRuleId,
      rule: "All EU user PII must persist in eu-central-1 with X-Tenant-Region headers.",
      severity: "hard",
      adminName: "Alex (PM)",
    });
    assert.equal(editRes.status, 200);
    assert.equal(editRes.json.globalContext.contextVersion, 6);
    assert.ok(
      editRes.json.globalContext.constraints[0].rule.includes("X-Tenant-Region")
    );

    // 3. Delete that rule -> v6 -> v7
    const delRes = await apiPost("/api/admin/rules", {
      action: "delete",
      ruleId: addedRuleId,
      adminName: "Alex (PM)",
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.globalContext.contextVersion, 7);
    assert.ok(
      !delRes.json.globalContext.constraints.some((c) => c.id === addedRuleId)
    );
  });

  test("Zero-friction baton init wires .mcp.json, .cursor/mcp.json, .baton/SKILL.md, CLAUDE.md, AGENTS.md & .cursor/rules/baton.mdc preserving user content", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-init-repo-"));
    try {
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "billing-pod", version: "1.0.0" })
      );
      fs.writeFileSync(
        path.join(repoDir, "CLAUDE.md"),
        "# Existing Team Guide\nAlways run unit tests before PR.\n"
      );
      // Pre-existing MCP server entry in .mcp.json MUST be preserved!
      fs.writeFileSync(
        path.join(repoDir, ".mcp.json"),
        JSON.stringify(
          { mcpServers: { github: { command: "npx", args: ["-y", "github-mcp"] } } },
          null,
          2
        )
      );
      fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, "src", "invoice.ts"),
        [
          "// @contract: POST /v1/invoices accepts { orderId, currency, totalCents }",
          "// @ruled-out: Synchronous PDF generation inside HTTP checkout request — 900ms latency",
          "export const ok = true;",
        ].join("\n")
      );
      execSync(
        'git init -b main -q && git config user.name "Jordan Lee" && git config user.email "jordan@example.com" && git add -A && git commit -q -m "feat: add invoice service"',
        { cwd: repoDir }
      );

      execFileSync(
        process.execPath,
        [CLI_PATH, "init", repoDir, "--url", BASE_URL, "--mode", "replay"],
        { encoding: "utf8" }
      );

      // Verify MCP configs merged cleanly without clobbering existing servers
      const mcpJson = JSON.parse(
        fs.readFileSync(path.join(repoDir, ".mcp.json"), "utf8")
      );
      assert.ok(mcpJson.mcpServers.github, "Must preserve pre-existing MCP servers");
      assert.ok(mcpJson.mcpServers.baton, "Must register baton MCP server");
      assert.ok(fs.existsSync(path.join(repoDir, ".cursor", "mcp.json")));

      // Verify Autonomous Skill installed & user CLAUDE.md preserved
      const claudeMd = fs.readFileSync(path.join(repoDir, "CLAUDE.md"), "utf8");
      assert.ok(claudeMd.includes("Always run unit tests before PR."));
      assert.ok(claudeMd.includes("baton_sync_context"));
      assert.ok(claudeMd.includes("baton_ask_peer"));
      assert.ok(fs.existsSync(path.join(repoDir, "AGENTS.md")));
      assert.ok(fs.existsSync(path.join(repoDir, ".cursor", "rules", "baton.mdc")));
      assert.ok(fs.existsSync(path.join(repoDir, ".baton", "SKILL.md")));

      // Verify pod registered in Brain with extracted @contract AND announced live in Space chat
      const slug = path.basename(repoDir).toLowerCase();
      const { json } = await apiGet("/api/state");
      const pod = json.nodes.find((n) => n.id === slug);
      assert.ok(pod, "Onboarded pod must appear in Brain state");
      assert.equal(pod.status, "active");
      assert.ok(
        pod.exposedContracts.some((c) => c.includes("POST /v1/invoices"))
      );
      assert.ok(
        json.chatMessages.some(
          (m) => m.nodeId === slug && m.mcpTool === "baton_init"
        ),
        "baton init must announce newly connected local repo live into Space chat"
      );
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("Autonomous 7-Tool MCP Server: sync auto-ACKs PM rules v5, publish updates Brain live, Pod B asks Pod A & Pod A replies live, and Handoff includes Q&A + dead ends", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // PM adds a v5 rule before agents sync
    const ruleRes = await apiPost("/api/admin/rules", {
      action: "add",
      rule: "All EU user PII must persist exclusively in eu-central-1.",
      severity: "hard",
      adminName: "Alex (PM)",
    });
    assert.equal(ruleRes.json.globalContext.contextVersion, 5);

    const mcpProc = spawn(
      process.execPath,
      [CLI_PATH, "mcp", "--url", BASE_URL],
      { stdio: ["pipe", "pipe", "pipe"] }
    );

    const responses = [];
    let outBuf = "";
    mcpProc.stdout.setEncoding("utf8");
    mcpProc.stdout.on("data", (chunk) => {
      outBuf += chunk;
      let idx;
      while ((idx = outBuf.indexOf("\n")) !== -1) {
        const line = outBuf.slice(0, idx).trim();
        outBuf = outBuf.slice(idx + 1);
        if (line) responses.push(JSON.parse(line));
      }
    });

    const sendRpc = (obj) => mcpProc.stdin.write(`${JSON.stringify(obj)}\n`);
    const waitForId = async (id, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = responses.find((r) => r.id === id);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 40));
      }
      throw new Error(`Timed out waiting for MCP response id=${id}`);
    };

    try {
      // 1. Initialize & list all 7 autonomous MCP tools
      sendRpc({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      });
      const initRes = await waitForId(1);
      assert.equal(initRes.result.serverInfo.name, "baton-orchestrator");
      assert.equal(initRes.result.serverInfo.version, "3.0.0");

      sendRpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      const listRes = await waitForId(2);
      const toolNames = listRes.result.tools.map((t) => t.name);
      for (const expected of [
        "baton_sync_context",
        "baton_publish_update",
        "baton_post_space_message",
        "baton_ask_peer",
        "baton_reply_peer",
        "baton_list_pods",
        "baton_log_dead_end",
        "baton_get_handoff",
      ]) {
        assert.ok(toolNames.includes(expected), `Missing MCP tool ${expected}`);
      }

      // 2. baton_list_pods shows all 5 pods & PM Rule v5
      sendRpc({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "baton_list_pods", arguments: {} },
      });
      const podsRes = await waitForId(3);
      const podsJson = JSON.parse(podsRes.result.content[0].text);
      assert.equal(podsJson.pmRulesVersion, 5);
      assert.equal(podsJson.parallelPods.length, 5);

      // 3. Checkout agent calls baton_sync_context -> auto-ACKs PM Rules v5!
      sendRpc({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "baton_sync_context",
          arguments: {
            nodeId: "checkout-engine",
            currentTask: "Implementing EU regional tax split in checkout",
          },
        },
      });
      const syncRes = await waitForId(4);
      assert.ok(syncRes.result.content[0].text.includes('"ackedNewRules": true'));
      assert.ok(syncRes.result.content[0].text.includes('"pmRuleVersion": 5'));

      // 4. Checkout agent calls baton_ask_peer -> asks Payment Ledger live!
      sendRpc({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "baton_ask_peer",
          arguments: {
            fromNodeId: "checkout-engine",
            toNodeId: "payment-ledger",
            subject: "Does /v1/ledger/capture accept X-Tenant-Region header?",
            body: "Need confirmation before wiring EU checkout capture calls.",
          },
        },
      });
      const askRes = await waitForId(5);
      const askJson = JSON.parse(askRes.result.content[0].text);
      assert.equal(askJson.status, "SENT_TO_PEER_RELAY");
      const msgId = askJson.messageId;

      // 5. Payment Ledger agent calls baton_sync_context -> sees Checkout's open question in inbox!
      sendRpc({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "baton_sync_context",
          arguments: { nodeId: "payment-ledger" },
        },
      });
      const ledgerSyncRes = await waitForId(6);
      assert.ok(ledgerSyncRes.result.content[0].text.includes(msgId));

      // 6. Payment Ledger agent answers autonomously via baton_reply_peer!
      sendRpc({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "baton_reply_peer",
          arguments: {
            messageId: msgId,
            reply:
              "Yes — pass X-Tenant-Region ('eu-central-1' | 'us-east-1') alongside Idempotency-Key.",
            repliedBy: "Codex CLI (MCP) • Payment Ledger",
            exposedContract:
              "POST /v1/ledger/capture accepts X-Tenant-Region header",
          },
        },
      });
      const replyRes = await waitForId(7);
      const replyJson = JSON.parse(replyRes.result.content[0].text);
      assert.equal(replyJson.status, "ANSWERED");

      // 7. Checkout agent calls baton_sync_context -> receives Ledger's live answer!
      sendRpc({
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: {
          name: "baton_sync_context",
          arguments: { nodeId: "checkout-engine" },
        },
      });
      const checkoutSync2 = await waitForId(8);
      assert.ok(
        checkoutSync2.result.content[0].text.includes(
          "pass X-Tenant-Region ('eu-central-1' | 'us-east-1')"
        )
      );

      // 8. Checkout agent calls baton_publish_update -> publishes ADR & contract live
      sendRpc({
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "baton_publish_update",
          arguments: {
            nodeId: "checkout-engine",
            currentTask: "Finished EU regional header forwarding to Ledger",
            exposedContract:
              "POST /v1/checkout forwards X-Tenant-Region to Ledger",
            newAdr: {
              title: "Regional Capture Header Forwarding",
              decision:
                "Forward verified X-Tenant-Region from JWT to Payment Ledger capture.",
              rationale: "Confirmed with Payment Ledger pod via Baton Peer Relay.",
            },
          },
        },
      });
      const pubRes = await waitForId(9);
      assert.ok(pubRes.result.content[0].text.includes("PUBLISHED_TO_BRAIN"));

      // 9. Log dead end & compile handoff -> handoff includes peer Q&A, PM rule v5, and dead end!
      sendRpc({
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "baton_log_dead_end",
          arguments: {
            nodeId: "checkout-engine",
            approach: "Caching Stripe payment intents in browser sessionStorage",
            reasonRejected: "Failed PCI compliance review",
            author: "Cursor Composer (MCP)",
          },
        },
      });
      await waitForId(10);

      sendRpc({
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "baton_get_handoff",
          arguments: { nodeId: "checkout-engine", mode: "replay" },
        },
      });
      const handoffRes = await waitForId(11);
      const handoffText = handoffRes.result.content[0].text;
      assert.ok(handoffText.includes("PM Rules: `v5`"));
      assert.ok(handoffText.includes("X-Tenant-Region"));
      assert.ok(handoffText.includes("browser sessionStorage"));

      // 10. Real bidirectional Web Space <-> Stdio MCP loop:
      // Human mentions @Claude Code in Space -> MCP baton_sync_context receives unreadSpaceMentions -> MCP baton_post_space_message replies directly into that exact thread!
      const mentionMsg = await apiPost("/api/spaces/messages", {
        spaceId: "space-checkout",
        authorType: "human",
        authorName: "Priya Nair",
        body: "@Claude Code Please verify JWKS overlap window from local repo.",
      });
      assert.equal(mentionMsg.status, 200);
      const mentionId = mentionMsg.json.message.id;

      sendRpc({
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "baton_sync_context",
          arguments: { nodeId: "auth-service" },
        },
      });
      const authSync = await waitForId(12);
      assert.ok(
        authSync.result.content[0].text.includes(mentionId),
        "MCP baton_sync_context must deliver unread Space @mention messageId to local agent"
      );

      sendRpc({
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "baton_post_space_message",
          arguments: {
            parentMessageId: mentionId,
            authorName: "Claude Code",
            humanOwner: "Maya Lin",
            nodeId: "auth-service",
            body: "Verified via local MCP: 24-hour RS256 JWKS key overlap active in jwt-issuer.ts.",
          },
        },
      });
      const postRes = await waitForId(13);
      assert.ok(postRes.result.content[0].text.includes("POSTED_THREAD_REPLY"));

      const finalState = (await apiGet("/api/state")).json;
      const threadMsg = finalState.chatMessages.find((m) => m.id === mentionId);
      assert.equal(threadMsg.replies.length, 1);
      assert.ok(threadMsg.replies[0].body.includes("24-hour RS256 JWKS"));
    } finally {
      mcpProc.kill("SIGTERM");
    }
  });

  test("Real local disk repos: 1-click connect, safe file reading + path-traversal blocking, live disk edit code scanning, and baton connect --once daemon", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // 1. 1-click create & connect 2 real Git repos on disk
    const connectRes = await apiPost("/api/repos/connect", { createDemo: true });
    assert.equal(connectRes.status, 200);
    assert.equal(connectRes.json.connected.length, 2);

    const sessionVault = connectRes.json.connected.find(
      (c) => c.node.id === "session-vault"
    );
    assert.ok(sessionVault, "session-vault must be connected");
    assert.ok(sessionVault.repoPath.endsWith("/session-vault"));
    assert.ok(fs.existsSync(path.join(sessionVault.repoPath, ".mcp.json")));
    assert.ok(fs.existsSync(path.join(sessionVault.repoPath, "CLAUDE.md")));
    assert.ok(
      fs.existsSync(path.join(sessionVault.repoPath, ".baton", "SKILL.md"))
    );

    // 2. Live file listing & reading + strict path-traversal rejection
    const listRes = await apiGet("/api/repos/files?nodeId=session-vault");
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.connectedOnDisk, true);
    assert.ok(listRes.json.files.includes("src/sessions/store.ts"));

    const fileRes = await apiGet(
      "/api/repos/files?nodeId=session-vault&path=src/sessions/store.ts"
    );
    assert.equal(fileRes.status, 200);
    assert.ok(fileRes.json.file.content.includes("getSessionRegion"));

    const traversalRes = await apiGet(
      "/api/repos/files?nodeId=session-vault&path=../../etc/passwd"
    );
    assert.equal(
      traversalRes.status,
      404,
      "Path traversal outside repoPath MUST be rejected"
    );

    // 3. Edit real file on disk -> prove agent-respond scans LIVE edited disk code (never stale cache)
    const storeFile = path.join(
      sessionVault.repoPath,
      "src",
      "sessions",
      "store.ts"
    );
    const originalStore = fs.readFileSync(storeFile, "utf8");
    try {
      fs.writeFileSync(
        storeFile,
        `${originalStore}\nexport const MAX_SESSION_TTL = 7200;\n`,
        "utf8"
      );

      const askMsg = await apiPost("/api/spaces/messages", {
        spaceId: "space-checkout",
        authorType: "human",
        authorName: "Priya Nair",
        body: "@Session Vault What value is MAX_SESSION_TTL in store.ts right now?",
      });
      assert.equal(askMsg.status, 200);
      assert.deepEqual(askMsg.json.mentionedNodeIds, ["session-vault"]);

      // 4. PM bumps a rule -> run `baton connect <repoDir> --url <BASE_URL> --once`
      //    Proves daemon auto-updates CLAUDE.md on disk to v5 AND answers the live Space @mention from edited disk code!
      const ruleBump = await apiPost("/api/admin/rules", {
        action: "add",
        rule: "Session TTL must never exceed 7200s across EU pods.",
        severity: "hard",
        adminName: "Alex (PM)",
      });
      assert.equal(ruleBump.status, 200);
      assert.equal(ruleBump.json.globalContext.contextVersion, 5);

      const bridgeOut = execFileSync(
        process.execPath,
        [
          CLI_PATH,
          "connect",
          sessionVault.repoPath,
          "--url",
          BASE_URL,
          "--once",
        ],
        { encoding: "utf8" }
      );
      assert.ok(bridgeOut.includes("Synced PM Rules v5 onto disk"));
      assert.ok(bridgeOut.includes("Replied in thread"));

      const updatedClaudeMd = fs.readFileSync(
        path.join(sessionVault.repoPath, "CLAUDE.md"),
        "utf8"
      );
      assert.ok(
        updatedClaudeMd.includes("Session TTL must never exceed 7200s"),
        "baton connect must automatically rewrite local CLAUDE.md with new PM rules"
      );

      const stateAfter = (await apiGet("/api/state")).json;
      const answeredThread = stateAfter.chatMessages.find(
        (m) => m.id === askMsg.json.message.id
      );
      assert.ok(answeredThread);
      assert.equal(answeredThread.replies.length, 1);
      assert.ok(
        answeredThread.replies[0].body.includes("src/sessions/store.ts") &&
          answeredThread.replies[0].body.includes("MAX_SESSION_TTL = 7200"),
        `Expected live disk match citing edited MAX_SESSION_TTL = 7200, got: ${answeredThread.replies[0].body}`
      );
    } finally {
      fs.writeFileSync(storeFile, originalStore, "utf8");
    }
  });
});
