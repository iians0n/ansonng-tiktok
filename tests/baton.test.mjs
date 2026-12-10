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
  throw new Error(`Test server at ${url} did not become ready within ${timeoutMs}ms`);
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
  test("CLI scans depth-5 nested @intent comments, deduplicates README on macOS, preserves pipes in commits, and keeps skeleton depth <= 3", () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-cli-fixture-"));
    try {
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "fixture-svc", version: "1.0.0" }, null, 2)
      );
      fs.writeFileSync(path.join(repoDir, "README.md"), "# Fixture Service\nSingle README.\n");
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

      execSync("git init -b main && git config user.name 'Test Author' && git config user.email 'test@example.com'", {
        cwd: repoDir,
        stdio: "ignore",
      });
      execSync('git add -A && git commit -m "feat: support A | B pipe syntax"', {
        cwd: repoDir,
        stdio: "ignore",
      });

      const out = execFileSync(process.execPath, [CLI_PATH, "join", repoDir, "--dry-run"], {
        encoding: "utf8",
      });
      const snapshot = JSON.parse(out);

      // Deduplicated README (never 2 docs on case-insensitive APFS)
      assert.equal(snapshot.docs.length, 1, "README.md should be harvested exactly once");
      assert.equal(snapshot.docs[0].filename, "README.md");

      // Nested depth-5 @intent and inline @ruled-out captured; template-literal fake ignored!
      assert.equal(snapshot.intentComments.length, 2);
      assert.equal(snapshot.intentComments[0].file, "src/app/api/v1/orders/handler.ts");
      assert.equal(snapshot.intentComments[0].tag, "@intent");
      assert.equal(snapshot.intentComments[1].tag, "@ruled-out");

      // Directory skeleton strictly capped at depth <= 3 and ignores tsconfig.tsbuildinfo
      assert.ok(
        snapshot.directoryTree.every((p) => p.replace(/\/$/, "").split("/").length <= 3),
        "Directory skeleton must not exceed depth 3"
      );
      assert.ok(
        !snapshot.directoryTree.includes("tsconfig.tsbuildinfo"),
        "tsbuildinfo should be excluded from skeleton"
      );

      // Commit message containing "|" parsed intact
      assert.equal(snapshot.recentCommits.length, 1);
      assert.equal(snapshot.recentCommits[0].message, "feat: support A | B pipe syntax");
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });
});

