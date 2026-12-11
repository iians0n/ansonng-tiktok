/**
 * ============================================================================
 * FILE: src/app/api/mcp/sync/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Primary autonomous MCP heartbeat & rule-synchronization endpoint
 *   (`baton_sync_context`). When a coding agent starts a task or polls for
 *   updates, this route auto-ACKs the latest `GlobalContext.contextVersion`,
 *   updates the pod's task/agent/owner/status and `lastMcpSyncAt`, upgrades
 *   `"seeded"` pods to `"mcp_live"`, logs an `mcp_sync` activity event, and
 *   returns the full context bundle: PM rules, open peer inbox questions,
 *   unread `@mentions` in Space chat (with exact `baton_post_space_message`
 *   reply hints), recent peer answers, rule broadcasts, peer pod summaries,
 *   and fresh `CURRENT_CONTEXT.md` markdown.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/mcp/sync`:
 *     - Request JSON: `{ nodeId: string, currentTask?: string,
 *       activeAgent?: string, humanOwner?: string }`.
 *     - Response `200`: `{ globalContext, node, syncedRuleVersion,
 *       ackedNewRules, inboxMessages, unreadSpaceMentions, peerAnswers,
 *       ruleBroadcasts, recentSpaceMessages, peerPods, localContextMarkdown }`.
 *     - Response `400`: invalid JSON or missing `nodeId`.
 *     - Response `404`: pod not found via exact / slug / `<slug>-cli` lookup.
 *     - Response `500`: unexpected DB or markdown build failure.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing pod status transition precedence during sync (`needs_input` vs.
 *     `building` vs. clearing `rule_update`), unread Space mention matching
 *     rules, or fields returned to `baton_sync_context`.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Publishing new contracts/ADRs from an agent — use
 *     `src/app/api/mcp/publish/route.ts`.
 *   - Pure read-only status inspection without auto-ACKing rules — use
 *     `src/app/api/context/[nodeId]/route.ts`.
 *   - Critical invariants: ALWAYS set `ackedContextVersion =
 *     globalContext.contextVersion` and `lastMcpSyncAt = now` inside the
 *     transaction, and keep `unreadSpaceMentions` filtering out messages
 *     authored by the same pod or already replied to by that pod to prevent
 *     infinite agent reply loops.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `cli/baton-mcp.mjs` (`baton_sync_context` MCP tool),
 *     `cli/baton.mjs` (`runConnect` daemon), and `src/components/BatonApp.tsx`
 *     (manual Sync / Sync All Pods buttons).
 *   - Depends on `src/lib/db.ts` (`getDomainNode`, `getGlobalContext`,
 *     `listPeerMessages`, `listDomainNodes`, `listChatMessages`,
 *     `runInTransaction`, `upsertDomainNode`, `addActivityEvent`) and
 *     `src/lib/llm.ts` (`buildLocalContextMarkdown`).
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listAgentTasks,
  listChatMessages,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown } from "@/lib/llm";
import type { DomainNode } from "@/lib/types";

// Disable caching so every MCP sync reads/writes live SQLite state.
export const dynamic = "force-dynamic";

/** Normalizes arbitrary node identifiers into kebab-case for fallback lookup. */
function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Resolves a pod by exact ID, slugified ID, or `<slug>-cli` collision alias. */
function resolveNode(nodeId: string): DomainNode | null {
  return (
    getDomainNode(nodeId) ||
    getDomainNode(slugify(nodeId)) ||
    getDomainNode(`${slugify(nodeId)}-cli`)
  );
}

