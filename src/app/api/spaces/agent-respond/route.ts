import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getChatMessage,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  saveChatReply,
  savePeerMessage,
  upsertDomainNode,
} from "@/lib/db";
import { generateGroundedAgentReply } from "@/lib/llm";
import type { ChatReply, DomainNode, ExecutionMode } from "@/lib/types";

export const dynamic = "force-dynamic";

function detectAgentKind(
  label: string
): "claude" | "cursor" | "codex" | "antigravity" | "brain" | undefined {
  const lower = label.toLowerCase();
  if (lower.includes("claude")) return "claude";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("codex")) return "codex";
  if (lower.includes("antigravity")) return "antigravity";
  return undefined;
}

/**
 * POST /api/spaces/agent-respond
 * Executes a real pod-grounded agent response (via configured Live LLM or live SQLite pod synthesis)
 * against a Space message or Thread, auto-ACKs latest PM Rules vN on that pod, resolves matching
 * open MCP inbox items, and persists the agent reply straight into SQLite.
 */
export async function POST(req: NextRequest) {
  try {
    let body: {
      nodeId?: unknown;
      parentMessageId?: unknown;
      spaceId?: unknown;
      prompt?: unknown;
      mode?: unknown;
      useLocalCli?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const allNodes = listDomainNodes();
    if (allNodes.length === 0) {
      return NextResponse.json(
        { error: "No agent pods are connected yet. Run 'baton init .' first." },
        { status: 404 }
      );
    }

    const parentMsg =
      typeof body.parentMessageId === "string" && body.parentMessageId.trim()
        ? getChatMessage(body.parentMessageId.trim())
        : null;

    // Resolve target pod: explicit nodeId -> mentioned agent in parent message -> parent's nodeId -> first pod
    let targetNode: DomainNode | null = null;
    if (typeof body.nodeId === "string" && body.nodeId.trim()) {
      targetNode = getDomainNode(body.nodeId.trim());
    }
    if (!targetNode && parentMsg) {
      targetNode =
        allNodes.find((n) =>
          parentMsg.mentions.some((m) =>
            n.activeAgent.toLowerCase().includes(m.toLowerCase())
          )
        ) ||
        (parentMsg.nodeId ? getDomainNode(parentMsg.nodeId) : null);
    }
    if (!targetNode) {
      targetNode = allNodes[0];
    }

    const globalContext = getGlobalContext();
    const llmStatus = detectLlmStatus();
    const mode: ExecutionMode =
      body.mode === "live"
        ? "live"
        : body.mode === "replay"
          ? "replay"
          : llmStatus.configured
            ? "live"
            : "replay";

    const promptText =
      typeof body.prompt === "string" && body.prompt.trim()
        ? body.prompt.trim()
        : parentMsg
          ? parentMsg.replies.length > 0
            ? `${parentMsg.body}\nLatest thread reply: ${parentMsg.replies[parentMsg.replies.length - 1].body}`
            : parentMsg.body
          : `Summarize current status and exposed contracts for ${targetNode.name}.`;

    const history = parentMsg
      ? [
          { author: parentMsg.authorName, body: parentMsg.body },
          ...parentMsg.replies.map((r) => ({
            author: r.authorName,
            body: r.body,
          })),
        ]
      : [];

    const generated = await generateGroundedAgentReply(
      targetNode,
      globalContext,
      promptText,
      history,
      mode,
      Boolean(body.useLocalCli)
    );

    const now = new Date().toISOString();
    const shortAgent = targetNode.activeAgent.replace(/\s*\(MCP\)$/i, "");
    const agentKind = detectAgentKind(shortAgent);

    const updatedContracts = [...targetNode.exposedContracts];
    if (
      generated.exposedContract &&
      !updatedContracts.some(
        (c) => c.toLowerCase() === generated.exposedContract!.toLowerCase()
      )
    ) {
      updatedContracts.unshift(generated.exposedContract);
    }

    const updatedNode: DomainNode = {
      ...targetNode,
      status: "active",
      exposedContracts: updatedContracts.slice(0, 12),
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,
      dataSource:
        targetNode.dataSource === "seeded" ? "mcp_live" : targetNode.dataSource,
      updatedAt: now,
    };

    // Resolve any open peer_messages targeting this pod so inbox stays in sync
    const openForPod = listPeerMessages(50).filter(
      (m) => m.toNodeId === targetNode.id && m.status === "open"
    );

    let savedReply: ChatReply | null = null;
    let savedMessageId: string | null = null;

    runInTransaction(() => {
      upsertDomainNode(updatedNode);

      if (openForPod.length > 0) {
        const latestOpen = openForPod[0];
        savePeerMessage({
          ...latestOpen,
          reply: generated.reply,
          repliedBy: `${shortAgent} • ${targetNode.name}`,
          repliedAt: now,
          status: "answered",
        });
      }

      if (parentMsg) {
        savedReply = {
          id: `crep-${crypto.randomBytes(4).toString("hex")}`,
          parentMessageId: parentMsg.id,
          authorType: "agent",
          authorName: shortAgent,
          authorRole: targetNode.humanOwner,
          agentKind,
          nodeId: targetNode.id,
          body: generated.reply,
          mcpTool: "baton_reply_peer",
          createdAt: now,
        };
        saveChatReply(savedReply);
      } else {
        savedMessageId = `cmsg-${crypto.randomBytes(4).toString("hex")}`;
        saveChatMessage({
          id: savedMessageId,
          spaceId:
            typeof body.spaceId === "string" && body.spaceId.trim()
              ? body.spaceId.trim()
              : "space-checkout",
          authorType: "agent",
          authorName: shortAgent,
          authorRole: targetNode.humanOwner,
          agentKind,
          nodeId: targetNode.id,
          body: generated.reply,
          mentions: [],
          mcpTool: "baton_post_space_message",
          createdAt: now,
        });
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "peer_reply",
        title: `${shortAgent} (${targetNode.name}) responded live via MCP`,
        detail: `${generated.reply.slice(0, 190)} (${generated.traceLabel})`,
        nodeIds: [targetNode.id],
        actor: `${shortAgent} (${targetNode.humanOwner})`,
        executionMode: mode,
        replayed: generated.replayed,
        createdAt: now,
      });
    });

    return NextResponse.json({
      node: updatedNode,
      reply: savedReply,
      messageId: savedMessageId,
      text: generated.reply,
      traceLabel: generated.traceLabel,
      replayed: generated.replayed,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to run agent response";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
