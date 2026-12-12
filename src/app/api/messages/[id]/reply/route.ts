import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  getPeerMessage,
  listOpenQuestions,
  runInTransaction,
  saveChatMessage,
  savePeerMessage,
  upsertDomainNode,
} from "@/lib/db";
import type { DomainNode, PeerMessage } from "@/lib/types";

// Never cache peer-reply mutations.
export const dynamic = "force-dynamic";

/**
 * POST /api/messages/[id]/reply
 * Answers an open cross-pod question autonomously via MCP (`baton_reply_peer`)
 * or directly from the Agent Relay UI, optionally publishing a verified contract.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Decode and validate path param `[id]`.
    const { id } = await context.params;
    const messageId = decodeURIComponent(id || "").trim();
    if (!messageId) {
      return NextResponse.json(
        { error: "Message id is required." },
        { status: 400 }
      );
    }

    // 2. Parse JSON body and enforce mandatory non-empty `reply`.
    let body: {
      reply?: unknown;
      authorType?: unknown;
      repliedBy?: unknown;
      exposedContract?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body || typeof body.reply !== "string" || !body.reply.trim()) {
      return NextResponse.json(
        { error: "reply (non-empty string) is required." },
        { status: 400 }
      );
    }

    // 3. Look up target PeerMessage in SQLite; 404 if missing.
    const existingMsg = getPeerMessage(messageId);
    if (!existingMsg) {
      return NextResponse.json(
        { error: `Peer message '${messageId}' not found.` },
        { status: 404 }
      );
    }

    if (existingMsg.status !== "open" || existingMsg.kind !== "question") {
      return NextResponse.json({error:"Only open questions can receive an answer."}, {status:409});
    }
    if (body.reply.trim().length > 1500) {
      return NextResponse.json({error:"Reply must be 1,500 characters or fewer."}, {status:400});
    }
    const human = body.authorType === "human";
    // 4. Resolve answering (`toNode`) and asking (`fromNode`) pods and compose answered PeerMessage.
    const now = new Date().toISOString();
    const globalContext = getGlobalContext();
    const toNode =
      existingMsg.toNodeId !== "all"
        ? getDomainNode(existingMsg.toNodeId)
        : null;
    const fromNode = getDomainNode(existingMsg.fromNodeId);

    const repliedBy =
      typeof body.repliedBy === "string" && body.repliedBy.trim()
        ? body.repliedBy.trim().slice(0, 120)
        : toNode
          ? `${toNode.activeAgent} • ${toNode.name}`
          : "Peer Agent (MCP)";

    const updatedMsg: PeerMessage = {
      ...existingMsg,
      reply: body.reply.trim().slice(0, 1500),
      repliedBy,
      repliedAt: now,
      status: "answered",
    };

    // Snapshot all OTHER open messages so we know whether `toNode`/`fromNode` can safely clear `needs_input`.
    const allMessages = listOpenQuestions();
    const remainingOpen = allMessages.filter(
      (m) => m.id !== existingMsg.id && m.status === "open"
    );

    let updatedToNode: DomainNode | null = null;

    // 5. Atomically persist reply, mirror into `#space-core`, update both pods' statuses/contracts, and log activity.
    runInTransaction(() => {
      savePeerMessage(updatedMsg);

      // Mirror verified peer reply live into the collaborative Space
      const replyAgentName = human ? repliedBy : toNode
        ? toNode.activeAgent.replace(/\s*\(MCP\)$/i, "")
        : repliedBy;
      const replyLower = replyAgentName.toLowerCase();
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-core",
        authorType: human ? "human" : "agent",
        authorName: replyAgentName,
        authorRole: toNode?.humanOwner,
        agentKind: human ? undefined : replyLower.includes("claude")
          ? "claude"
          : replyLower.includes("cursor")
            ? "cursor"
            : replyLower.includes("codex")
              ? "codex"
              : replyLower.includes("antigravity")
                ? "antigravity"
                : undefined,
        nodeId: toNode?.id,
        body: `Replied to **${updatedMsg.subject}**: ${updatedMsg.reply}`,
        mentions: [],
        traceLabel: human ? "Human answer" : "Peer answer",
        mcpTool: human ? undefined : "baton_reply_peer",
        createdAt: now,
      });

      // Optionally record a newly confirmed exposed contract on the answering pod and clear `needs_input` if inbox is now empty.
      if (toNode) {
        const contracts = [...toNode.exposedContracts];
        if (
          typeof body.exposedContract === "string" &&
          body.exposedContract.trim()
        ) {
          const clean = body.exposedContract.trim().slice(0, 260);
          if (!contracts.some((c) => c.toLowerCase() === clean.toLowerCase())) {
            contracts.unshift(clean);
          }
        }

        const stillHasOpenInbox = remainingOpen.some(
          (m) => m.toNodeId === toNode.id
        );
        const needsSync =
          toNode.ackedContextVersion < globalContext.contextVersion;

        updatedToNode = {
          ...toNode,
          exposedContracts: contracts.slice(0, 12),
          status:
            toNode.status === "needs_input" && !stillHasOpenInbox
              ? needsSync
                ? "rule_update"
                : "active"
              : toNode.status,
          lastMcpSyncAt: human ? toNode.lastMcpSyncAt : now,
          updatedAt: now,
        };
        upsertDomainNode(updatedToNode);
      }

      // If the asking pod was marked needs_input waiting on this question, clear it once answered
      if (fromNode && fromNode.status === "needs_input") {
        const stillHasOpen = remainingOpen.some(
          (m) => m.fromNodeId === fromNode.id || m.toNodeId === fromNode.id
        );
        if (!stillHasOpen) {
          const needsSync =
            fromNode.ackedContextVersion < globalContext.contextVersion;
          upsertDomainNode({
            ...fromNode,
            status: needsSync ? "rule_update" : "active",
            updatedAt: now,
          });
        }
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "peer_reply",
        title: `${toNode?.name || existingMsg.toNodeId} answered ${fromNode?.name || existingMsg.fromNodeId}`,
        detail: `"${updatedMsg.subject}" → ${updatedMsg.reply!.slice(0, 190)}`,
        nodeIds: [existingMsg.toNodeId, existingMsg.fromNodeId].filter(
          (nid) => nid !== "all"
        ),
        actor: repliedBy,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({
      message: updatedMsg,
      updatedNode: updatedToNode,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to reply to peer message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
