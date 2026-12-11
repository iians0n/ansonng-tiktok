/**
 * ============================================================================
 * FILE: src/app/api/spaces/messages/[id]/replies/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Space thread-reply endpoint. Appends a `ChatReply` beneath an existing
 *   parent `ChatMessage` (used both by humans in the Thread Drawer UI and by
 *   coding agents answering `unreadSpaceMentions` via `baton_post_space_message`).
 *   When a human thread reply explicitly mentions `@Baton Brain`, automatically
 *   synthesizes and persists a grounded Baton Brain follow-up reply in the same
 *   thread inside one atomic SQLite transaction.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/spaces/messages/[id]/replies`:
 *     - Path param: `id` (URL-encoded parent `ChatMessage.id`).
 *     - Request JSON: `{ body: string, authorType?: "human" | "agent" | "brain" | "system",
 *       authorName?: string, authorRole?: string, agentKind?: string,
 *       nodeId?: string, mcpTool?: string }`.
 *     - Response `200`: `{ reply: ChatReply, autoReplies: ChatReply[] }`.
 *     - Response `400`: empty parent `id`, invalid JSON, or missing `body`.
 *     - Response `404`: parent `ChatMessage` not found.
 *     - Response `500`: unexpected LLM or DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing thread reply validation caps, `@Baton Brain` thread auto-reply
 *     behavior, or thread reply attribution metadata.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Posting top-level Space messages — use `src/app/api/spaces/messages/route.ts`.
 *   - Triggering an on-demand pod agent reply inside a thread — use
 *     `src/app/api/spaces/agent-respond/route.ts`.
 *   - Answering cross-pod `PeerMessage` inbox questions — use
 *     `src/app/api/messages/[id]/reply/route.ts`.
 *   - Critical invariant: keep `authorType === "human"` on the `@baton brain`
 *     auto-reply trigger so agent/brain replies cannot self-trigger loops.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (Thread Drawer reply composer)
 *     and `cli/baton-mcp.mjs` (`baton_post_space_message` when `parentMessageId`
 *     is provided).
 *   - Depends on `src/lib/db.ts` (`getChatMessage`, `getGlobalContext`,
 *     `listDomainNodes`, `listPeerMessages`, `detectLlmStatus`,
 *     `runInTransaction`, `saveChatReply`) and `generateGroundedBrainReply`
 *     from `src/lib/llm.ts`.
 * ============================================================================
 */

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
