/**
 * ============================================================================
 * FILE: tests/edge-cases.test.mjs
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Deep edge-case, security, failure-mode, and regression test suite for Baton.
 *   Runs on an isolated port (3198) and isolated temporary SQLite database so it
 *   can execute concurrently alongside `tests/baton.test.mjs` (port 3199).
 *
 * SUITES COVERED:
 *   1. CLI Extractor, Idempotency & Subcommand Edge Cases
 *   2. Filesystem Security (Symlink Escape, Path Traversal, Truncation) & Live Disk Ranking
 *   3. API Validation, Boundary Conditions, Empty Workspace & Multi-Pod Disambiguation
 *   4. Stdio MCP Protocol Resilience (Dual Framing, UTF-8, Errors) & Parallel Daemon Recovery
 *
 * HOW TO RUN:
 *   npm run test:edge      (runs only this suite)
 *   npm test               (runs BOTH tests/baton.test.mjs AND tests/edge-cases.test.mjs)
 * ============================================================================
 */

import assert from "node:assert/strict";
import { execFileSync, execSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const CLI_PATH = path.join(ROOT_DIR, "cli", "baton.mjs");
const TEST_PORT = 3198;
const BASE_URL = process.env.BATON_EDGE_TEST_URL || `http://127.0.0.1:${TEST_PORT}`;

let serverProc = null;
let tempDir = null;

async function waitForServer(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/state`);
      if (res.ok) return;
    } catch {
      // retry until server is ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(
    `Edge-case test server at ${url} did not become ready within ${timeoutMs}ms`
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
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

/* ============================================================================
 * SUITE 1: CLI EXTRACTOR, COMMENT PARSING & SUBCOMMAND EDGE CASES (OFFLINE)
 * ============================================================================ */
describe("Suite 1 — CLI Extractor & Comment Parsing Edge Cases", () => {
  test("1.1 Empty non-git directory initializes cleanly without crashing", () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-empty-repo-"));
    try {
      const out = execFileSync(
        process.execPath,
        [CLI_PATH, "init", emptyDir, "--dry-run"],
        { encoding: "utf8" }
      );
      const snapshot = JSON.parse(out.slice(out.indexOf("{")));

      assert.equal(snapshot.repoName, path.basename(emptyDir));
      assert.equal(fs.realpathSync(snapshot.repoPath), fs.realpathSync(emptyDir));
      assert.equal(snapshot.branch, "main");
      assert.deepEqual(snapshot.directoryTree, []);
      assert.deepEqual(snapshot.manifests, {});
      assert.deepEqual(snapshot.docs, []);
      assert.deepEqual(snapshot.intentComments, []);
      assert.deepEqual(snapshot.recentCommits, []);
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  test("1.2 Extracts annotations across TS, Python, SQL & YAML comments while ignoring binaries, node_modules, >160KB files & string literals", () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-polyglot-"));
    try {
      // Ignored directory + binary file + oversized file (>160KB)
      fs.mkdirSync(path.join(repoDir, "node_modules", "pkg"), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, "node_modules", "pkg", "index.js"),
        "// @intent: Must NEVER be scanned inside node_modules\n"
      );
      fs.writeFileSync(path.join(repoDir, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, "src", "huge.ts"),
        `// @intent: Must be skipped because file exceeds 160KB\n${"x".repeat(170 * 1024)}`
      );

      // Valid multi-language annotations + string-literal false positives
      fs.writeFileSync(
        path.join(repoDir, "src", "worker.py"),
        [
          "# @intent: Process webhook events idempotently via event_id lock.",
          's1 = "# @contract: fake single-quoted string literal"',
          "s2 = '# @ruled-out: fake single-quoted string'",
        ].join("\n")
      );
      fs.writeFileSync(
        path.join(repoDir, "src", "schema.sql"),
        [
          "-- @constraint: All PII rows must include tenant_region NOT NULL.",
          "SELECT 1;",
        ].join("\n")
      );
      fs.writeFileSync(
        path.join(repoDir, "src", "service.ts"),
        [
          "/* @contract: POST /v2/quote returns { totalCents, currency } */",
          'const ignored = "// @intent: inside double quotes";',
          "export const ok = true; // @ruled-out: Polling SQL every 50ms caused lock contention",
        ].join("\n")
      );

      const out = execFileSync(
        process.execPath,
        [CLI_PATH, "init", repoDir, "--dry-run"],
        { encoding: "utf8" }
      );
      const snapshot = JSON.parse(out.slice(out.indexOf("{")));

      assert.ok(!snapshot.directoryTree.some((p) => p.includes("node_modules")));
      assert.ok(!snapshot.directoryTree.includes("logo.png"));

      const texts = snapshot.intentComments.map((c) => `${c.tag}:${c.text}`);
      assert.equal(snapshot.intentComments.length, 4);
      assert.ok(texts.some((t) => t.startsWith("@intent:Process webhook events")));
      assert.ok(texts.some((t) => t.startsWith("@constraint:All PII rows")));
      assert.ok(texts.some((t) => t.startsWith("@contract:POST /v2/quote")));
      assert.ok(texts.some((t) => t.startsWith("@ruled-out:Polling SQL every 50ms")));
      assert.ok(!texts.some((t) => t.includes("fake") || t.includes("node_modules") || t.includes("160KB")));
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("1.3 baton mcp-config outputs valid parseable MCP JSON pointing to baton-mcp.mjs", () => {
    const out = execFileSync(
      process.execPath,
      [CLI_PATH, "mcp-config", "--url", "http://localhost:4321"],
      { encoding: "utf8" }
    );
    const parsed = JSON.parse(out);
    assert.equal(parsed.mcpServers.baton.command, "node");
    assert.ok(parsed.mcpServers.baton.args[0].endsWith("baton-mcp.mjs"));
    assert.equal(parsed.mcpServers.baton.args[2], "http://localhost:4321");
  });
});

