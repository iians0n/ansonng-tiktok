import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  detectLlmStatus,
  getChatMessage,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveChatReply,
} from "@/lib/db";
import { generateGroundedBrainReply } from "@/lib/llm";
import type { ChatReply, ExecutionMode } from "@/lib/types";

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

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const parentId = decodeURIComponent(id || "").trim();
    if (!parentId) {
      return NextResponse.json(
        { error: "Parent message id is required." },
        { status: 400 }
      );
    }

    const parent = getChatMessage(parentId);
    if (!parent) {
      return NextResponse.json(
        { error: `Message '${parentId}' not found.` },
        { status: 404 }
      );
    }

    let body: {
      authorType?: unknown;
      authorName?: unknown;
      authorRole?: unknown;
      agentKind?: unknown;
      nodeId?: unknown;
      body?: unknown;
      mcpTool?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body || typeof body.body !== "string" || !body.body.trim()) {
      return NextResponse.json(
        { error: "Reply body (non-empty string) is required." },
        { status: 400 }
      );
    }

    const text = body.body.trim().slice(0, 1500);
    const now = new Date().toISOString();
    const authorType: ChatReply["authorType"] =
      body.authorType === "agent" ||
      body.authorType === "brain" ||
      body.authorType === "system"
        ? body.authorType
        : "human";
    const authorName =
      typeof body.authorName === "string" && body.authorName.trim()
        ? body.authorName.trim().slice(0, 80)
        : "Maya Lin";

    const reply: ChatReply = {
      id: `crep-${crypto.randomBytes(4).toString("hex")}`,
      parentMessageId: parentId,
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
      mcpTool:
        typeof body.mcpTool === "string" && body.mcpTool.trim()
          ? body.mcpTool.trim()
          : undefined,
      createdAt: now,
    };

    const autoReplies: ChatReply[] = [];
    if (authorType === "human" && text.toLowerCase().includes("@baton brain")) {
      const ctx = getGlobalContext();
      const nodes = listDomainNodes();
      const openMsgs = listPeerMessages(50).filter((m) => m.status === "open");
      const mode: ExecutionMode = detectLlmStatus().configured ? "live" : "replay";
      const generated = await generateGroundedBrainReply(
        `${parent.body}\nThread follow-up: ${text}`,
        ctx,
        nodes,
        openMsgs,
        mode
      );
      autoReplies.push({
        id: `crep-${crypto.randomBytes(4).toString("hex")}`,
        parentMessageId: parentId,
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: generated.reply,
        mcpTool: "baton_sync_context",
        createdAt: new Date(Date.now() + 50).toISOString(),
      });
    }

    runInTransaction(() => {
      saveChatReply(reply);
      for (const ar of autoReplies) {
        saveChatReply(ar);
      }
    });

    return NextResponse.json({ reply, autoReplies });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to post thread reply";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