describe("Baton Full-Stack API, Governance & Security Suite", () => {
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
    assert.ok(landingHtml.includes("Launch Live Workspace"));

    const dashRes = await fetch(`${BASE_URL}/dashboard`);
    assert.equal(dashRes.status, 200);

    const deepLinkRes = await fetch(`${BASE_URL}/?node=auth-service`, {
      redirect: "manual",
    });
    assert.ok([307, 308, 302, 303].includes(deepLinkRes.status));
    assert.ok(
      (deepLinkRes.headers.get("location") || "").includes("/dashboard?node=auth-service")
    );
  });

  test("GET /api/state seeds 5 services, edges, events, and valid Mermaid diagram", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const { status, json } = await apiGet("/api/state");
    assert.equal(status, 200);
    assert.equal(json.nodes.length, 5);
    assert.ok(json.edges.length >= 5);
    assert.ok(json.mermaidDiagram.startsWith("flowchart TD"));
    assert.equal(json.llmStatus.configured, false);
  });

  test("Malformed JSON returns 400 and unconfigured Live API returns 400 without faking output", async () => {
    const r1 = await apiPost("/api/onboard", "{not-json", true);
    const r2 = await apiPost("/api/handoff", "{not-json", true);
    const r3 = await apiPost("/api/conflict/inject", "{not-json", true);
    const r4 = await apiPost("/api/conflict/reconcile", "{not-json", true);
    const r5 = await apiPost("/api/reset", "{not-json", true);
    assert.deepEqual([r1.status, r2.status, r3.status, r4.status, r5.status], [400, 400, 400, 400, 400]);

    const liveInject = await apiPost("/api/conflict/inject", {
      rule: "Test live",
      severity: "hard",
      mode: "live",
    });
    const liveHandoff = await apiPost("/api/handoff", {
      nodeId: "auth-service",
      mode: "live",
    });
    assert.equal(liveInject.status, 400);
    assert.match(liveInject.json.error, /LIVE_API_NOT_CONFIGURED/);
    assert.equal(liveHandoff.status, 400);
    assert.match(liveHandoff.json.error, /LIVE_API_NOT_CONFIGURED/);
  });

  test("Mermaid generator strips XSS payloads from onboarded owner & repoName", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const ob = await apiPost("/api/onboard", {
      repoName: 'xss-<script>alert(1)</script>-svc',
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
    assert.ok(!json.mermaidDiagram.includes("<img"), "Mermaid must strip <img");
    assert.ok(!json.mermaidDiagram.includes("<script"), "Mermaid must strip <script");
    assert.ok(!json.mermaidDiagram.includes('onerror="'), "Mermaid must neutralize quotes/attributes");
  });

  test("Stable node ordering prevents node teleporting after mutations", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const beforeIds = (await apiGet("/api/state")).json.nodes.map((n) => n.id);

    // Mutate the very first node (api-gateway)
    const ro = await apiPost("/api/node/ruled-out", {
      nodeId: beforeIds[0],
      approach: "Test dead end",
      reasonRejected: "Testing stable radial ordering",
    });
    assert.equal(ro.status, 200);

    const afterIds = (await apiGet("/api/state")).json.nodes.map((n) => n.id);
    assert.deepEqual(afterIds, beforeIds, "Node array order must remain stable across mutations");
  });

  test("Hard vs Soft constraints separate auto-pause from advisory conflict, and unrelated rules return 0 conflicts", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });

    // Unrelated words containing 'queue', 'binary', 'discard' must NOT falsely match EU/PCI or blame api-gateway
    const benign = await apiPost("/api/conflict/inject", {
      rule: "Queue binary artifacts and discard stale terraform tags across build runners",
      severity: "hard",
      mode: "replay",
    });
    assert.equal(benign.status, 200);
    assert.deepEqual(benign.json.affectedNodeIds, [], "Benign rule should produce 0 conflicts");

    // Generic words like "budget" and "card" alone must NOT false-trigger recorded scenarios
    const genericWords = await apiPost("/api/conflict/inject", {
      rule: "Keep monthly cloud budget below $10k and use rounded card corners in admin dashboard",
      severity: "hard",
      mode: "replay",
    });
    assert.equal(genericWords.status, 200);
    assert.deepEqual(genericWords.json.affectedNodeIds, [], "Generic words 'budget'/'card' must not trigger scenarios");

    // Soft constraint EU PII Residency must NOT auto-pause agents
    const softEu = await apiPost("/api/conflict/inject", {
      rule: "All PII and session telemetry must remain strictly within EU regions (eu-central-1).",
      severity: "soft",
      mode: "replay",
    });
    assert.equal(softEu.status, 200);
    assert.deepEqual(softEu.json.affectedNodeIds.sort(), ["auth-service", "telemetry-pipeline"]);
    assert.equal(softEu.json.pausedCount, 0, "Soft constraint must not auto-pause agents");
    assert.ok(softEu.json.updatedNodes.every((n) => n.status === "conflict"));

    // Reset and test Hard constraint EU PII Residency -> must pause ONLY 2 nodes
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const hardEu = await apiPost("/api/conflict/inject", {
      rule: "All PII and session telemetry must remain strictly within EU regions (eu-central-1).",
      severity: "hard",
      mode: "replay",
    });
    assert.equal(hardEu.status, 200);
    assert.deepEqual(hardEu.json.affectedNodeIds.sort(), ["auth-service", "telemetry-pipeline"]);
    assert.equal(hardEu.json.pausedCount, 2);
    assert.ok(hardEu.json.updatedNodes.every((n) => n.status === "paused"));

    // Soft constraint hitting an already-paused node must report pausedCount === 0
    const softOverPaused = await apiPost("/api/conflict/inject", {
      rule: "Deprecate stateless JWT bearer tokens in favor of revocable opaque session tokens.",
      severity: "soft",
      mode: "replay",
    });
    assert.equal(softOverPaused.status, 200);
    assert.equal(softOverPaused.json.pausedCount, 0, "Soft constraint hitting an already-paused node must not report newly paused agents");
  });

  test("Reconciling ADR #2+ reflects newly promoted ADR #2 in Handoff immediateNextStep and nextActionTask", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const opaque = await apiPost("/api/conflict/inject", {
      rule: "Deprecate long-lived stateless JWT bearer tokens; mandate instant-revocation opaque session tokens.",
      severity: "hard",
      mode: "replay",
    });
    const authNode = opaque.json.updatedNodes.find((n) => n.id === "auth-service");
    const adr2 = authNode.adrs.find((a) => a.id === "adr-auth-2");
    assert.equal(adr2.status, "conflicted");

    const approved = await apiPost("/api/conflict/reconcile", {
      nodeId: "auth-service",
      adrId: "adr-auth-2",
      approve: true,
    });
    assert.equal(approved.status, 200);

    const handoff = await apiPost("/api/handoff", {
      nodeId: "auth-service",
      mode: "replay",
      force: true,
    });
    assert.equal(handoff.status, 200);
    assert.ok(
      handoff.json.humanBrief.immediateNextStep.includes("Stateless RS256 Bearer JWT Issuance"),
      "Handoff immediateNextStep must cite newly promoted ADR #2 rather than untouched ADR #1"
    );
    assert.ok(
      handoff.json.agentPayload.nextActionTask.includes("opaque session tokens"),
      "Handoff nextActionTask must cite the newly promoted ADR #2 resolution"
    );
  });

  test("Hold does not pollute proposedResolution, customResolution promotes cleanly, duplicate reconcile returns 400, and post-reconcile Handoff reflects new ADR", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const hardEu = await apiPost("/api/conflict/inject", {
      rule: "All PII and session telemetry must remain strictly within EU regions (eu-central-1).",
      severity: "hard",
      mode: "replay",
    });
    const authNode = hardEu.json.updatedNodes.find((n) => n.id === "auth-service");
    const conflictedAdr = authNode.adrs.find((a) => a.status === "conflicted");
    const origProposal = conflictedAdr.proposedResolution;

    // Click Hold -> proposedResolution must remain untouched, rejectedNote set
    const hold1 = await apiPost("/api/conflict/reconcile", {
      nodeId: "auth-service",
      adrId: conflictedAdr.id,
      approve: false,
    });
    assert.equal(hold1.status, 200);
    const heldAdr = hold1.json.updatedNode.adrs.find((a) => a.id === conflictedAdr.id);
    assert.equal(heldAdr.proposedResolution, origProposal);
    assert.ok(heldAdr.rejectedNote.includes("held"));

    // Approve with custom human resolution
    const customText = "Store EU PII strictly inside eu-central-1 Aurora cell with zero US-East replication.";
    const approved = await apiPost("/api/conflict/reconcile", {
      nodeId: "auth-service",
      adrId: conflictedAdr.id,
      approve: true,
      customResolution: customText,
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.updatedNode.status, "synced");
    const promoted = approved.json.updatedNode.adrs.find((a) => a.status === "active" && a.version === 4);
    assert.equal(promoted.decision, customText);

    // Attempting to re-reconcile the already-superseded ADR returns 400
    const dupReconcile = await apiPost("/api/conflict/reconcile", {
      nodeId: "auth-service",
      adrId: conflictedAdr.id,
      approve: true,
    });
    assert.equal(dupReconcile.status, 400);

    // Compiling Handoff after reconciliation must reflect new EU-Central ADR (NOT stale US-East trace!)
    const handoff = await apiPost("/api/handoff", {
      nodeId: "auth-service",
      mode: "replay",
      force: true,
    });
    assert.equal(handoff.status, 200);
    assert.ok(
      handoff.json.humanBrief.whatIsLocked.some((item) => item.includes("eu-central-1 Aurora")),
      "Post-reconciliation Handoff must reflect the newly approved v4 ADR"
    );
  });

  test("Re-onboarding via CLI preserves pending_review status, active conflicts, and writes .baton/CURRENT_CONTEXT.md", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-e2e-repo-"));
    try {
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "eu-audit-service", version: "1.0.0" })
      );
      fs.mkdirSync(path.join(repoDir, "src", "db"), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, "src", "db", "store.ts"),
        "// @intent: Persist user PII records in us-east-1 primary cluster.\n"
      );

      // 1. Initial CLI join -> pending_review
      execFileSync(process.execPath, [CLI_PATH, "join", repoDir, "--url", BASE_URL, "--mode", "replay"], {
        encoding: "utf8",
      });
      const slug = path.basename(repoDir).toLowerCase();
      let state = (await apiGet("/api/state")).json;
      let node = state.nodes.find((n) => n.id === slug);
      assert.equal(node.status, "pending_review");
      assert.ok(fs.existsSync(path.join(repoDir, ".baton", "CURRENT_CONTEXT.md")));

      // 2. Re-join BEFORE approval -> must STAY pending_review (never bypass approval!)
      execFileSync(process.execPath, [CLI_PATH, "join", repoDir, "--url", BASE_URL, "--mode", "replay"], {
        encoding: "utf8",
      });
      state = (await apiGet("/api/state")).json;
      node = state.nodes.find((n) => n.id === slug);
      assert.equal(node.status, "pending_review", "Re-joining unapproved repo must not bypass approval");

      // 3. Approve node -> inject hard EU PII constraint -> node becomes paused
      await apiPost("/api/node/approve", { nodeId: slug });
      await apiPost("/api/conflict/inject", {
        rule: "All PII must remain strictly within EU regions (eu-central-1).",
        severity: "hard",
        mode: "replay",
      });
      state = (await apiGet("/api/state")).json;
      node = state.nodes.find((n) => n.id === slug);
      assert.equal(node.status, "paused");

      // 4. Re-join while paused -> must PRESERVE paused status & write pause warning to .baton/CURRENT_CONTEXT.md!
      execFileSync(process.execPath, [CLI_PATH, "join", repoDir, "--url", BASE_URL, "--mode", "replay"], {
        encoding: "utf8",
      });
      state = (await apiGet("/api/state")).json;
      node = state.nodes.find((n) => n.id === slug);
      assert.equal(node.status, "paused", "Re-joining a paused repo must preserve active conflicts and pause state");
      const localCtx = fs.readFileSync(path.join(repoDir, ".baton", "CURRENT_CONTEXT.md"), "utf8");
      assert.ok(localCtx.includes("AGENT AUTO-PAUSED"));
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("Tier 1 CLI: native agent rule sync preserves user content, baton pull shows diff, baton dead-end propagates, and baton check blocks paused/dead-end regressions", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-tier1-repo-"));
    try {
      fs.writeFileSync(
        path.join(repoDir, "package.json"),
        JSON.stringify({ name: "tier1-svc", version: "1.0.0" })
      );
      // Pre-existing user CLAUDE.md content MUST be preserved outside managed markers
      fs.writeFileSync(
        path.join(repoDir, "CLAUDE.md"),
        "# Custom Team Conventions\nAlways run prettier before push.\n"
      );
      fs.mkdirSync(path.join(repoDir, "src"), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, "src", "auth.ts"),
        [
          "// @intent: Store buyer PII audit events in us-east-1 Postgres.",
          "// @ruled-out: Storing session tokens in client localStorage — XSS risk.",
          "export const region = 'eu-central-1';",
        ].join("\n")
      );
      execSync(
        'git init -b main -q && git config user.name "Maya Lin" && git config user.email "maya@example.com" && git add -A && git commit -q -m "init"',
        { cwd: repoDir }
      );

      // 1. Join with --hook -> syncs CLAUDE.md, AGENTS.md, .cursor/rules/baton.mdc, and installs git pre-commit hook
      execFileSync(
        process.execPath,
        [CLI_PATH, "join", repoDir, "--url", BASE_URL, "--mode", "replay", "--hook"],
        { encoding: "utf8" }
      );
      const claudeMd = fs.readFileSync(path.join(repoDir, "CLAUDE.md"), "utf8");
      assert.ok(claudeMd.includes("Always run prettier before push."), "Must preserve existing user CLAUDE.md content");
      assert.ok(claudeMd.includes("BATON:START"), "Must inject managed Baton block into CLAUDE.md");
      assert.ok(fs.existsSync(path.join(repoDir, "AGENTS.md")));
      assert.ok(fs.existsSync(path.join(repoDir, ".cursor", "rules", "baton.mdc")));
      assert.ok(fs.existsSync(path.join(repoDir, ".git", "hooks", "pre-commit")));

      const slug = path.basename(repoDir).toLowerCase();
      await apiPost("/api/node/approve", { nodeId: slug });

      // 2. baton check passes when synced and clean
      const checkOk = execFileSync(process.execPath, [CLI_PATH, "check", repoDir, "--url", BASE_URL], {
        encoding: "utf8",
      });
      assert.ok(checkOk.includes("ALIGNED"));

      // 3. Inject GDPR hard constraint -> service becomes PAUSED -> baton pull updates PAUSE.lock & shows v4 -> v5 diff
      await apiPost("/api/conflict/inject", {
        rule: "All PII must remain strictly within EU regions (eu-central-1).",
        severity: "hard",
        mode: "replay",
      });

      const pullOut = execFileSync(process.execPath, [CLI_PATH, "pull", repoDir, "--url", BASE_URL], {
        encoding: "utf8",
      });
      assert.ok(pullOut.includes("v4 ->") && pullOut.includes("v5"));
      assert.ok(fs.existsSync(path.join(repoDir, ".baton", "PAUSE.lock")));
      const updatedClaudeMd = fs.readFileSync(path.join(repoDir, "CLAUDE.md"), "utf8");
      assert.ok(updatedClaudeMd.includes("AGENT AUTO-PAUSED"), "CLAUDE.md must reflect STOP pause state");

      // 4. baton check MUST fail (exit code 1) while paused!
      let pausedExitCode = 0;
      try {
        execFileSync(process.execPath, [CLI_PATH, "check", repoDir, "--url", BASE_URL], {
          encoding: "utf8",
          stdio: "pipe",
        });
      } catch (err) {
        pausedExitCode = err.status;
      }
      assert.equal(pausedExitCode, 1, "baton check must exit 1 while service is PAUSED");

      // 5. Reconcile -> baton pull removes PAUSE.lock -> baton dead-end logs new dead end -> baton handoff --agent includes it
      const ctxBefore = (await apiGet(`/api/context/${slug}`)).json;
      await apiPost("/api/conflict/reconcile", {
        nodeId: slug,
        adrId: ctxBefore.conflictedAdrs[0].id,
        approve: true,
      });

      execFileSync(process.execPath, [CLI_PATH, "pull", repoDir, "--url", BASE_URL], {
        encoding: "utf8",
      });
      assert.ok(!fs.existsSync(path.join(repoDir, ".baton", "PAUSE.lock")), "PAUSE.lock must be removed after resume");

      execFileSync(
        process.execPath,
        [
          CLI_PATH,
          "dead-end",
          "Polling DynamoDB streams every 50ms",
          "--reason",
          "Exhausted read capacity units",
          "--url",
          BASE_URL,
        ],
        { cwd: repoDir, encoding: "utf8" }
      );

      const handoffMd = execFileSync(
        process.execPath,
        [CLI_PATH, "handoff", slug, "--agent", "--url", BASE_URL],
        { cwd: repoDir, encoding: "utf8" }
      );
      assert.ok(handoffMd.includes("Polling DynamoDB streams every 50ms"));

      // 6. Stage code that re-introduces ruled-out `localStorage` -> baton check --staged MUST exit 1!
      fs.appendFileSync(
        path.join(repoDir, "src", "auth.ts"),
        "\nexport function saveTok(t: string) { localStorage.setItem('tok', t); }\n"
      );
      execSync("git add src/auth.ts", { cwd: repoDir });
      let deadEndExitCode = 0;
      let deadEndOutput = "";
      try {
        execFileSync(process.execPath, [CLI_PATH, "check", repoDir, "--staged", "--url", BASE_URL], {
          encoding: "utf8",
          stdio: "pipe",
        });
      } catch (err) {
        deadEndExitCode = err.status;
        deadEndOutput = String(err.stdout || "") + String(err.stderr || "");
      }
      assert.equal(deadEndExitCode, 1, "baton check --staged must block re-introducing ruled-out localStorage");
      assert.ok(deadEndOutput.includes("localStorage"));
    } finally {
      fs.rmSync(repoDir, { recursive: true, force: true });
    }
  });

  test("Tier 2 MCP: baton mcp stdio server executes JSON-RPC 2.0 initialize, tools/list, and all core tools", async () => {
    await apiPost("/api/reset", { seedProfile: "real_repos" });
    const mcpProc = spawn(process.execPath, [CLI_PATH, "mcp", "--url", BASE_URL], {
      stdio: ["pipe", "pipe", "pipe"],
    });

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

    const sendRpc = (obj) => {
      mcpProc.stdin.write(`${JSON.stringify(obj)}\n`);
    };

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
      sendRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } });
      const initRes = await waitForId(1);
      assert.equal(initRes.result.serverInfo.name, "baton-orchestrator");

      sendRpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      const listRes = await waitForId(2);
      const toolNames = listRes.result.tools.map((t) => t.name);
      assert.ok(toolNames.includes("baton_list_services"));
      assert.ok(toolNames.includes("baton_get_context"));
      assert.ok(toolNames.includes("baton_check_status"));
      assert.ok(toolNames.includes("baton_get_handoff"));
      assert.ok(toolNames.includes("baton_log_dead_end"));

      sendRpc({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "baton_check_status", arguments: { nodeId: "auth-service" } },
      });
      const statusRes = await waitForId(3);
      const statusJson = JSON.parse(statusRes.result.content[0].text);
      assert.equal(statusJson.nodeId, "auth-service");
      assert.equal(statusJson.safeToEdit, true);

      sendRpc({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "baton_log_dead_end",
          arguments: {
            nodeId: "auth-service",
            approach: "Storing refresh tokens in unencrypted cookies",
            reasonRejected: "Failed OWASP CSRF + XSS audit",
            author: "MCP Agent",
          },
        },
      });
      const logRes = await waitForId(4);
      assert.ok(logRes.result.content[0].text.includes("Recorded dead end"));

      sendRpc({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "baton_get_handoff", arguments: { nodeId: "auth-service", mode: "replay" } },
      });
      const handoffRes = await waitForId(5);
      assert.ok(handoffRes.result.content[0].text.includes("unencrypted cookies"));
    } finally {
      mcpProc.kill("SIGTERM");
    }
  });
});
