import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listAgentTasks,
  listDomainNodes,
  listOpenQuestions,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown, synthesizeOnboardSnapshot } from "@/lib/llm";
import {
  scanLocalRepository,
  planLocalRepoFiles,
  wireLocalRepoMcpAndSkill,
} from "@/lib/repo-reader";
import { getDemoRoot } from "@/lib/demo-root";
import { resolveRepoIdentity } from "@/lib/repo-identity";
import type { ADR, DomainNode, RuledOutItem } from "@/lib/types";

// Disable caching so every folder connect scans live local filesystem state.
export const dynamic = "force-dynamic";

/** Normalizes a repository directory/package name into a kebab-case node ID. */
function slugifyRepoName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `repo-${crypto.randomBytes(3).toString("hex")}`;
}

/**
 * Idempotently scaffolds two sample repositories under the isolated demo root
 * (`session-vault` + `realtime-notifier`) complete with `@intent`, `@contract`,
 * and `@ruled-out` source annotations so users/tests can exercise live disk
 * scanning, file browsing, and multi-agent MCP workflows in one click.
 */
function createTwoRealDemoRepos(): {
  repoPath: string;
  owner: string;
  activeAgent: string;
}[] {
  const demoRoot = getDemoRoot();
  const repo1 = path.join(demoRoot, "session-vault");
  const repo2 = path.join(demoRoot, "realtime-notifier");

  fs.mkdirSync(path.join(repo1, "src", "sessions"), { recursive: true });
  fs.mkdirSync(path.join(repo2, "src", "dispatch"), { recursive: true });

  // Demo Repo 1: `@atlas/session-vault` (Anson Ng + Claude Code)
  if (!fs.existsSync(path.join(repo1, "package.json"))) fs.writeFileSync(
    path.join(repo1, "package.json"),
    JSON.stringify(
      {
        name: "@atlas/session-vault",
        version: "1.2.0",
        description:
          "Persists authenticated user session metadata and regional routing tokens for auth-service.",
      },
      null,
      2
    ) + "\n"
  );
  if (!fs.existsSync(path.join(repo1, "README.md"))) fs.writeFileSync(
    path.join(repo1, "README.md"),
    "# Session Vault\nOwned by Anson Ng + Claude Code. Exposes verified regional session residency lookups.\n"
  );
  if (!fs.existsSync(path.join(repo1, "src", "sessions", "store.ts"))) fs.writeFileSync(
    path.join(repo1, "src", "sessions", "store.ts"),
    [
      "// @intent: Persist user session metadata keyed by tenant_region for EU/US data residency compliance.",
      "// @contract: GET /v1/sessions/:id returns { sessionId, sub, tenant_region: 'us-east-1' | 'eu-central-1', expiresAt }",
      "// @ruled-out: Storing raw session tokens in client localStorage — failed security XSS pen-test.",
      "export async function getSessionRegion(sessionId: string) {",
      '  return { sessionId, tenant_region: "eu-central-1" as const, ttlSeconds: 3600 };',
      "}",
      "",
    ].join("\n")
  );

  // Demo Repo 2: `@atlas/realtime-notifier` (Test User 1 + Codex)
  if (!fs.existsSync(path.join(repo2, "package.json"))) fs.writeFileSync(
    path.join(repo2, "package.json"),
    JSON.stringify(
      {
        name: "@atlas/realtime-notifier",
        version: "0.9.0",
        description:
          "Dispatches live document sync notices and mentions downstream of sync-engine and session-vault.",
      },
      null,
      2
    ) + "\n"
  );
  if (!fs.existsSync(path.join(repo2, "README.md"))) fs.writeFileSync(
    path.join(repo2, "README.md"),
    "# Realtime Notifier\nOwned by Test User 1 + Codex. Delivers async regional notifications over WebSocket & push.\n"
  );
  if (!fs.existsSync(path.join(repo2, "src", "dispatch", "notify.ts"))) fs.writeFileSync(
    path.join(repo2, "src", "dispatch", "notify.ts"),
    [
      "// @intent: Fan out asynchronous document sync notifications over WebSocket & push without blocking editors.",
      "// @contract: Consumes Kafka doc.synced.v2 and calls session-vault GET /v1/sessions/:id for tenant_region.",
      "// @ruled-out: Synchronous SMTP dispatch inside sync webhook — caused 1.4s p99 latency spikes.",
      "export async function dispatchNotice(docId: string, tenantRegion: string) {",
      '  return { docId, tenantRegion, channel: "websocket-push" as const };',
      "}",
      "",
    ].join("\n")
  );

  return [
    { repoPath: repo1, owner: "Anson Ng", activeAgent: "Claude Code (MCP)" },
    { repoPath: repo2, owner: "Test User 1", activeAgent: "Codex (MCP)" },
  ];
}

