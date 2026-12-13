import { routeMentions } from "@/lib/pod-routing";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getGlobalContext,
  getChatMessage,
  listChatMessages,
  listDomainNodes,
  listOpenQuestions,
  runInTransaction,
  saveChatMessage,
} from "@/lib/db";
import { savedBrainSummary } from "@/lib/team";
import { generateGroundedBrainReply } from "@/lib/llm";
import type { ChatMessage, DomainNode, ExecutionMode } from "@/lib/types";

// Disable route caching so chat timelines and mention routing always use live DB state.
export const dynamic = "force-dynamic";

/** Infers the avatar/badge `agentKind` from an author label when not explicitly supplied. */
function detectAgentKind(
  label: string
): "claude" | "cursor" | "codex" | "antigravity" | "brain" | undefined {
  const lower = label.toLowerCase();
  if (lower.includes("brain")) return "brain";
  if (lower.includes("claude")) return "claude";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("codex")) return "codex";
  if (lower.includes("antigravity")) return "antigravity";
  return undefined;
}

/**
 * GET /api/spaces/messages[?spaceId=<id>]
 * Lists up to 150 Space chat messages (including nested replies), optionally
 * filtered to a single `spaceId`.
 */
export async function GET(req: NextRequest) {
  try {
    const spaceId = req.nextUrl.searchParams.get("spaceId")?.trim() || undefined;
    const messages = listChatMessages(spaceId, 150);
    return NextResponse.json({ messages });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load chat messages";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/spaces/messages
 * Persists a Space chat message, optionally generates a grounded Baton Brain
 * reply, and routes human `@pod` / `@agent` mentions into target pod MCP inboxes.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse JSON body and validate required `spaceId` and `body`.
    let body: {
      spaceId?: unknown;
      requestId?: unknown;
      authorType?: unknown;
      authorName?: unknown;
      authorRole?: unknown;
      agentKind?: unknown;
      nodeId?: unknown;
      body?: unknown;
      mcpTool?: unknown;
      highlight?: unknown;
      mode?: unknown;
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
      typeof body.spaceId !== "string" ||
      !body.spaceId.trim() ||
      typeof body.body !== "string" ||
      !body.body.trim()
    ) {
      return NextResponse.json(
        { error: "spaceId and body (non-empty strings) are required." },
        { status: 400 }
      );
    }

    // 2. Load current pods/global context and sanitize message metadata + extracted `@mentions`.
    const nodes = listDomainNodes();
    const globalContext = getGlobalContext();
    const text = body.body.trim().slice(0, 2000);
    const {mentions: detectedMentions, podIds, ambiguous} = routeMentions(text, nodes);
    const now = new Date().toISOString();

    const authorType: ChatMessage["authorType"] =
      body.authorType === "agent" ||
      body.authorType === "brain" ||
      body.authorType === "system"
        ? body.authorType
        : "human";
    if (authorType === "human" && ambiguous.length) {
      return NextResponse.json({ error: ambiguous.join(" ") }, {status:409});
    }
    const authorName =
      typeof body.authorName === "string" && body.authorName.trim()
        ? body.authorName.trim().slice(0, 80)
        : "Anson Ng";

    const deliveryId = typeof body.requestId === "string" ? body.requestId.trim() : "";
    if (deliveryId && !/^[\w-]{8,128}$/.test(deliveryId)) {
      return NextResponse.json({error:"Invalid requestId."}, {status:400});
    }
    const msg: Omit<ChatMessage, "replies"> = {
      id: deliveryId ? `cmsg-client-${deliveryId}` : `cmsg-${crypto.randomBytes(4).toString("hex")}`,
      spaceId: body.spaceId.trim(),
      authorType,
      authorName,
      authorRole:
        typeof body.authorRole === "string" && body.authorRole.trim()
          ? body.authorRole.trim().slice(0, 80)
          : undefined,
      agentKind:
        body.agentKind === "claude" ||
        body.agentKind === "cursor" ||
        body.agentKind === "codex" ||
        body.agentKind === "antigravity" ||
        body.agentKind === "brain"
          ? body.agentKind
          : detectAgentKind(authorName),
      nodeId:
        typeof body.nodeId === "string" && body.nodeId.trim()
          ? body.nodeId.trim()
          : undefined,
      body: text,
      mentions: detectedMentions,
      mcpTool:
        typeof body.mcpTool === "string" && body.mcpTool.trim()
          ? body.mcpTool.trim()
          : undefined,
      // Highlight human messages with `"self"` (soft blue bubble) unless another highlight is explicitly requested.
      highlight:
        body.highlight === "self" ||
        body.highlight === "rule" ||
        body.highlight === "handoff"
          ? body.highlight
          : authorType === "human"
            ? "self"
            : undefined,
      createdAt: now,
    };

    // A client may retry when a response was lost after the transaction committed.
    const delivered = () => {
      const prior = deliveryId && getChatMessage(msg.id);
      if (!prior) return null;
      if (prior.spaceId !== msg.spaceId || prior.authorType !== authorType || prior.authorName !== authorName || prior.body !== text) {
        return NextResponse.json({error:"This requestId has already been used."}, {status:409});
      }
      return NextResponse.json({message:prior, autoResponses:[], mentionedNodeIds:podIds, idempotent:true});
    };
    const prior = delivered();
    if (prior) return prior;

    const autoResponses: Omit<ChatMessage, "replies">[] = [];
    const llmStatus = detectLlmStatus();
    const brainMode: ExecutionMode =
      body.mode === "live" || body.mode === "replay"
        ? body.mode
        : llmStatus.configured
          ? "live"
          : "replay";
    if (
      body.mode === "live" &&
      !llmStatus.configured &&
      (authorType === "human" &&
        (msg.spaceId === "space-brain" ||
          detectedMentions.some((m) => m.toLowerCase() === "baton brain")))
    ) {
      return NextResponse.json(
        { error: "LIVE_API_NOT_CONFIGURED: Set an LLM API key to run Baton Brain in live mode." },
        { status: 400 }
      );
    }

    // 3. Auto-reply from Baton Brain when a human posts inside `#space-brain` or mentions `@Baton Brain`.
    //    `createdAt` is offset by +50ms so the Brain reply always sorts immediately after the human message.
    if (
      authorType === "human" &&
      (msg.spaceId === "space-brain" ||
        detectedMentions.some((m) => m.toLowerCase() === "baton brain"))
    ) {
      const openMsgs = listOpenQuestions();
      const summary = msg.spaceId === "space-brain" ? savedBrainSummary(text) : null;
      const generated = summary ?? await generateGroundedBrainReply(
        text,
        globalContext,
        nodes,
        openMsgs,
        brainMode
      );
      autoResponses.push({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: msg.spaceId,
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: generated.reply,
        traceLabel: generated.traceLabel,
        mentions: [],
        mcpTool: "baton_sync_context",
        createdAt: new Date(Date.now() + 50).toISOString(),
      });
    }

    const mentionedAgentNodes = authorType === "human"
      ? podIds.map(id => nodes.find(n => n.id === id)!)
      : [];

    const concurrent = delivered();
    if (concurrent) return concurrent;

    // 5. Save the canonical Space message and any Brain response. This message
    // itself is the notification; mirroring it into peer_messages creates a
    // second, uncorrelated question and can trigger duplicate agent work.
    runInTransaction(() => {
      saveChatMessage(msg);
      for (const auto of autoResponses) {
        saveChatMessage(auto);
      }

      if (mentionedAgentNodes.length > 0 || authorType === "agent") {
        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: authorType === "agent" ? "agent_update" : "peer_question",
          title:
            authorType === "agent"
              ? `${authorName} posted live update in Space`
              : `${authorName} mentioned ${mentionedAgentNodes.map((n) => n.activeAgent).join(", ")} in Space`,
          detail: text.slice(0, 200),
          nodeIds: mentionedAgentNodes.map((n) => n.id),
          actor: authorName,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      }
    });

    return NextResponse.json({
      message: { ...msg, replies: [] },
      autoResponses: autoResponses.map((a) => ({ ...a, replies: [] })),
      mentionedNodeIds: mentionedAgentNodes.map((n) => n.id),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to post space message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