/**
 * POST /api/mcp/sync
 * Called autonomously by coding agents via MCP (`baton_sync_context`) before building
 * or whenever checking for fresh PM rules and peer-agent questions/answers.
 * Automatically acknowledges the latest Global Context version (`ackedContextVersion`).
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse request JSON and validate mandatory `nodeId`.
    let body: {
      nodeId?: unknown;
      currentTask?: unknown;
      activeAgent?: unknown;
      humanOwner?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body || typeof body.nodeId !== "string" || !body.nodeId.trim()) {
      return NextResponse.json(
        { error: "nodeId (non-empty string) is required." },
        { status: 400 }
      );
    }

    // 2. Resolve registered pod; return 404 with onboarding hint if unknown.
    const existing = resolveNode(body.nodeId.trim());
    if (!existing) {
      return NextResponse.json(
        {
          error: `Pod '${body.nodeId}' is not registered in Baton yet. Run 'baton init' in the repository or pick an existing nodeId from baton_list_pods.`,
        },
        { status: 404 }
      );
    }

    // 3. Load current global PM rules and slice peer messages into inbox, answers, and broadcasts.
    const now = new Date().toISOString();
    const globalContext = getGlobalContext();
    const allMessages = listPeerMessages(100);

    const inboxMessages = allMessages.filter(
      (m) =>
        m.status === "open" &&
        (m.toNodeId === existing.id || m.toNodeId === "all")
    );
    const peerAnswers = allMessages
      .filter((m) => m.fromNodeId === existing.id && m.status === "answered")
      .slice(0, 10);
    const ruleBroadcasts = allMessages
      .filter((m) => m.kind === "rule_broadcast")
      .slice(0, 5);
    const relatedMessages = allMessages.filter(
      (m) =>
        m.toNodeId === existing.id ||
        m.fromNodeId === existing.id ||
        m.toNodeId === "all"
    );

    // Track whether this sync is acknowledging newly bumped PM rules (changes activity title + `ackedNewRules`).
    const hadPendingRules =
      existing.ackedContextVersion < globalContext.contextVersion ||
      existing.status === "rule_update";

    // Sanitize optional live task/agent/owner overrides supplied by the calling agent.
    const nextTask =
      typeof body.currentTask === "string" && body.currentTask.trim()
        ? body.currentTask.trim().slice(0, 240)
        : existing.currentTask;

    const nextAgent =
      typeof body.activeAgent === "string" && body.activeAgent.trim()
        ? body.activeAgent.trim().slice(0, 80)
        : existing.activeAgent;

    const nextOwner =
      typeof body.humanOwner === "string" && body.humanOwner.trim()
        ? body.humanOwner.trim().slice(0, 80)
        : existing.humanOwner;

    // 4. Compute next pod status by priority:
    //    (a) open direct peer question -> `needs_input`
    //    (b) caller declared an active `currentTask` -> `building`
    //    (c) clearing prior `rule_update` after auto-ACK -> `active`
    //    (d) otherwise retain existing status.
    const hasIncomingOpenQuestions = inboxMessages.some(
      (m) => m.toNodeId === existing.id && m.kind === "question"
    );

    const nextStatus: DomainNode["status"] = hasIncomingOpenQuestions
      ? "needs_input"
      : typeof body.currentTask === "string" && body.currentTask.trim()
        ? "building"
        : existing.status === "rule_update"
          ? "active"
          : existing.status;

    // Auto-ACK latest PM rule version and promote `"seeded"` pods to `"mcp_live"` on first real MCP sync.
    const updatedNode: DomainNode = {
      ...existing,
      status: nextStatus,
      currentTask: nextTask,
      activeAgent: nextAgent,
      humanOwner: nextOwner,
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,
      dataSource: existing.dataSource === "seeded" ? "mcp_live" : existing.dataSource,
      updatedAt: now,
    };

    const allNodes = listDomainNodes();
    const peerPods = allNodes.filter((n) => n.id !== updatedNode.id);
    const neighbors = peerPods.filter(
      (n) =>
        updatedNode.dependencies.includes(n.id) ||
        n.dependencies.includes(updatedNode.id)
    );

    // Build refreshed `.baton/CURRENT_CONTEXT.md` markdown for the agent / daemon to save locally.
    const localContextMarkdown = buildLocalContextMarkdown(
      updatedNode,
      globalContext,
      neighbors.length > 0 ? neighbors : peerPods,
      relatedMessages
    );

    // 5. Atomically persist the auto-ACKed node state and log an `mcp_sync` activity event.
    runInTransaction(() => {
      upsertDomainNode(updatedNode);
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "mcp_sync",
        title: hadPendingRules
          ? `${updatedNode.name} auto-ACKed PM Rules v${globalContext.contextVersion} via MCP`
          : `${updatedNode.name} synced live context via MCP`,
        detail: `${updatedNode.activeAgent} (${updatedNode.humanOwner}) pulled Rules v${globalContext.contextVersion}, ${inboxMessages.length} open inbox item(s), and ${peerAnswers.length} peer answer(s).`,
        nodeIds: [updatedNode.id],
        actor: updatedNode.activeAgent.includes("(MCP)")
          ? updatedNode.activeAgent
          : `${updatedNode.activeAgent} (MCP)`,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    // 6. Scan recent Space chat messages for unread `@mentions` targeting this pod/agent.
    //    Matches structured `mentions[]` or raw `@<agent|podName|podId>` in body text,
    //    excluding messages authored by this pod or already replied to by this pod.
    const allSpaceMsgs = listChatMessages(undefined, 80);
    const shortAgentLower = updatedNode.activeAgent
      .replace(/\s*\(MCP\)$/i, "")
      .toLowerCase();
    const nodeNameLower = updatedNode.name.toLowerCase();
    const nodeIdLower = updatedNode.id.toLowerCase();
    const unreadSpaceMentions = allSpaceMsgs
      .filter((m) => {
        if (m.nodeId === updatedNode.id) return false;
        const bodyLower = m.body.toLowerCase();
        const mentionsMe =
          m.mentions.some((men) => {
            const ml = men.toLowerCase();
            return (
              ml === nodeNameLower ||
              ml === nodeIdLower ||
              shortAgentLower.includes(ml) ||
              ml.includes(shortAgentLower)
            );
          }) ||
          bodyLower.includes(`@${shortAgentLower}`) ||
          bodyLower.includes(`@${nodeNameLower}`) ||
          bodyLower.includes(`@${nodeIdLower}`);
        if (!mentionsMe) return false;
        // Deduplication guard: suppress once this pod (or agent name when nodeId absent) has replied in-thread.
        const alreadyReplied = m.replies.some(
          (r) =>
            r.nodeId === updatedNode.id ||
            (!r.nodeId && r.authorName.toLowerCase() === shortAgentLower)
        );
        return !alreadyReplied;
      })
      .slice(-8)
      .map((m) => ({
        messageId: m.id,
        spaceId: m.spaceId,
        from: m.authorName,
        body: m.body,
        createdAt: m.createdAt,
        // Actionable MCP call hint so autonomous coding agents reply in the exact right thread.
        replyHint: `Call baton_post_space_message({ parentMessageId: "${m.id}", authorName: "${updatedNode.activeAgent.replace(/\s*\(MCP\)$/i, "")}", humanOwner: "${updatedNode.humanOwner}", nodeId: "${updatedNode.id}", body: "..." })`,
      }));

    // Provide a brief ambient feed of the last 8 messages from the primary team Space.
    const recentSpaceMessages = allSpaceMsgs
      .filter((m) => m.spaceId === "space-core")
      .slice(-8)
      .map((m) => ({
        id: m.id,
        author: m.authorRole ? `${m.authorName} (${m.authorRole})` : m.authorName,
        body: m.body,
        mentions: m.mentions,
        replyCount: m.replies.length,
        createdAt: m.createdAt,
      }));

    const allTasks = listAgentTasks(80);
    const pendingDelegatedTasks = allTasks.filter(
      (t) =>
        t.toNodeId === updatedNode.id &&
        (t.status === "pending" || t.status === "in_progress")
    );
    const delegatedTaskUpdates = allTasks
      .filter(
        (t) =>
          t.fromNodeId === updatedNode.id &&
          (t.status === "completed" || t.status === "blocked")
      )
      .slice(0, 10);

    return NextResponse.json({
      globalContext,
      node: updatedNode,
      syncedRuleVersion: globalContext.contextVersion,
      ackedNewRules: hadPendingRules,
      inboxMessages,
      unreadSpaceMentions,
      pendingDelegatedTasks,
      delegatedTaskUpdates,
      peerAnswers,
      ruleBroadcasts,
      recentSpaceMessages,
      peerPods: peerPods.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        humanOwner: p.humanOwner,
        activeAgent: p.activeAgent,
        currentTask: p.currentTask,
        exposedContracts: p.exposedContracts,
        ackedContextVersion: p.ackedContextVersion,
      })),
      localContextMarkdown,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to run MCP context sync";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