/**
 * End-to-end single-repo connection pipeline:
 *   1. Resolve absolute `repoPath` and scan manifests, docs, git info, and `@intent` comments.
 *   2. Synthesize pod metadata deterministically (`"replay"` mode) and merge non-destructively.
 *   3. Write `.mcp.json`, `.baton/SKILL.md`, `CLAUDE.md`, `AGENTS.md`, etc. into the local repo.
 *   4. Atomically persist the `DomainNode`, announce in `#space-core`, and log an `onboard` event.
 */
async function connectSingleLocalRepo(
  repoPath: string,
  opts: { owner?: string; activeAgent?: string; serverUrl: string; rescanOnly?: boolean }
): Promise<{ node: DomainNode; installedFiles: string[] }> {
  const resolved = path.resolve(repoPath);
  const snapshot = scanLocalRepository(resolved, {
    owner: opts.owner,
    activeAgent: opts.activeAgent,
  });
  snapshot.repoPath = resolved;

  const globalContext = getGlobalContext();
  const existingNodes = listDomainNodes();

  // Collision guard: append `-local` if a seeded pod already occupies this slug.
  const identity = resolveRepoIdentity(snapshot.repoName, resolved, existingNodes);
  let nodeId = identity.id;
  let existingSelf: DomainNode | undefined = identity.existing || getDomainNode(nodeId) || undefined;
  if (existingSelf?.dataSource === "seeded") {
    nodeId = `${slugifyRepoName(snapshot.repoName)}-local`;
    existingSelf = getDomainNode(nodeId) || undefined;
  }

  const otherNodes = existingNodes.filter((n) => n.id !== nodeId);
  const { result, replayed, traceLabel } = await synthesizeOnboardSnapshot(
    snapshot,
    globalContext,
    otherNodes,
    "replay"
  );

  const now = new Date().toISOString();
  const adrs: ADR[] = result.inferredADRs.map((a, idx) => ({
    id: `adr-${nodeId}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
    title: a.title,
    decision: a.decision,
    rationale: a.rationale,
    constraints: Array.isArray(a.constraints) ? a.constraints : [],
    status: "active",
    version: 1,
    updatedAt: now,
  }));

  // Non-destructive append of newly extracted ruled-out items (deduped case-insensitively by approach).
  const ruledOut: RuledOutItem[] = [
    ...(existingSelf?.ruledOut || []),
    ...result.inferredRuledOut
      .filter(
        (item) =>
          !(existingSelf?.ruledOut || []).some(
            (prev) => prev.approach.toLowerCase() === item.approach.toLowerCase()
          )
      )
      .map((r, idx) => ({
        id: `ro-${nodeId}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
        approach: r.approach,
        reasonRejected: r.reasonRejected,
        author: r.author || snapshot.owner,
        createdAt: now,
      })),
  ];

  // Deduplicate and cap exposed contracts at 12.
  const exposedContracts = Array.from(
    new Set([
      ...(existingSelf?.exposedContracts || []),
      ...result.exposedContracts,
    ])
  ).slice(0, 12);

  // Merge existing ADRs (preserving prior versions/titles) and bind absolute `repoPath` on disk.
  const node: DomainNode = {
    id: nodeId,
    name: result.name,
    summary: result.summary,
    status: "active",
    humanOwner: snapshot.owner,
    activeAgent: snapshot.activeAgent || "Claude Code (MCP)",
    repoPath: resolved,
    currentTask: existingSelf?.currentTask || result.currentTask,
    exposedContracts,
    ownedFiles: result.ownedFiles,
    dependencies: Array.from(
      new Set([...(existingSelf?.dependencies || []), ...result.dependencies])
    ),
    adrs:
      existingSelf && existingSelf.adrs.length > 0
        ? [
            ...existingSelf.adrs,
            ...adrs.filter(
              (a) =>
                !existingSelf!.adrs.some(
                  (e) => e.title.toLowerCase() === a.title.toLowerCase()
                )
            ),
          ]
        : adrs,
    ruledOut,
    latestSnapshot: snapshot,
    dataSource: "real_cli",
    ackedContextVersion: globalContext.contextVersion,
    lastMcpSyncAt: now,
    createdAt: existingSelf?.createdAt || now,
    updatedAt: now,
  };

  // Render `.baton/CURRENT_CONTEXT.md` and install MCP configs + agent skill files on disk.
  const recentRelatedMessages = listPeerMessages(60).filter(
    (m) =>
      m.toNodeId === node.id ||
      m.fromNodeId === node.id ||
      m.toNodeId === "all"
  );
  const relatedMessages = Array.from(new Map(
    [...recentRelatedMessages, ...listOpenQuestions(node.id)].map((message) => [message.id, message])
  ).values());
  const assignments = listAgentTasks(-1, { toNodeId: node.id, activeOnly: true });
  const localContextMarkdown = buildLocalContextMarkdown(
    node,
    globalContext,
    otherNodes,
    relatedMessages,
    assignments
  );

  // Side-effect on local disk: writes `.mcp.json`, `.cursor/mcp.json`, `.baton/*`, `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`.
  const installedFiles = opts.rescanOnly ? [] : wireLocalRepoMcpAndSkill(resolved, {
    nodeId: node.id,
    nodeName: node.name,
    humanOwner: node.humanOwner,
    activeAgent: node.activeAgent,
    globalContext,
    localContextMarkdown,
    serverUrl: opts.serverUrl,
  });

  const shortAgent = node.activeAgent.replace(/\s*\(MCP\)$/i, "");
  const lowerAgent = shortAgent.toLowerCase();

  // Atomically upsert pod, post `#space-core` join/rescan message, and log `onboard` activity.
  runInTransaction(() => {
    upsertDomainNode(node);
    saveChatMessage({
      id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
      spaceId: "space-core",
      authorType: "agent",
      authorName: shortAgent,
      authorRole: node.humanOwner,
      agentKind: lowerAgent.includes("claude")
        ? "claude"
        : lowerAgent.includes("cursor")
          ? "cursor"
          : lowerAgent.includes("codex")
            ? "codex"
            : lowerAgent.includes("antigravity")
              ? "antigravity"
              : undefined,
      nodeId: node.id,
      body: `${existingSelf ? "Rescanned" : "Connected real local repo"} **${node.name}** (\`${resolved}\`, branch \`${snapshot.branch}\`) — ${opts.rescanOnly ? "repository files unchanged" : "installed Baton context and MCP settings"}, extracted ${exposedContracts.length} contract(s), synced to **PM Rules v${globalContext.contextVersion}**.`,
      mentions: [],
      mcpTool: "baton_init",
      createdAt: now,
    });
    addActivityEvent({
      id: `evt-${crypto.randomBytes(4).toString("hex")}`,
      type: "onboard",
      title: `${node.name} connected from local disk (${resolved})`,
      detail: `${opts.rescanOnly ? "Repository files unchanged; rescanned metadata." : `Wrote ${installedFiles.join(", ")}.`} Synced Rules v${globalContext.contextVersion}. (${traceLabel})`,
      nodeIds: [node.id],
      actor: `${node.humanOwner} (Local Folder Connect)`,
      executionMode: "replay",
      replayed,
      createdAt: now,
    });
  });

  return { node, installedFiles };
}