/* ============================================================================
 * FULL-STACK EDGE-CASE, SECURITY & REGRESSION SUITES (ISOLATED PORT 3198)
 * ============================================================================ */
describe("Suites 2–4 — Full-Stack Edge Cases, Security & Regressions", () => {
  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-edge-db-"));
    if (!process.env.BATON_EDGE_TEST_URL) {
      const nextBin = path.join(ROOT_DIR, "node_modules", ".bin", "next");
      const hasBuild = fs.existsSync(path.join(ROOT_DIR, ".next", "BUILD_ID"));
      const args = hasBuild
        ? ["start", "-H", "127.0.0.1", "-p", String(TEST_PORT)]
        : ["dev", "-H", "127.0.0.1", "-p", String(TEST_PORT)];

      serverProc = spawn(nextBin, args, {
        cwd: ROOT_DIR,
        env: {
          ...process.env,
          BATON_DB_PATH: path.join(tempDir, "baton-edge.db"),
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

  /* ------------------------------------------------------------------------
   * SUITE 2: FILESYSTEM SECURITY, SYMLINK ESCAPE, TRUNCATION & IDEMPOTENCY
   * ------------------------------------------------------------------------ */
  test("2.1 Security regression: blocks symlink file escape, symlink dir escape, ../ traversal, and absolute paths on GET /api/repos/files", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const outerDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-sec-outer-"));
    const repoDir = path.join(outerDir, "secure-vault");
    fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });

    try {
      fs.writeFileSync(path.join(outerDir, "secret.txt"), "TOP_SECRET_OUTSIDE_REPO\n");
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "secure-vault", version: "1.0.0" })
      );
      fs.writeFileSync(
        path.join(repoDir, "src", "safe.ts"),
        "export const SAFE_FLAG = true;\n"
      );
      // Oversized file (>24KB) to test safe truncation
      fs.writeFileSync(
        path.join(repoDir, "src", "large.txt"),
        "A".repeat(30 * 1024)
      );
      // Real symlink escape attempts inside repoDir
      fs.symlinkSync(path.join(outerDir, "secret.txt"), path.join(repoDir, "src", "evil-link.ts"));
      fs.symlinkSync(outerDir, path.join(repoDir, "parent-link"));

      const connectRes = await apiPost("/api/repos/connect", {
        repoPath: repoDir,
        owner: "Security Engineer",
        activeAgent: "Gemini (MCP)",
      });
      assert.equal(connectRes.status, 200);
      const nodeId = connectRes.json.node.id;

      // Valid file read succeeds
      const okRes = await apiGet(
        `/api/repos/files?nodeId=${encodeURIComponent(nodeId)}&path=src/safe.ts`
      );
      assert.equal(okRes.status, 200);
      assert.ok(okRes.json.file.content.includes("SAFE_FLAG = true"));
      assert.equal(okRes.json.file.truncated, false);

      // Oversized file truncates safely with accurate total bytes
      const largeRes = await apiGet(
        `/api/repos/files?nodeId=${encodeURIComponent(nodeId)}&path=src/large.txt`
      );
      assert.equal(largeRes.status, 200);
      assert.equal(largeRes.json.file.truncated, true);
      assert.ok(largeRes.json.file.bytes >= 30 * 1024);
      assert.ok(largeRes.json.file.content.endsWith("... [truncated]"));

      // Every escape vector MUST return 404
      const attacks = [
        "src/evil-link.ts",
        "parent-link/secret.txt",
        "../secret.txt",
        "../../etc/passwd",
        "/etc/passwd",
      ];
      for (const attack of attacks) {
        const res = await apiGet(
          `/api/repos/files?nodeId=${encodeURIComponent(nodeId)}&path=${encodeURIComponent(attack)}`
        );
        assert.equal(
          res.status,
          404,
          `Security containment MUST reject path '${attack}' with 404`
        );
      }
    } finally {
      fs.rmSync(outerDir, { recursive: true, force: true });
    }
  });

  test("2.2 POST /api/repos/connect and GET /api/repos/files validate missing/nonexistent paths & non-disk pod fallback", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // Missing / invalid repoPath on connect
    assert.equal((await apiPost("/api/repos/connect", {})).status, 400);
    assert.equal(
      (await apiPost("/api/repos/connect", { repoPath: "/tmp/does-not-exist-baton-99999" })).status,
      400
    );
    // File instead of directory on connect
    const tmpFile = path.join(os.tmpdir(), `baton-not-dir-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, "hello");
    try {
      assert.equal(
        (await apiPost("/api/repos/connect", { repoPath: tmpFile })).status,
        400
      );
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }

    // GET /api/repos/files missing nodeId -> 400, unknown nodeId -> 404
    assert.equal((await apiGet("/api/repos/files")).status, 400);
    assert.equal((await apiGet("/api/repos/files?nodeId=unknown-pod-xyz")).status, 404);

    // Seeded pod without disk binding returns connectedOnDisk: false with metadata ownedFiles
    const seededRes = await apiGet("/api/repos/files?nodeId=auth-service");
    assert.equal(seededRes.status, 200);
    assert.equal(seededRes.json.connectedOnDisk, false);
    assert.equal(seededRes.json.repoPath, null);
    assert.ok(Array.isArray(seededRes.json.files) && seededRes.json.files.length > 0);
  });

  test("2.3 Regression: repeated baton init is idempotent (no duplicate markers), preserves custom notes above/below, and COALESCE keeps repo_path across MCP sync & rule bumps", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-idempotent-"));
    try {
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "tag-engine", version: "1.0.0" })
      );
      fs.writeFileSync(
        path.join(repoDir, "README.md"),
        "# Tag Engine\nTag engine README repeated tag engine text.\n"
      );
      fs.writeFileSync(
        path.join(repoDir, "CLAUDE.md"),
        "# Team Rules Above\nKeep pure functions.\n"
      );
      fs.mkdirSync(path.join(repoDir, "src", "tags"), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, "src", "tags", "normalizer.ts"),
        [
          "// @contract: POST /v1/tags/normalize returns { slug, normalizedTags, count }",
          "export const MAX_TAGS_LIMIT = 12;",
          "export function trimTags(tags: string[]) { return tags.slice(0, MAX_TAGS_LIMIT); }",
        ].join("\n")
      );

      // Run baton init TWICE
      execFileSync(
        process.execPath,
        [CLI_PATH, "init", repoDir, "--url", BASE_URL, "--mode", "replay", "--agent", "Gemini"],
        { encoding: "utf8" }
      );
      // Append custom footer below BATON:END before second init
      fs.appendFileSync(path.join(repoDir, "CLAUDE.md"), "\n## Custom Footer Below\nDo not delete.\n");
      execFileSync(
        process.execPath,
        [CLI_PATH, "init", repoDir, "--url", BASE_URL, "--mode", "replay", "--agent", "Gemini"],
        { encoding: "utf8" }
      );

      const claudeMd = fs.readFileSync(path.join(repoDir, "CLAUDE.md"), "utf8");
      const startCount = (claudeMd.match(/<!-- BATON:START/g) || []).length;
      assert.equal(startCount, 1, "Repeated baton init must NEVER duplicate BATON:START blocks");
      assert.ok(claudeMd.includes("Keep pure functions."));
      assert.ok(claudeMd.includes("Custom Footer Below"));

      const nodeId = path.basename(repoDir).toLowerCase();

      // Bump PM rule + sync + publish -> verify COALESCE never erases repoPath!
      await apiPost("/api/admin/rules", {
        action: "add",
        rule: "Normalized notes must never exceed MAX_TAGS_LIMIT.",
        severity: "hard",
        adminName: "Alex (PM)",
      });
      assert.equal((await apiPost("/api/mcp/sync", { nodeId })).status, 200);
      assert.equal(
        (
          await apiPost("/api/mcp/publish", {
            nodeId,
            currentTask: "Locking tag normalization validation",
            exposedContract: "POST /v1/tags/normalize returns { slug, normalizedTags, count }",
          })
        ).status,
        200
      );

      const state = (await apiGet("/api/state")).json;
      const pod = state.nodes.find((n) => n.id === nodeId);
      assert.equal(
        fs.realpathSync(pod.repoPath),
        fs.realpathSync(repoDir),
        "COALESCE must preserve repoPath across PM rule updates, MCP sync, and MCP publish"
      );

      // Verify searchLiveRepoCode ranks source file + identifier ahead of README.md
      const resp = await apiPost("/api/spaces/agent-respond", {
        nodeId,
        prompt: "What is MAX_TAGS_LIMIT in normalizer.ts?",
        mode: "replay",
      });
      assert.equal(resp.status, 200);
      assert.ok(
        resp.json.text.includes("src/tags/normalizer.ts") &&
          resp.json.text.includes("MAX_TAGS_LIMIT = 12"),
        `Expected live disk scan to rank src/tags/normalizer.ts first, got: ${resp.json.text}`
      );

      // Verify CLI utilities: status, dead-end, handoff --agent --write
      const statusOut = execFileSync(
        process.execPath,
        [CLI_PATH, "status", repoDir, "--url", BASE_URL],
        { encoding: "utf8" }
      );
      assert.ok(statusOut.includes("UP TO DATE"));

      execFileSync(
        process.execPath,
        [
          CLI_PATH,
          "dead-end",
          "Unescaped regex tag matching",
          "--reason",
          "Catastrophic backtracking on long markdown headings",
          "--node",
          nodeId,
          "--url",
          BASE_URL,
        ],
        { encoding: "utf8" }
      );

      execFileSync(
        process.execPath,
        [CLI_PATH, "handoff", repoDir, "--agent", "--write", "--url", BASE_URL],
        { encoding: "utf8" }
      );
      const handoffMd = fs.readFileSync(path.join(repoDir, ".baton", "HANDOFF.md"), "utf8");
      assert.ok(handoffMd.includes("Unescaped regex tag matching"));
      assert.ok(handoffMd.includes("MAX_TAGS_LIMIT"));
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  /* ------------------------------------------------------------------------
   * SUITE 3: API VALIDATION, 404 GUARDS, EMPTY WORKSPACE & DISAMBIGUATION
   * ------------------------------------------------------------------------ */
  test("3.1 Malformed JSON & missing fields return 400 and unknown IDs return 404 across all Space, Repo, Rule & Peer APIs", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // Malformed JSON -> 400 on every remaining POST endpoint
    const extraRoutes = [
      "/api/spaces",
      "/api/spaces/messages",
      "/api/spaces/messages/cmsg-1/replies",
      "/api/spaces/agent-respond",
      "/api/repos/connect",
      "/api/node/ruled-out",
      "/api/messages/msg-1/reply",
    ];
    for (const r of extraRoutes) {
      const res = await apiPost(r, "{broken-json", true);
      assert.equal(res.status, 400, `Expected 400 for malformed JSON on ${r}`);
    }

    // Missing required fields -> 400
    assert.equal((await apiPost("/api/spaces", { name: "   " })).status, 400);
    assert.equal((await apiPost("/api/spaces/messages", { spaceId: "space-core", body: "" })).status, 400);
    assert.equal((await apiPost("/api/admin/rules", { action: "invalid_op" })).status, 400);
    assert.equal((await apiPost("/api/admin/rules", { action: "add", rule: "" })).status, 400);
    assert.equal((await apiPost("/api/node/ruled-out", { nodeId: "auth-service", approach: "" })).status, 400);

    // Nonexistent resource IDs -> 404
    assert.equal((await apiGet("/api/context/nonexistent-pod-99")).status, 404);
    assert.equal((await apiPost("/api/mcp/sync", { nodeId: "nonexistent-pod-99" })).status, 404);
    assert.equal((await apiPost("/api/mcp/publish", { nodeId: "nonexistent-pod-99", currentTask: "x" })).status, 404);
    assert.equal((await apiPost("/api/handoff", { nodeId: "nonexistent-pod-99", mode: "replay" })).status, 404);
    assert.equal((await apiPost("/api/node/ruled-out", { nodeId: "nonexistent-pod-99", approach: "a", reasonRejected: "b" })).status, 404);
    assert.equal((await apiPost("/api/spaces/messages/no-such-msg/replies", { body: "hi" })).status, 404);
    assert.equal((await apiPost("/api/messages/no-such-peer/reply", { reply: "hi" })).status, 404);
    assert.equal((await apiPost("/api/admin/rules", { action: "update", ruleId: "rule-missing", rule: "new" })).status, 404);
    assert.equal((await apiPost("/api/admin/rules", { action: "delete", ruleId: "rule-missing" })).status, 404);
  });

  test("3.2 Empty workspace (Clean Slate) handles state, Mermaid, honest 404 on agent-respond, and fresh onboarding smoothly", async () => {
    const resetRes = await apiPost("/api/reset", { seedProfile: "empty" });
    assert.equal(resetRes.status, 200);

    const stateRes = await apiGet("/api/state");
    assert.equal(stateRes.status, 200);
    assert.equal(stateRes.json.nodes.length, 0);
    assert.equal(stateRes.json.spaces.length, 2, "Clean Slate keeps the 2 pinned channels (General + Baton Brain)");
    assert.equal(stateRes.json.spaces[0].name, "General");
    assert.ok(stateRes.json.mermaidDiagram.startsWith("flowchart TD"));

    // Agent respond returns honest 404 when 0 pods are connected
    const emptyRespond = await apiPost("/api/spaces/agent-respond", {
      prompt: "status?",
    });
    assert.equal(emptyRespond.status, 404);

    // Onboarding onto an empty workspace works seamlessly
    const ob = await apiPost("/api/onboard", {
      repoName: "greenfield-api",
      owner: "Sam Rivera",
      branch: "main",
      directoryTree: ["src/index.ts"],
      manifests: { "package.json": '{"name":"greenfield-api"}' },
      docs: [],
      intentComments: [],
      recentCommits: [],
      capturedAt: new Date().toISOString(),
      mode: "replay",
    });
    assert.equal(ob.status, 200);
    const afterState = (await apiGet("/api/state")).json;
    assert.equal(afterState.nodes.length, 1);
    assert.equal(afterState.nodes[0].id, "greenfield-api");
  });

  test("3.3 Regression: multi-pod same-agent disambiguation routes @Repo Alpha strictly to repo-alpha and deduplicates contracts", async () => {
    await apiPost("/api/reset", { seedProfile: "empty" });
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "baton-disambig-"));
    const alphaDir = path.join(base, "repo-alpha");
    const betaDir = path.join(base, "repo-beta");
    fs.mkdirSync(path.join(alphaDir, "src"), { recursive: true });
    fs.mkdirSync(path.join(betaDir, "src"), { recursive: true });

    try {
      fs.writeFileSync(path.join(alphaDir, "package.json"), JSON.stringify({ name: "repo-alpha" }));
      fs.writeFileSync(path.join(alphaDir, "src", "a.ts"), "export const ALPHA_KEY = 'alpha-1';\n");
      fs.writeFileSync(path.join(betaDir, "package.json"), JSON.stringify({ name: "repo-beta" }));
      fs.writeFileSync(path.join(betaDir, "src", "b.ts"), "export const BETA_KEY = 'beta-2';\n");

      const c1 = await apiPost("/api/repos/connect", {
        repoPath: alphaDir,
        owner: "Maya Lin",
        activeAgent: "Claude Code (MCP)",
      });
      const c2 = await apiPost("/api/repos/connect", {
        repoPath: betaDir,
        owner: "Devon Brooks",
        activeAgent: "Claude Code (MCP)",
      });
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);

      // Deduplicate case-insensitive contract publish
      await apiPost("/api/mcp/publish", {
        nodeId: "repo-alpha",
        exposedContract: "GET /v1/alpha returns ALPHA_KEY",
      });
      await apiPost("/api/mcp/publish", {
        nodeId: "repo-alpha",
        exposedContract: "get /v1/alpha returns alpha_key",
      });
      const alphaNode = (await apiGet("/api/context/repo-alpha")).json.node;
      const matches = alphaNode.exposedContracts.filter((c) =>
        c.toLowerCase().includes("get /v1/alpha")
      );
      assert.equal(matches.length, 1, "Duplicate contracts (differing only by case) must be deduplicated");

      // Post message mentioning ONLY @Repo Alpha
      const msg = await apiPost("/api/spaces/messages", {
        spaceId: "space-core",
        authorType: "human",
        authorName: "Priya Nair",
        body: "@Repo Alpha confirm ALPHA_KEY",
      });
      assert.equal(msg.status, 200);
      assert.deepEqual(
        msg.json.mentionedNodeIds,
        ["repo-alpha"],
        "Exact pod mention must route ONLY to repo-alpha even though repo-beta also uses Claude Code"
      );

      // Reply from repo-alpha does NOT leak into repo-beta; sync for repo-alpha sees mention before reply
      const alphaSync = await apiPost("/api/mcp/sync", { nodeId: "repo-alpha" });
      assert.ok(
        alphaSync.json.unreadSpaceMentions.some((m) => m.messageId === msg.json.message.id),
        "repo-alpha must receive the unread mention"
      );
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  /* ------------------------------------------------------------------------
   * SUITE 4: STDIO MCP PROTOCOL RESILIENCE & PARALLEL DAEMON RECOVERY
   * ------------------------------------------------------------------------ */
  test("4.1 Stdio MCP server handles ping, notifications, unknown method (-32601), unknown tool (isError), malformed noise recovery, and UTF-8 Content-Length framing", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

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

    const waitForId = async (id, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = responses.find((r) => r.id === id);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error(`Timed out waiting for MCP response id=${id}`);
    };

    try {
      // 1. Notification without id (must NOT emit error or response)
      mcpProc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

      // 2. Malformed non-JSON noise line (server MUST ignore & stay alive)
      mcpProc.stdin.write("not valid json {{{ \n");

      // 3. Ping
      mcpProc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 101, method: "ping" })}\n`);
      const pingRes = await waitForId(101);
      assert.deepEqual(pingRes.result, {});

      // 4. Unknown method -> JSON-RPC -32601
      mcpProc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 102, method: "unknown/method" })}\n`);
      const unknownMethodRes = await waitForId(102);
      assert.equal(unknownMethodRes.error.code, -32601);

      // 5. Unknown tool -> isError: true (does not kill session)
      mcpProc.stdin.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: 103,
          method: "tools/call",
          params: { name: "does_not_exist_tool", arguments: {} },
        })}\n`
      );
      const unknownToolRes = await waitForId(103);
      assert.equal(unknownToolRes.result.isError, true);
      assert.ok(unknownToolRes.result.content[0].text.includes("Unknown tool"));

      // 6. LSP Content-Length framing with multi-byte UTF-8 emojis (byte length != char length!)
      const utf8Payload = JSON.stringify({
        jsonrpc: "2.0",
        id: 104,
        method: "tools/call",
        params: {
          name: "baton_post_space_message",
          arguments: {
            spaceId: "space-core",
            authorName: "Gemini",
            humanOwner: "Maya Lin",
            body: "UTF-8 framing check ⚡🚀 confirmed over Content-Length!",
          },
        },
      });
      const byteLen = Buffer.byteLength(utf8Payload, "utf8");
      assert.ok(byteLen > utf8Payload.length, "Payload must contain multi-byte UTF-8 characters");
      mcpProc.stdin.write(`Content-Length: ${byteLen}\r\n\r\n${utf8Payload}`);

      const clRes = await waitForId(104);
      assert.ok(clRes.result.content[0].text.includes("POSTED_TO_SPACE"));
    } finally {
      mcpProc.kill("SIGTERM");
    }
  });

  test("4.2 Parallel Gemini + Codex repos: baton connect answers direct peer-relay questions from disk AND auto-re-initializes seamlessly after a Brain reset", async () => {
    await apiPost("/api/reset", { seedProfile: "empty" });
    const collabRoot = fs.mkdtempSync(path.join(os.tmpdir(), "baton-collab-edge-"));
    const notesApiDir = path.join(collabRoot, "notes-api");
    const notesWebDir = path.join(collabRoot, "notes-web");
    fs.mkdirSync(path.join(notesApiDir, "src"), { recursive: true });
    fs.mkdirSync(path.join(notesWebDir, "src"), { recursive: true });

    try {
      fs.writeFileSync(path.join(notesApiDir, "package.json"), JSON.stringify({ name: "notes-api" }));
      fs.writeFileSync(
        path.join(notesApiDir, "src", "tags.ts"),
        [
          "// @contract: GET /v1/notes/limits returns { maxTags: 8, region: 'eu-central-1' }",
          "export const MAX_NOTE_TAGS = 8;",
        ].join("\n")
      );
      fs.writeFileSync(path.join(notesWebDir, "package.json"), JSON.stringify({ name: "notes-web" }));
      fs.writeFileSync(
        path.join(notesWebDir, "src", "search.ts"),
        "export const DEFAULT_LOCALE = 'en-US';\n"
      );

      // Initialize both parallel repos (Gemini + Codex)
      execFileSync(
        process.execPath,
        [CLI_PATH, "init", notesApiDir, "--url", BASE_URL, "--mode", "replay", "--owner", "Maya Lin", "--agent", "Gemini"],
        { encoding: "utf8" }
      );
      execFileSync(
        process.execPath,
        [CLI_PATH, "init", notesWebDir, "--url", BASE_URL, "--mode", "replay", "--owner", "Devon Brooks", "--agent", "Codex"],
        { encoding: "utf8" }
      );

      // Codex pod asks Gemini pod a direct Peer Relay question
      const peerQ = await apiPost("/api/messages", {
        fromNodeId: "notes-web",
        toNodeId: "notes-api",
        subject: "What is MAX_NOTE_TAGS in tags.ts?",
        body: "Need exact tag limit constant before rendering note tag pills.",
      });
      assert.equal(peerQ.status, 200);

      // Gemini's baton connect --once catches & answers the direct peer question from disk!
      const daemonOut = execFileSync(
        process.execPath,
        [CLI_PATH, "connect", notesApiDir, "--url", BASE_URL, "--once"],
        { encoding: "utf8" }
      );
      assert.ok(daemonOut.includes("Answered peer question"));

      const state1 = (await apiGet("/api/state")).json;
      const answeredPeer = state1.messages.find((m) => m.id === peerQ.json.message.id);
      assert.equal(answeredPeer.status, "answered");
      assert.ok(
        answeredPeer.reply.includes("MAX_NOTE_TAGS = 8"),
        `Expected live disk tag limit constant in peer reply, got: ${answeredPeer.reply}`
      );

      // Wipe the Brain to empty while .baton/state.json still exists on disk ->
      // baton connect --once MUST detect 404 and auto-re-register cleanly!
      await apiPost("/api/reset", { seedProfile: "empty" });
      const recoveryOut = execFileSync(
        process.execPath,
        [CLI_PATH, "connect", notesApiDir, "--url", BASE_URL, "--once"],
        { encoding: "utf8" }
      );
      assert.ok(recoveryOut.includes("re-registering via `baton init`"));
      assert.ok(recoveryOut.includes("Single sync cycle complete"));

      const stateAfterRecovery = (await apiGet("/api/state")).json;
      assert.ok(
        stateAfterRecovery.nodes.some((n) => n.id === "notes-api"),
        "notes-api must be automatically restored onto the Brain after reset"
      );
    } finally {
      fs.rmSync(collabRoot, { recursive: true, force: true });
    }
  });
});
