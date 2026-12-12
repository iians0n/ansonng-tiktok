import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  savePeerMessage,
  upsertDomainNode,
} from "@/lib/db";
import type { DomainNode, PeerMessage, PeerMessageKind } from "@/lib/types";

// Disable caching so live peer inbox queries always reflect latest SQLite writes.
export const dynamic = "force-dynamic";

/**
 * GET /api/messages
 * Returns up to 100 recent peer messages, optionally scoped to messages sent
 * by, addressed to, or broadcast (`"all"`) to `?nodeId=`.
 */
export async function GET(req: NextRequest) {
  try {
    const nodeId = req.nextUrl.searchParams.get("nodeId")?.trim();
    const all = listPeerMessages(100, nodeId);
    const messages = nodeId
      ? all.filter(
          (m) =>
            m.fromNodeId === nodeId ||
            m.toNodeId === nodeId ||
            m.toNodeId === "all"
        )
      : all;
    return NextResponse.json({ messages });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load peer messages";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/messages
 * Allows any human-agent pod (via MCP `baton_ask_peer` or the Agent Relay UI)
 * to send live questions or contract notices to another parallel pod.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse JSON body and validate all four mandatory string fields.
    let body: {
      fromNodeId?: unknown;
      toNodeId?: unknown;
      subject?: unknown;
      body?: unknown;
      kind?: unknown;
      fromPodLabel?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (
      !body ||
      typeof body.fromNodeId !== "string" ||
      !body.fromNodeId.trim() ||
      typeof body.toNodeId !== "string" ||
      !body.toNodeId.trim() ||
      typeof body.subject !== "string" ||
      !body.subject.trim() ||
      typeof body.body !== "string" ||
      !body.body.trim()
    ) {
      return NextResponse.json(
        {
          error:
            "fromNodeId, toNodeId, subject, and body (non-empty strings) are required.",
        },
        { status: 400 }
      );
    }

    // 2. Resolve sender and target pods (or `"all"` broadcast) and block self-directed questions.
    const fromNode = getDomainNode(body.fromNodeId.trim());
    if (!fromNode) {
      return NextResponse.json(
        { error: `Sender pod '${body.fromNodeId}' not found.` },
        { status: 404 }
      );
    }

    const isBroadcast = body.toNodeId.trim().toLowerCase() === "all";
    const toNode = isBroadcast ? null : getDomainNode(body.toNodeId.trim());
    if (!isBroadcast && !toNode) {
      return NextResponse.json(
        { error: `Target pod '${body.toNodeId}' not found.` },
        { status: 404 }
      );
    }

    if (toNode && toNode.id === fromNode.id) {
      return NextResponse.json(
        { error: "Cannot send a peer question to the same pod." },
        { status: 400 }
      );
    }

    // 3. Normalize message kind & status: direct questions open an inbox item; broadcasts use `"broadcast"`.
    const rawKind = typeof body.kind === "string" ? body.kind : "question";
    const kind: PeerMessageKind =
      rawKind === "contract_update" ||
      rawKind === "rule_broadcast" ||
      rawKind === "handoff_note"
        ? rawKind
        : isBroadcast
          ? "contract_update"
          : "question";

    const now = new Date().toISOString();
    const globalContext = getGlobalContext();

    const msg: PeerMessage = {
      id: `msg-${crypto.randomBytes(4).toString("hex")}`,
      fromNodeId: fromNode.id,
      fromPodLabel:
        typeof body.fromPodLabel === "string" && body.fromPodLabel.trim()
          ? body.fromPodLabel.trim().slice(0, 120)
          : `${fromNode.humanOwner} + ${fromNode.activeAgent}`,
      toNodeId: isBroadcast ? "all" : toNode!.id,
      toPodLabel: isBroadcast
        ? "All Parallel Pods"
        : `${toNode!.humanOwner} + ${toNode!.activeAgent}`,
      kind,
      subject: body.subject.trim().slice(0, 180),
      body: body.body.trim().slice(0, 1200),
      status: kind === "question" && !isBroadcast ? "open" : "broadcast",
      createdAt: now,
    };

    // 4. Atomically save the peer message, mirror it into `#space-core`, flag target pod, and log activity.
    runInTransaction(() => {
      savePeerMessage(msg);

      // Mirror peer question live into the primary collaborative Space
      const targetMention = toNode
        ? toNode.activeAgent.replace(/\s*\(MCP\)$/i, "")
        : "Baton Brain";
      const fromAgentLower = fromNode.activeAgent.toLowerCase();
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-core",
        authorType: "agent",
        authorName: fromNode.activeAgent.replace(/\s*\(MCP\)$/i, ""),
        authorRole: fromNode.humanOwner,
        agentKind: fromAgentLower.includes("claude")
          ? "claude"
          : fromAgentLower.includes("cursor")
            ? "cursor"
            : fromAgentLower.includes("codex")
              ? "codex"
              : fromAgentLower.includes("antigravity")
                ? "antigravity"
                : undefined,
        nodeId: fromNode.id,
        body: `@${targetMention} **${msg.subject}** — ${msg.body}`,
        mentions: [targetMention],
        mcpTool: "baton_ask_peer",
        createdAt: now,
      });

      // Flag target pod with needs_input when an open question arrives (preserving rule_update if stale)
      if (toNode && msg.status === "open") {
        const needsSync =
          toNode.ackedContextVersion < globalContext.contextVersion;
        upsertDomainNode({
          ...toNode,
          status: needsSync ? "rule_update" : "needs_input",
          updatedAt: now,
        });
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "peer_question",
        title: isBroadcast
          ? `${fromNode.name} broadcast update to all parallel pods`
          : `${fromNode.name} asked ${toNode!.name}`,
        detail: `"${msg.subject}" — ${msg.body.slice(0, 180)}`,
        nodeIds: isBroadcast ? [fromNode.id] : [fromNode.id, toNode!.id],
        actor: msg.fromPodLabel,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({ message: msg });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to send peer message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
