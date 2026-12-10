import crypto from "node:crypto";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown, synthesizeOnboardSnapshot } from "@/lib/llm";
import {
  scanLocalRepository,
  wireLocalRepoMcpAndSkill,
} from "@/lib/repo-reader";
import type { ADR, DomainNode, RuledOutItem } from "@/lib/types";

export const dynamic = "force-dynamic";

function slugifyRepoName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `repo-${crypto.randomBytes(3).toString("hex")}`;
}

function createTwoRealDemoRepos(): {
  repoPath: string;
  owner: string;
  activeAgent: string;
}[] {
  const demoRoot = "/tmp/baton-demo";
  const repo1 = path.join(demoRoot, "session-vault");
  const repo2 = path.join(demoRoot, "checkout-notifier");

  fs.mkdirSync(path.join(repo1, "src", "sessions"), { recursive: true });
  fs.mkdirSync(path.join(repo2, "src", "dispatch"), { recursive: true });

  fs.writeFileSync(
    path.join(repo1, "package.json"),
    JSON.stringify(
      {
        name: "@pulse/session-vault",
        version: "1.2.0",
        description:
          "Persists authenticated buyer session metadata and regional routing tokens for auth-service.",
      },
      null,
      2
    ) + "\n"
  );
  fs.writeFileSync(
    path.join(repo1, "README.md"),
    "# Session Vault\nOwned by Maya Lin + Claude Code. Exposes verified regional session residency lookups.\n"
  );
  fs.writeFileSync(
    path.join(repo1, "src", "sessions", "store.ts"),
    [
      "// @intent: Persist buyer session metadata keyed by tenant_region for EU/US data residency compliance.",
      "// @contract: GET /v1/sessions/:id returns { sessionId, sub, tenant_region: 'us-east-1' | 'eu-central-1', expiresAt }",
      "// @ruled-out: Storing raw session tokens in client localStorage — failed security XSS pen-test.",
      "export async function getSessionRegion(sessionId: string) {",
      '  return { sessionId, tenant_region: "eu-central-1" as const, ttlSeconds: 3600 };',
      "}",
      "",
    ].join("\n")
  );
  if (!fs.existsSync(path.join(repo1, ".git"))) {
    execSync(
      'git init -b feat/session-region -q && git config user.name "Maya Lin" && git config user.email "maya@pulsecommerce.dev" && git add -A && git commit -q -m "feat(sessions): expose tenant_region on session lookup"',
      { cwd: repo1 }
    );
  }

  fs.writeFileSync(
    path.join(repo2, "package.json"),
    JSON.stringify(
      {
        name: "@pulse/checkout-notifier",
        version: "0.9.0",
        description:
          "Dispatches live order receipts and security alerts downstream of checkout-engine and session-vault.",
      },
      null,
      2
    ) + "\n"
  );
  fs.writeFileSync(
    path.join(repo2, "README.md"),
    "# Checkout Notifier\nOwned by Devon Brooks + Codex. Delivers async regional receipts over WebSocket & push.\n"
  );
  fs.writeFileSync(
    path.join(repo2, "src", "dispatch", "receipt.ts"),
    [
      "// @intent: Fan out asynchronous order receipts over WebSocket & push without blocking checkout.",
      "// @contract: Consumes Kafka order.completed.v2 and calls session-vault GET /v1/sessions/:id for tenant_region.",
      "// @ruled-out: Synchronous SMTP dispatch inside checkout webhook — caused 1.4s p99 latency spikes.",
      "export async function dispatchReceipt(orderId: string, tenantRegion: string) {",
      '  return { orderId, tenantRegion, channel: "websocket-push" as const };',
      "}",
      "",
    ].join("\n")
  );
  if (!fs.existsSync(path.join(repo2, ".git"))) {
    execSync(
      'git init -b feat/eu-receipts -q && git config user.name "Devon Brooks" && git config user.email "devon@pulsecommerce.dev" && git add -A && git commit -q -m "feat(notifier): wire async receipt fanout to session-vault"',
      { cwd: repo2 }
    );
  }

  return [
    { repoPath: repo1, owner: "Maya Lin", activeAgent: "Claude Code (MCP)" },
    { repoPath: repo2, owner: "Devon Brooks", activeAgent: "Codex (MCP)" },
  ];
}

async function connectSingleLocalRepo(
  repoPath: string,
  opts: { owner?: string; activeAgent?: string; serverUrl: string }
): Promise<{ node: DomainNode; installedFiles: string[] }> {
  const resolved = path.resolve(repoPath);
  const snapshot = scanLocalRepository(resolved, {
    owner: opts.owner,
    activeAgent: opts.activeAgent,
  });
  snapshot.repoPath = resolved;

  const globalContext = getGlobalContext();
  const existingNodes = listDomainNodes();

  let nodeId = slugifyRepoName(snapshot.repoName);
  let existingSelf = getDomainNode(nodeId);
  if (existingSelf && existingSelf.dataSource === "seeded") {
    nodeId = `${nodeId}-local`;
    existingSelf = getDomainNode(nodeId);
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

  const exposedContracts = Array.from(
    new Set([
      ...(existingSelf?.exposedContracts || []),
      ...result.exposedContracts,
    ])
  ).slice(0, 12);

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

  const relatedMessages = listPeerMessages(60).filter(
    (m) =>
      m.toNodeId === node.id ||
      m.fromNodeId === node.id ||
      m.toNodeId === "all"
  );
  const localContextMarkdown = buildLocalContextMarkdown(
    node,
    globalContext,
    otherNodes,
    relatedMessages
  );

  const installedFiles = wireLocalRepoMcpAndSkill(resolved, {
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

  runInTransaction(() => {
    upsertDomainNode(node);
    saveChatMessage({
      id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
      spaceId: "space-checkout",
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
      body: `${existingSelf ? "Rescanned" : "Connected real local repo"} **${node.name}** (\`${resolved}\`, branch \`${snapshot.branch}\`) — wrote \`.mcp.json\` & Baton Skill, extracted ${exposedContracts.length} contract(s), synced to **PM Rules v${globalContext.contextVersion}**.`,
      mentions: [],
      mcpTool: "baton_init",
      createdAt: now,
    });
    addActivityEvent({
      id: `evt-${crypto.randomBytes(4).toString("hex")}`,
      type: "onboard",
      title: `${node.name} connected from local disk (${resolved})`,
      detail: `Wrote ${installedFiles.join(", ")} and synced Rules v${globalContext.contextVersion}. (${traceLabel})`,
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
    let body: {
      repoPath?: unknown;
      owner?: unknown;
      activeAgent?: unknown;
      createDemo?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const origin =
      req.headers.get("origin") ||
      `http://${req.headers.get("host") || "localhost:3000"}`;

    if (body?.createDemo) {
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

    const res = await connectSingleLocalRepo(body.repoPath.trim(), {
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
    const message =
      err instanceof Error ? err.message : "Failed to connect local repository";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
