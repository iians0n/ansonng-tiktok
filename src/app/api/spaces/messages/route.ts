/**
 * ============================================================================
 * FILE: src/app/api/spaces/messages/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Top-level Space timeline messaging API for human + coding-agent chat.
 *   `GET` retrieves up to 150 messages (with nested thread replies) for a given
 *   `?spaceId=` or across all Spaces. `POST` persists a new `ChatMessage`,
 *   extracts `@mentions` of agents/pods/owners/Baton Brain, auto-generates a
 *   grounded Baton Brain reply whenever a human posts in `space-brain` or
 *   mentions `@Baton Brain`, routes human `@pod` / `@agent` mentions into the
 *   target pod's MCP `peer_messages` inbox (preferring exact pod name/ID
 *   matches before broader agent-name matches), and logs an activity event in
 *   one atomic SQLite transaction.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `GET /api/spaces/messages[?spaceId=<id>]`:
 *     - Response `200`: `{ messages: ChatMessage[] }` (up to 150 rows).
 *     - Response `500`: `{ error: string }`.
 *   - `POST /api/spaces/messages`:
 *     - Request JSON: `{ spaceId: string, body: string,
 *       authorType?: "human" | "agent" | "brain" | "system",
 *       authorName?: string, authorRole?: string, agentKind?: string,
 *       nodeId?: string, mcpTool?: string, highlight?: "self" | "rule" | "handoff" }`.
 *     - Response `200`: `{ message: ChatMessage, autoResponses: ChatMessage[],
 *       mentionedNodeIds: string[] }`.
 *     - Response `400`: invalid JSON or missing `spaceId` / `body`.
 *     - Response `500`: unexpected LLM or DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Updating `@mention` extraction candidates, Brain auto-reply triggers, or
 *     how human Space mentions fan out into pod MCP inboxes.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Posting threaded replies under an existing message — use
 *     `src/app/api/spaces/messages/[id]/replies/route.ts`.
 *   - Running a pod-specific agent reply on demand — use
 *     `src/app/api/spaces/agent-respond/route.ts`.
 *   - Critical invariants: ONLY trigger Baton Brain auto-replies and MCP inbox
 *     routing when `authorType === "human"` (prevents infinite agent/brain
 *     mention loops), and preserve exact-pod-first matching (`exactPodMatches`)
 *     so `@session-vault` targets only that pod instead of every Claude Code pod.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (`handleSendMessage`, quick
 *     handoff sharing), `cli/baton-mcp.mjs` (`baton_post_space_message` when no
 *     `parentMessageId` is passed), and `tests/baton.test.mjs`.
 *   - Depends on `src/lib/db.ts` and `generateGroundedBrainReply` from
 *     `src/lib/llm.ts`.
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getGlobalContext,
  listChatMessages,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveChatMessage,
  savePeerMessage,
} from "@/lib/db";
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
 * Scans message text case-insensitively for `@<candidate>` mentions matching
 * Baton Brain, known coding-agent runtimes, registered pod names/IDs, or
 * human pod owners, returning a deduplicated list in priority order.
 */
function extractMentions(text: string, nodes: DomainNode[]): string[] {
  const candidates = [
    "Baton Brain",
    "Claude Code",
    "Cursor",
    "Codex",
    "Antigravity",
    ...nodes.map((n) => n.name),
    ...nodes.map((n) => n.id),
    ...nodes.map((n) => n.humanOwner),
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

    // 2. Load current pods/global context and sanitize message metadata + extracted `@mentions`.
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

    const autoResponses: Omit<ChatMessage, "replies">[] = [];
    const llmStatus = detectLlmStatus();
    const brainMode: ExecutionMode = llmStatus.configured ? "live" : "replay";

    // 3. Auto-reply from Baton Brain when a human posts inside `#space-brain` or mentions `@Baton Brain`.
    //    `createdAt` is offset by +50ms so the Brain reply always sorts immediately after the human message.
    if (
      authorType === "human" &&
      (msg.spaceId === "space-brain" ||
        mentions.some((m) => m.toLowerCase() === "baton brain"))
    ) {
      const openMsgs = listPeerMessages(50).filter((m) => m.status === "open");
      const generated = await generateGroundedBrainReply(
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
        mentions: [],
        mcpTool: "baton_sync_context",
        createdAt: new Date(Date.now() + 50).toISOString(),
      });
    }

    // 4. Route human `@pod` / `@agent` mentions into target pods' MCP peer inboxes so live local
    //    agents pick them up via `baton_sync_context` (and UI `BatonApp` knows which `mentionedNodeIds` to invoke).
    //    Prefer exact pod name/ID matches first so naming a specific pod does not fan out to unrelated pods sharing an agent runtime.
    const exactPodMatches =
      authorType === "human"
        ? nodes.filter((n) =>
            mentions.some((m) => {
              const ml = m.toLowerCase();
              return n.name.toLowerCase() === ml || n.id.toLowerCase() === ml;
            })
          )
        : [];

    const mentionedAgentNodes =
      exactPodMatches.length > 0
        ? exactPodMatches
        : authorType === "human"
          ? nodes.filter((n) =>
              mentions.some((m) => {
                const ml = m.toLowerCase();
                return n.activeAgent.toLowerCase().includes(ml);
              })
            )
          : [];

    // 5. Atomically save the message, any Brain auto-replies, inbox PeerMessages for mentioned pods, and an activity event.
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
      mentionedNodeIds: mentionedAgentNodes.map((n) => n.id),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to post space message";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
