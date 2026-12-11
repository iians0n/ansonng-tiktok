/**
 * ============================================================================
 * FILE: src/app/api/spaces/agent-respond/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Pod-grounded live agent response runner for Spaces & Threads. Resolves a
 *   target pod (`nodeId` -> agent mentioned in `parentMessageId` -> parent's
 *   `nodeId` -> first connected pod), invokes `generateGroundedAgentReply`
 *   (backed by a local CLI agent when `useLocalCli: true`, a configured Live
 *   LLM, or deterministic live-SQLite/disk synthesis), then atomically:
 *     - merges any newly surfaced `exposedContract`, sets `status: "active"`,
 *       auto-ACKs `GlobalContext.contextVersion`, and updates `lastMcpSyncAt`;
 *     - marks the latest open `PeerMessage` addressed to that pod `"answered"`
 *       so its MCP inbox stays clean;
 *     - saves the reply either as a `ChatReply` in `parentMsg`'s thread or as
 *       a top-level `ChatMessage` in `spaceId` (default `"space-checkout"`);
 *     - appends a `peer_reply` activity event.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/spaces/agent-respond`:
 *     - Request JSON: `{ nodeId?: string, parentMessageId?: string,
 *       spaceId?: string, prompt?: string, mode?: "live" | "replay",
 *       useLocalCli?: boolean }`.
 *     - Response `200`: `{ node, reply, messageId, text, traceLabel, replayed }`.
 *     - Response `400`: invalid JSON or `"live"` requested when no LLM API key
 *       is configured (`LIVE_API_NOT_CONFIGURED`).
 *     - Response `404`: workspace has zero connected pods (`allNodes.length === 0`).
 *     - Response `500`: unexpected synthesis or DB failure.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing target-pod fallback resolution order, prompt construction from
 *     thread history, or which side-effects fire when a pod answers in Space.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Live LLM prompts, local CLI (`claude`/`codex`/`gemini`) invocation, or
 *     on-disk code search grounding — edit `generateGroundedAgentReply` in
 *     `src/lib/llm.ts` and `searchLiveRepoCode` in `src/lib/repo-reader.ts`.
 *   - Persisting raw human/agent Space posts without synthesis — use
 *     `src/app/api/spaces/messages/route.ts` or
 *     `src/app/api/spaces/messages/[id]/replies/route.ts`.
 *   - Critical invariants: ALWAYS auto-ACK `ackedContextVersion` and resolve
 *     the matching open `PeerMessage` inside the same transaction so the UI
 *     and `baton_sync_context` never show stale unread alerts after an agent
 *     has already answered.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (auto-reply on `@mention` and
 *     "Ask Agent to Respond" button) and `cli/baton.mjs` (`runConnect` daemon
 *     answering inbox questions and Space mentions).
 *   - Depends on `src/lib/db.ts` and `generateGroundedAgentReply` from
 *     `src/lib/llm.ts`.
 * ============================================================================
 */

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

// Never cache live agent synthesis calls.
export const dynamic = "force-dynamic";

/** Maps a pod's `activeAgent` display string to its UI icon/badge `agentKind`. */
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
    // 1. Parse request JSON payload.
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

    // 2. Guard: require at least one registered pod before attempting agent synthesis.
    const allNodes = listDomainNodes();
    if (allNodes.length === 0) {
      return NextResponse.json(
        { error: "No agent pods are connected yet. Run 'baton init .' first." },
        { status: 404 }
      );
    }

    // Optional parent Space message when responding inside an existing thread.
    const parentMsg =
      typeof body.parentMessageId === "string" && body.parentMessageId.trim()
        ? getChatMessage(body.parentMessageId.trim())
        : null;

    // 3. Resolve target pod: explicit nodeId -> mentioned agent in parent message -> parent's nodeId -> first pod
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

    // 4. Select execution mode (explicit override or auto-detect based on configured LLM API key).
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

    // Build prompt text from explicit `prompt`, else parent message + latest thread reply, else a status summary prompt.
    const promptText =
      typeof body.prompt === "string" && body.prompt.trim()
        ? body.prompt.trim()
        : parentMsg
          ? parentMsg.replies.length > 0
            ? `${parentMsg.body}\nLatest thread reply: ${parentMsg.replies[parentMsg.replies.length - 1].body}`
            : parentMsg.body
          : `Summarize current status and exposed contracts for ${targetNode.name}.`;

    // Flatten parent + replies into lightweight conversational history for the grounded reply generator.
    const history = parentMsg
      ? [
          { author: parentMsg.authorName, body: parentMsg.body },
          ...parentMsg.replies.map((r) => ({
            author: r.authorName,
            body: r.body,
          })),
        ]
      : [];

    // 5. Generate pod-grounded reply (reads live code on disk if `targetNode.repoPath` is set, and optionally invokes local CLI).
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

    // Prepend any newly verified contract surfaced in the agent's answer (deduped, capped at 12).
    const updatedContracts = [...targetNode.exposedContracts];
    if (
      generated.exposedContract &&
      !updatedContracts.some(
        (c) => c.toLowerCase() === generated.exposedContract!.toLowerCase()
      )
    ) {
      updatedContracts.unshift(generated.exposedContract);
    }

    // Auto-ACK latest PM rules, mark pod `"active"`, and promote `"seeded"` pods to `"mcp_live"`.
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

    // 6. Atomically upsert pod, resolve its latest open inbox item, save thread reply or Space post, and log activity.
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
        // Thread reply mode: append beneath `parentMsg`.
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
        // Standalone message mode: post directly into the requested Space (defaults to `#space-checkout`).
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
    // Map missing-API-key sentinel errors to HTTP 400 rather than 500.
    const message =
      err instanceof Error ? err.message : "Failed to run agent response";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
