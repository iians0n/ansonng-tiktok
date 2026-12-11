/**
 * ============================================================================
 * FILE: src/app/api/onboard/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   CLI onboarding ingestion endpoint (`baton init`). Accepts a sanitized
 *   `IntentSnapshot` collected from a developer's local repository, synthesizes
 *   an architectural summary, ADRs, exposed contracts, ruled-out approaches,
 *   and cross-pod dependencies (via Live LLM or deterministic replay), then
 *   non-destructively merges and persists the resulting `DomainNode` in SQLite,
 *   announces the connection in `#space-checkout`, logs an `onboard` activity
 *   event, and returns rendered `.baton/CURRENT_CONTEXT.md` markdown.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/onboard`:
 *     - Request JSON (`<= 256KB`): `IntentSnapshot`-shaped payload requiring
 *       non-empty `repoName`, plus optional `repoPath`, `owner`, `branch`,
 *       `directoryTree` (max 200), `manifests`, `docs` (max 20),
 *       `intentComments` (max 50), `recentCommits` (max 20), `capturedAt`,
 *       `activeAgent`, and `mode` (`"live" | "replay"`).
 *     - Response `200`: `{ node, localContextMarkdown, executionMode, replayed, traceLabel }`
 *     - Response `413`: payload exceeds `MAX_ONBOARD_BODY_BYTES` (256KB).
 *     - Response `400`: invalid JSON, missing `repoName`, or `"live"` requested
 *       when no LLM API key is configured (`LIVE_API_NOT_CONFIGURED`).
 *     - Response `500`: unexpected synthesis or DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adjusting snapshot payload size caps, field sanitization limits, or
 *     non-destructive ADR / contract / ruled-out merge rules on re-sync.
 *   - Changing the onboarding Space chat announcement or `onboard` event format.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Local disk scanning and `.mcp.json` / `SKILL.md` file installation from
 *     the Web UI — that lives in `src/app/api/repos/connect/route.ts` and
 *     `src/lib/repo-reader.ts`.
 *   - LLM prompt construction or deterministic replay synthesis — edit
 *     `synthesizeOnboardSnapshot` and `buildLocalContextMarkdown` in
 *     `src/lib/llm.ts`.
 *   - Security / integrity invariants: NEVER remove the 256KB body cap, the
 *     `-cli` slug collision guard protecting `"seeded"` nodes, or the
 *     non-destructive merge that preserves superseded/versioned ADRs on re-init.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `cli/baton.mjs` (`runInit` during `baton init`).
 *   - Depends on `src/lib/db.ts` (`getDomainNode`, `getGlobalContext`,
 *     `listDomainNodes`, `listPeerMessages`, `detectLlmStatus`,
 *     `runInTransaction`, `upsertDomainNode`, `saveChatMessage`,
 *     `addActivityEvent`) and `src/lib/llm.ts` (`synthesizeOnboardSnapshot`,
 *     `buildLocalContextMarkdown`).
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown, synthesizeOnboardSnapshot } from "@/lib/llm";
import type {
  ADR,
  DomainNode,
  ExecutionMode,
  IntentSnapshot,
  RuledOutItem,
} from "@/lib/types";

// Never statically cache onboarding mutations.
export const dynamic = "force-dynamic";

// Hard payload ceiling to prevent huge repo snapshots from exhausting memory or LLM context.
const MAX_ONBOARD_BODY_BYTES = 256 * 1024; // 256KB safety cap

/**
 * Normalizes a repository name into a URL/DB-safe kebab-case node ID, falling
 * back to a random hex suffix when the name contains no ASCII alphanumerics.
 */
function slugifyRepoName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `repo-${crypto.randomBytes(3).toString("hex")}`;
}

/** Runtime type guard for non-null, non-array plain JSON objects. */
function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