/**
 * POST /api/repos/connect
 * Real local repository onboarding directly from the Baton Web UI or CLI:
 * scans disk, writes .mcp.json & Autonomous Baton Skill files, binds repoPath, and joins Spaces live.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse JSON request body.
    let body: {
      repoPath?: unknown;
      owner?: unknown;
      activeAgent?: unknown;
      createDemo?: unknown;
      preview?: unknown;
      rescanOnly?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    // Derive server origin written into generated `.mcp.json` args (`--url <origin>`).
    const origin =
      req.headers.get("origin") ||
      `http://${req.headers.get("host") || "localhost:3000"}`;

    if ((process.env.BATON_DEMO_MODE === "1" || process.env.BATON_DEMO_MODE === "true") &&
        (body?.createDemo || body?.repoPath)) {
      return NextResponse.json(
        { error: "Repository scanning is unavailable in the isolated reviewer demo." },
        { status: 403 }
      );
    }

    // 2a. Demo branch: create and connect sample repositories in the isolated demo root.
    if (body?.createDemo && (body.preview || body.rescanOnly)) {
      return NextResponse.json({error:"Preview and rescan require an existing folder."}, {status:400});
    }
    if (body?.createDemo === true) {
      const demos = createTwoRealDemoRepos();
      const connected = [];
      for (const d of demos) {
        connected.push(
          await connectSingleLocalRepo(d.repoPath, {
            owner: d.owner,
            activeAgent: d.activeAgent,
            serverUrl: origin,
          })
        );
      }
      return NextResponse.json({
        connected: connected.map((c) => ({
          node: c.node,
          repoPath: c.node.repoPath,
          installedFiles: c.installedFiles,
        })),
      });
    }

    // 2b. Single local repo branch: disabled in cloud deployments so public visitors
    // cannot scan or write arbitrary folders on the hosted container filesystem.
    const cloudMode =
      process.env.BATON_CLOUD_MODE === "1" ||
      process.env.BATON_CLOUD_MODE === "true";
    if (cloudMode) {
      return NextResponse.json(
        {
          error:
            `Direct server-folder paths are disabled in hosted cloud mode. Connect your own local repository from your terminal with: baton init . --url ${origin} (or click "Try with 2 Real Local Repos").`,
        },
        { status: 403 }
      );
    }

    // Require non-empty `repoPath`.
    if (
      !body ||
      typeof body.repoPath !== "string" ||
      !body.repoPath.trim()
    ) {
      return NextResponse.json(
        { error: "repoPath (local directory path) is required." },
        { status: 400 }
      );
    }

    const repoPath = path.resolve(body.repoPath.trim());
    if (body.preview === true) {
      scanLocalRepository(repoPath, {
        owner: typeof body.owner === "string" ? body.owner : undefined,
        activeAgent: typeof body.activeAgent === "string" ? body.activeAgent : undefined,
      });
      const files = body.rescanOnly === true ? [] : planLocalRepoFiles(repoPath);
      return NextResponse.json({ preview: true, repoPath, files });
    }

    if (body.rescanOnly === true) {
      const { node, installedFiles } = await connectSingleLocalRepo(repoPath, {
        owner: typeof body.owner === "string" ? body.owner : undefined,
        activeAgent: typeof body.activeAgent === "string" ? body.activeAgent : undefined,
        serverUrl: origin,
        rescanOnly: true,
      });
      return NextResponse.json({ node, installedFiles });
    }

    const res = await connectSingleLocalRepo(repoPath, {
      owner: typeof body.owner === "string" ? body.owner : undefined,
      activeAgent:
        typeof body.activeAgent === "string" ? body.activeAgent : undefined,
      serverUrl: origin,
    });

    return NextResponse.json({
      ...res,
      connected: [
        {
          node: res.node,
          repoPath: res.node.repoPath,
          installedFiles: res.installedFiles,
        },
      ],
    });
  } catch (err) {
    // Return 400 for invalid paths, unreadable folders, or git/scan failures.
    const message =
      err instanceof Error ? err.message : "Failed to connect local repository";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
