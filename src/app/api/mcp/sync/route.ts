import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listAgentTasks, listOpenQuestions, listUnreadMentions,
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
    const existing = getDomainNode(body.nodeId.trim());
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
    const allMessages = listPeerMessages(100, existing.id);
    const inboxMessages = listOpenQuestions(existing.id);
    const peerAnswers = allMessages.filter(m => m.fromNodeId === existing.id && m.status === "answered").slice(0, 10);
    const ruleBroadcasts = allMessages.filter(m => m.kind === "rule_broadcast").slice(0, 5);
    const relatedMessages = [...inboxMessages, ...allMessages.filter(m => m.status !== "open")];
    const assignments = listAgentTasks(-1, { toNodeId: existing.id, activeOnly: true });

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

    // Receipt of a rules version does not change a sample into a connected repository.
    const updatedNode: DomainNode = {
      ...existing,
      status: nextStatus,
      currentTask: nextTask,
      activeAgent: nextAgent,
      humanOwner: nextOwner,
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,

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
      relatedMessages,
      assignments
    );

    // 5. Atomically persist the auto-ACKed node state and log an `mcp_sync` activity event.
    const changed = hadPendingRules || !existing.lastMcpSyncAt || existing.status !== updatedNode.status ||
      existing.currentTask !== nextTask || existing.activeAgent !== nextAgent || existing.humanOwner !== nextOwner;
    runInTransaction(() => {
      upsertDomainNode(updatedNode);
      if (changed) addActivityEvent({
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

    const unreadSpaceMentions = listUnreadMentions(updatedNode).map((m) => ({
        messageId: m.id,
        spaceId: m.spaceId,
        from: m.authorName,
        body: m.body,
        createdAt: m.createdAt,
        // Actionable MCP call hint so autonomous coding agents reply in the exact right thread.
        replyHint: `Call baton_post_space_message({ parentMessageId: "${m.id}", authorName: "${updatedNode.activeAgent.replace(/\s*\(MCP\)$/i, "")}", humanOwner: "${updatedNode.humanOwner}", nodeId: "${updatedNode.id}", body: "..." })`,
      }));

    // Provide a brief ambient feed of the last 8 messages from the primary team Space.
    const recentSpaceMessages = listChatMessages("space-core", 8)
      .map((m) => ({
        id: m.id,
        author: m.authorRole ? `${m.authorName} (${m.authorRole})` : m.authorName,
        body: m.body,
        mentions: m.mentions,
        replyCount: m.replies.length,
        createdAt: m.createdAt,
      }));

    const pendingDelegatedTasks = assignments.filter(t => t.status !== "blocked");
    const delegatedTaskUpdates = listAgentTasks(80, { fromNodeId: updatedNode.id })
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
