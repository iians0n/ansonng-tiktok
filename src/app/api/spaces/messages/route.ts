import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getGlobalContext,
  listChatMessages,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  savePeerMessage,
} from "@/lib/db";
import type { ChatMessage, DomainNode, GlobalContext } from "@/lib/types";

export const dynamic = "force-dynamic";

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

function extractMentions(text: string, nodes: DomainNode[]): string[] {
  const candidates = [
    "Baton Brain",
    "Claude Code",
    "Cursor",
    "Codex",
    "Antigravity",
    ...nodes.map((n) => n.humanOwner),
    ...nodes.map((n) => n.name),
  ];
  const found: string[] = [];
  const lower = text.toLowerCase();
  for (const cand of candidates) {
    if (
      lower.includes(`@${cand.toLowerCase()}`) &&
      !found.some((f) => f.toLowerCase() === cand.toLowerCase())
    ) {
      found.push(cand);
    }
  }
  return found;
}

function buildBrainResponse(
  prompt: string,
  globalContext: GlobalContext,
  nodes: DomainNode[]
): string {
  const lower = prompt.toLowerCase();
  const syncedCount = nodes.filter(
    (n) =>
      n.status !== "rule_update" &&
      n.ackedContextVersion >= globalContext.contextVersion
  ).length;
  const openMsgs = listPeerMessages(50).filter((m) => m.status === "open");

  if (lower.includes("handoff") || lower.includes("release") || lower.includes("brief")) {
    const summaryLines = nodes.slice(0, 3).map(
      (n) =>
        `• **${n.name}** (${n.humanOwner} + ${n.activeAgent}): ${n.currentTask || n.summary}`
    );
    return [
      `Compiled live handoff snapshot at **PM Rules v${globalContext.contextVersion}** (${syncedCount}/${nodes.length} pods ACKed):`,
      ...summaryLines,
      `Open the **Context & Handoff** tab anytime to copy a full <30s Human Brief or Agent Context Payload.`,
    ].join("\n");
  }

  if (lower.includes("rule") || lower.includes("constraint") || lower.includes("gdpr") || lower.includes("eu")) {
    const ruleList = globalContext.constraints
      .slice(0, 4)
      .map((c) => `• **[${c.severity.toUpperCase()}]** ${c.rule}`)
      .join("\n");
    return `Active **PM Global Rules (v${globalContext.contextVersion})** synced across ${syncedCount}/${nodes.length} pods via MCP:\n${ruleList}`;
  }

  if (lower.includes("contract") || lower.includes("jwt") || lower.includes("schema") || lower.includes("api")) {
    const contracts = nodes
      .flatMap((n) =>
        n.exposedContracts.slice(0, 1).map((c) => `• **${n.name}**: \`${c}\``)
      )
      .slice(0, 4);
    return `Latest verified contracts published by parallel pods over MCP:\n${contracts.join("\n")}`;
  }

  return `Live Brain status (**PM Rules v${globalContext.contextVersion}**): ${syncedCount}/${nodes.length} pods synced via MCP, ${openMsgs.length} open cross-pod Q&A(s). Active builds: ${nodes
    .slice(0, 3)
    .map((n) => `**${n.name}** (${n.activeAgent})`)
    .join(", ")}. Mention any agent (@Claude Code, @Cursor, @Codex, @Antigravity) to route a live task into their MCP inbox.`;
}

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

export async function POST(req: NextRequest) {
  try {
    let body: {
      spaceId?: unknown;
      authorType?: unknown;
      authorName?: unknown;
      authorRole?: unknown;
      agentKind?: unknown;
      nodeId?: unknown;
      body?: unknown;
      mcpTool?: unknown;
      highlight?: unknown;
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

    const nodes = listDomainNodes();
    const globalContext = getGlobalContext();
    const text = body.body.trim().slice(0, 2000);
    const mentions = extractMentions(text, nodes);
    const now = new Date().toISOString();

    const authorType: ChatMessage["authorType"] =
      body.authorType === "agent" ||
      body.authorType === "brain" ||
      body.authorType === "system"
        ? body.authorType
        : "human";
    const authorName =
      typeof body.authorName === "string" && body.authorName.trim()
        ? body.authorName.trim().slice(0, 80)
        : "Maya Lin";

    const msg: Omit<ChatMessage, "replies"> = {
      id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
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
      mentions,
      mcpTool:
        typeof body.mcpTool === "string" && body.mcpTool.trim()
          ? body.mcpTool.trim()
          : undefined,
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

    const autoResponses: Omit<ChatMessage, "replies">[] = [];

    // If a human mentions @Baton Brain or posts in space-brain, Baton Brain responds with live context
    if (
      authorType === "human" &&
      (msg.spaceId === "space-brain" ||
        mentions.some((m) => m.toLowerCase() === "baton brain"))
    ) {
      autoResponses.push({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: msg.spaceId,
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: buildBrainResponse(text, globalContext, nodes),
        mentions: [],
        mcpTool: "baton_sync_context",
        createdAt: new Date(Date.now() + 50).toISOString(),
      });
    }

    // Also route @agent mentions into that pod's MCP peer inbox so real local agents receive it on next baton_sync_context!
    const mentionedAgentNodes =
      authorType === "human"
        ? nodes.filter((n) =>
            mentions.some((m) => {
              const ml = m.toLowerCase();
              return (
                n.activeAgent.toLowerCase().includes(ml) ||
                n.name.toLowerCase() === ml
              );
            })
          )
        : [];

    runInTransaction(() => {
      saveChatMessage(msg);
      for (const auto of autoResponses) {
        saveChatMessage(auto);
      }

      for (const target of mentionedAgentNodes) {
        savePeerMessage({
          id: `msg-${crypto.randomBytes(4).toString("hex")}`,
          fromNodeId: msg.nodeId || "orchestrator-brain",
          fromPodLabel: `${authorName} (Space Chat)`,
          toNodeId: target.id,
          toPodLabel: `${target.humanOwner} + ${target.activeAgent}`,
          kind: "question",
          subject: `Mentioned in Space: ${text.slice(0, 72)}`,
          body: text,
          status: "open",
          createdAt: now,
        });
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
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to post space message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
