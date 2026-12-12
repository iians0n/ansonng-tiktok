import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  detectLlmStatus,
  getChatMessage,
  getGlobalContext,
  listDomainNodes,
  listOpenQuestions,
  runInTransaction,
  saveChatReply,
} from "@/lib/db";
import { generateGroundedBrainReply } from "@/lib/llm";
import type { ChatReply, ExecutionMode } from "@/lib/types";

// Ensure thread reply writes always run dynamically.
export const dynamic = "force-dynamic";

/** Infers the avatar/badge `agentKind` from an author name when omitted by the caller. */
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
 * POST /api/spaces/messages/[id]/replies
 * Validates the parent message and reply body, persists the thread reply, and
 * optionally appends an automatic Baton Brain reply if `@Baton Brain` was pinged.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    // 1. Decode and validate parent message `[id]` and confirm it exists in SQLite.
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

    // 2. Parse JSON body and enforce non-empty reply `body`.
    let body: {
      authorType?: unknown;
      authorName?: unknown;
      authorRole?: unknown;
      agentKind?: unknown;
      nodeId?: unknown;
      body?: unknown;
      mcpTool?: unknown;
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

    if (!body || typeof body.body !== "string" || !body.body.trim()) {
      return NextResponse.json(
        { error: "Reply body (non-empty string) is required." },
        { status: 400 }
      );
    }

    // 3. Construct sanitized `ChatReply` (capped at 1500 chars; defaults to human persona).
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
        : "Anson Ng";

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

    // 4. Auto-reply from Baton Brain when a human explicitly pings `@Baton Brain` inside the thread.
    //    Passes both parent message text and thread follow-up so the Brain answer stays grounded in context.
    const autoReplies: ChatReply[] = [];
    if (authorType === "human" && text.toLowerCase().includes("@baton brain")) {
      const ctx = getGlobalContext();
      const nodes = listDomainNodes();
      const openMsgs = listOpenQuestions();
      const mode: ExecutionMode = body.mode === "live" ? "live" : "replay";
      if (mode === "live" && !detectLlmStatus().configured) {
        return NextResponse.json({error:"No live provider configured."}, {status:400});
      }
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
        traceLabel: generated.traceLabel,
        mcpTool: "baton_sync_context",
        // +50ms timestamp offset guarantees deterministic ordering after the human reply.
        createdAt: new Date(Date.now() + 50).toISOString(),
      });
    }

    // 5. Atomically persist the reply and any generated Baton Brain follow-up.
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
