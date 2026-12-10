import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listChatMessages,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown } from "@/lib/llm";
import type { DomainNode } from "@/lib/types";

export const dynamic = "force-dynamic";

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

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

    const existing = resolveNode(body.nodeId.trim());
    if (!existing) {
      return NextResponse.json(
        {
          error: `Pod '${body.nodeId}' is not registered in Baton yet. Run 'baton init' in the repository or pick an existing nodeId from baton_list_pods.`,
        },
        { status: 404 }
      );
    }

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

    const hadPendingRules =
      existing.ackedContextVersion < globalContext.contextVersion ||
      existing.status === "rule_update";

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

    const localContextMarkdown = buildLocalContextMarkdown(
      updatedNode,
      globalContext,
      neighbors.length > 0 ? neighbors : peerPods,
      relatedMessages
    );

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
        replyHint: `Call baton_post_space_message({ parentMessageId: "${m.id}", authorName: "${updatedNode.activeAgent.replace(/\s*\(MCP\)$/i, "")}", humanOwner: "${updatedNode.humanOwner}", nodeId: "${updatedNode.id}", body: "..." })`,
      }));

    const recentSpaceMessages = allSpaceMsgs
      .filter((m) => m.spaceId === "space-checkout")
      .slice(-8)
      .map((m) => ({
        id: m.id,
        author: m.authorRole ? `${m.authorName} (${m.authorRole})` : m.authorName,
        body: m.body,
        mentions: m.mentions,
        replyCount: m.replies.length,
        createdAt: m.createdAt,
      }));

    return NextResponse.json({
      globalContext,
      node: updatedNode,
      syncedRuleVersion: globalContext.contextVersion,
      ackedNewRules: hadPendingRules,
      inboxMessages,
      unreadSpaceMentions,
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
