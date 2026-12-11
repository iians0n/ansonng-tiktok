/**
 * ============================================================================
 * FILE: src/app/api/messages/[id]/reply/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Peer question resolution endpoint (`baton_reply_peer`). Marks an open
 *   `PeerMessage` as `"answered"`, mirrors the verified answer into
 *   `#space-checkout`, optionally prepends a newly confirmed `exposedContract`
 *   onto the answering pod, clears `needs_input` status on both the answering
 *   and asking pods once no other open messages remain (reverting to
 *   `rule_update` if their PM rules are stale), and logs a `peer_reply`
 *   activity event inside one atomic SQLite transaction.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/messages/[id]/reply`:
 *     - Path param: `id` (URL-encoded `PeerMessage.id`).
 *     - Request JSON: `{ reply: string, repliedBy?: string,
 *       exposedContract?: string }`.
 *     - Response `200`: `{ message: PeerMessage, updatedNode: DomainNode | null }`.
 *     - Response `400`: empty `id`, invalid JSON, or missing `reply`.
 *     - Response `404`: `PeerMessage` not found.
 *     - Response `500`: unexpected DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing how answering a peer question updates pod statuses, publishes
 *     contracts, or formats the `#space-checkout` mirror message.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Posting a thread reply on a Space `ChatMessage` — use
 *     `src/app/api/spaces/messages/[id]/replies/route.ts`.
 *   - Triggering an LLM-synthesized agent reply from the Web UI — use
 *     `src/app/api/spaces/agent-respond/route.ts`.
 *   - Critical invariant: when clearing `needs_input` on `toNode` or
 *     `fromNode`, ALWAYS check `remainingOpen` and `ackedContextVersion <
 *     globalContext.contextVersion` so a pod with another unanswered question
 *     or un-ACKed PM rule is never prematurely marked `"active"`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `cli/baton-mcp.mjs` (`baton_reply_peer` MCP tool).
 *   - Depends on `src/lib/db.ts` (`getPeerMessage`, `getGlobalContext`,
 *     `getDomainNode`, `listPeerMessages`, `runInTransaction`,
 *     `savePeerMessage`, `saveChatMessage`, `upsertDomainNode`,
 *     `addActivityEvent`).
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  getPeerMessage,
  listPeerMessages,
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
    const allMessages = listPeerMessages(100);
    const remainingOpen = allMessages.filter(
      (m) => m.id !== existingMsg.id && m.status === "open"
    );

    let updatedToNode: DomainNode | null = null;

    // 5. Atomically persist reply, mirror into `#space-checkout`, update both pods' statuses/contracts, and log activity.
    runInTransaction(() => {
      savePeerMessage(updatedMsg);

      // Mirror verified peer reply live into the collaborative Space
      const replyAgentName = toNode
        ? toNode.activeAgent.replace(/\s*\(MCP\)$/i, "")
        : repliedBy;
      const replyLower = replyAgentName.toLowerCase();
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-checkout",
        authorType: "agent",
        authorName: replyAgentName,
        authorRole: toNode?.humanOwner,
        agentKind: replyLower.includes("claude")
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
        mentions: fromNode
          ? [fromNode.activeAgent.replace(/\s*\(MCP\)$/i, "")]
          : [],
        mcpTool: "baton_reply_peer",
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
          lastMcpSyncAt: now,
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