/**
 * POST /api/onboard
 * Validates and sanitizes an uploaded `IntentSnapshot`, synthesizes pod
 * metadata, merges it non-destructively into SQLite, and returns fresh local
 * context markdown for `.baton/CURRENT_CONTEXT.md`.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Read raw body first so we can enforce the 256KB byte-length cap before JSON.parse.
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_ONBOARD_BODY_BYTES) {
      return NextResponse.json(
        { error: "IntentSnapshot payload exceeds 256KB limit." },
        { status: 413 }
      );
    }

    // 2. Parse JSON and verify the single mandatory field (`repoName`).
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (
      !isPlainRecord(parsed) ||
      typeof parsed.repoName !== "string" ||
      !parsed.repoName.trim()
    ) {
      return NextResponse.json(
        {
          error:
            "Invalid IntentSnapshot: repoName (non-empty string) is required.",
        },
        { status: 400 }
      );
    }

    // 3. Resolve execution mode: honor explicit "live"/"replay", otherwise auto-select based on API key presence.
    const llmStatus = detectLlmStatus();
    const requestedMode: ExecutionMode =
      parsed.mode === "live"
        ? "live"
        : parsed.mode === "replay"
          ? "replay"
          : llmStatus.configured
            ? "live"
            : "replay";

    // 4. Sanitize and bound all optional IntentSnapshot collections to keep DB rows and prompts compact.
    const manifests: Record<string, string> = {};
    if (isPlainRecord(parsed.manifests)) {
      for (const [k, v] of Object.entries(parsed.manifests)) {
        if (typeof v === "string") manifests[k] = v;
      }
    }

    const docs = Array.isArray(parsed.docs)
      ? parsed.docs
          .filter(
            (d): d is { filename: string; content: string } =>
              isPlainRecord(d) &&
              typeof d.filename === "string" &&
              typeof d.content === "string"
          )
          .slice(0, 20)
      : [];

    const intentComments = Array.isArray(parsed.intentComments)
      ? parsed.intentComments
          .filter(
            (
              c
            ): c is {
              file: string;
              line: number;
              tag: string;
              text: string;
            } =>
              isPlainRecord(c) &&
              typeof c.file === "string" &&
              typeof c.line === "number" &&
              typeof c.tag === "string" &&
              typeof c.text === "string"
          )
          .slice(0, 50)
      : [];

    const recentCommits = Array.isArray(parsed.recentCommits)
      ? parsed.recentCommits
          .filter(
            (c): c is { hash: string; message: string; date: string } =>
              isPlainRecord(c) &&
              typeof c.hash === "string" &&
              typeof c.message === "string" &&
              typeof c.date === "string"
          )
          .slice(0, 20)
      : [];

    const directoryTree = Array.isArray(parsed.directoryTree)
      ? parsed.directoryTree
          .filter((p): p is string => typeof p === "string")
          .slice(0, 200)
      : [];

    // Assemble canonical sanitized IntentSnapshot with sensible fallbacks for optional metadata.
    const snapshot: IntentSnapshot = {
      repoName: parsed.repoName.trim().slice(0, 120),
      repoPath:
        typeof parsed.repoPath === "string" && parsed.repoPath.trim()
          ? parsed.repoPath.trim().slice(0, 400)
          : undefined,
      owner:
        typeof parsed.owner === "string" && parsed.owner.trim()
          ? parsed.owner.trim().slice(0, 80)
          : "Local Engineer",
      branch:
        typeof parsed.branch === "string" && parsed.branch.trim()
          ? parsed.branch.trim().slice(0, 80)
          : "main",
      directoryTree,
      manifests,
      docs,
      intentComments,
      recentCommits,
      capturedAt:
        typeof parsed.capturedAt === "string" && parsed.capturedAt
          ? parsed.capturedAt
          : new Date().toISOString(),
      activeAgent:
        typeof parsed.activeAgent === "string" && parsed.activeAgent.trim()
          ? parsed.activeAgent.trim().slice(0, 80)
          : "Claude Code (MCP)",
    };

    const globalContext = getGlobalContext();
    const existingNodes = listDomainNodes();

    // 5. Resolve target nodeId: avoid clobbering a seeded baseline service if a local repo shares its slug.
    let nodeId = slugifyRepoName(snapshot.repoName);
    let existingSelf = getDomainNode(nodeId);
    if (existingSelf && existingSelf.dataSource === "seeded") {
      nodeId = `${nodeId}-cli`;
      existingSelf = getDomainNode(nodeId);
    }

    const otherNodes = existingNodes.filter((n) => n.id !== nodeId);

    // 6. Synthesize domain summary, contracts, ADRs, ruled-out dead ends, and peer dependencies.
    const { result, replayed, traceLabel } = await synthesizeOnboardSnapshot(
      snapshot,
      globalContext,
      otherNodes,
      requestedMode
    );

    const now = new Date().toISOString();

    // 7. Non-destructive merge of existing ADRs, exposedContracts, and ruledOut items:
    //    Keep all superseded ADRs and manually/MCP-evolved (version > 1) ADRs intact across re-syncs.
    const preservedAdrs: ADR[] = existingSelf
      ? existingSelf.adrs.filter(
          (a) => a.status === "superseded" || a.version > 1
        )
      : [];
    const preservedTitleSet = new Set(
      preservedAdrs.map((a) => a.title.toLowerCase())
    );

    // Refresh or create active v1 ADRs whose titles aren't already preserved, reusing prior IDs when matched.
    const freshAdrs: ADR[] = result.inferredADRs
      .filter((a) => !preservedTitleSet.has(a.title.toLowerCase()))
      .map((a, idx) => {
        const prior = existingSelf?.adrs.find(
          (prev) =>
            prev.status === "active" &&
            prev.title.toLowerCase() === a.title.toLowerCase()
        );
        return {
          id:
            prior?.id ||
            `adr-${nodeId}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
          title: a.title,
          decision: a.decision,
          rationale: a.rationale,
          constraints: Array.isArray(a.constraints) ? a.constraints : [],
          status: "active",
          version: prior?.version || a.version || 1,
          updatedAt: now,
        };
      });

    const adrs: ADR[] = [...preservedAdrs, ...freshAdrs];

    // Deduplicate and cap exposed contracts at 12, retaining previously published contracts.
    const exposedContracts = Array.from(
      new Set([
        ...(existingSelf?.exposedContracts || []),
        ...result.exposedContracts,
      ])
    ).slice(0, 12);

    // Append newly inferred dead ends without duplicating previously logged ruled-out approaches.
    const ruledOut: RuledOutItem[] = [
      ...(existingSelf?.ruledOut || []),
      ...result.inferredRuledOut
        .filter(
          (item) =>
            !(existingSelf?.ruledOut || []).some(
              (prev) =>
                prev.approach.toLowerCase() === item.approach.toLowerCase()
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

    const dependencies = Array.from(
      new Set([...(existingSelf?.dependencies || []), ...result.dependencies])
    );

    // Auto-ACK the current GlobalContext version and mark dataSource as "real_cli".
    const node: DomainNode = {
      id: nodeId,
      name: result.name,
      summary: result.summary,
      status: "active",
      humanOwner: snapshot.owner,
      activeAgent: snapshot.activeAgent || "Claude Code (MCP)",
      repoPath: snapshot.repoPath || existingSelf?.repoPath,
      currentTask: existingSelf?.currentTask || result.currentTask,
      exposedContracts,
      ownedFiles: result.ownedFiles,
      dependencies,
      adrs,
      ruledOut,
      latestSnapshot: snapshot,
      dataSource: "real_cli",
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,
      createdAt: existingSelf?.createdAt || now,
      updatedAt: now,
    };

    // 8. Compile `.baton/CURRENT_CONTEXT.md` scoped to direct dependency neighbors (or all peers if isolated).
    const allMessages = listPeerMessages(60);
    const relatedMessages = allMessages.filter(
      (m) =>
        m.toNodeId === node.id ||
        m.fromNodeId === node.id ||
        m.toNodeId === "all"
    );
    const neighbors = otherNodes.filter(
      (n) =>
        node.dependencies.includes(n.id) || n.dependencies.includes(node.id)
    );
    const localContextMarkdown = buildLocalContextMarkdown(
      node,
      globalContext,
      neighbors.length > 0 ? neighbors : otherNodes,
      relatedMessages
    );

    // 9. Atomically persist the pod, post a Space join/resync announcement, and append an activity event.
    runInTransaction(() => {
      upsertDomainNode(node);

      // Announce live local repo connection directly into the shared Space chat
      const shortAgent = node.activeAgent.replace(/\s*\(MCP\)$/i, "");
      const lowerAgent = shortAgent.toLowerCase();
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
        body: `${existingSelf ? "Re-synced" : "Connected"} **${node.name}** (\`${snapshot.branch}\`) via \`baton init\` — synced to **PM Rules v${globalContext.contextVersion}** (${exposedContracts.length} contract(s), ${adrs.length} ADR(s)). Ready for live MCP collaboration.`,
        mentions: [],
        mcpTool: "baton_init",
        createdAt: now,
      });

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "onboard",
        title: `${node.name} ${existingSelf ? "re-synced" : "connected"} via baton init (MCP Ready)`,
        detail: `Registered ${node.humanOwner} + ${node.activeAgent} at Rules v${globalContext.contextVersion} (${snapshot.directoryTree.length} paths, ${snapshot.intentComments.length} intent annotations, ${exposedContracts.length} contract(s)). (${traceLabel})`,
        nodeIds: [node.id, ...node.dependencies],
        actor: `${node.humanOwner} (baton init)`,
        executionMode: requestedMode,
        replayed,
        createdAt: now,
      });
    });

    return NextResponse.json({
      node,
      localContextMarkdown,
      executionMode: requestedMode,
      replayed,
      traceLabel,
    });
  } catch (err) {
    // Map missing-API-key sentinel errors to 400 so CLI callers get an actionable configuration error.
    const message = err instanceof Error ? err.message : "Onboard failed";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
