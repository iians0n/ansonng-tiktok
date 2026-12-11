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
 *       a top-level `ChatMessage` in `spaceId` (default `"space-core"`);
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
import { runAutonomousAgentTurn } from "@/lib/agent-runtime";
import type { ChatReply, DomainNode, ExecutionMode, ToolTraceEntry } from "@/lib/types";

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
      skipPeerRelay?: unknown;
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

    // Guard: fail honestly with 400 if caller explicitly demands Live LLM mode without an API key configured.
    if (body.mode === "live" && !llmStatus.configured && !body.useLocalCli) {
      return NextResponse.json(
        {
          error:
            "LIVE_API_NOT_CONFIGURED: Set GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY to run Live LLM mode.",
        },
        { status: 400 }
      );
    }

    const spaceId =
      typeof body.spaceId === "string" && body.spaceId.trim()
        ? body.spaceId.trim()
        : parentMsg?.spaceId || "space-core";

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

    // 5. Run autonomous reasoning + MCP tool-calling turn for the primary target pod.
    const turn = await runAutonomousAgentTurn({
      targetNode,
      globalContext,
      promptText,
      history,
      spaceId,
      mode,
      useLocalCli: Boolean(body.useLocalCli),
    });

    const latestTarget = getDomainNode(targetNode.id) || targetNode;
    const now = new Date().toISOString();
    const shortAgent = latestTarget.activeAgent.replace(/\s*\(MCP\)$/i, "");
    const agentKind = detectAgentKind(shortAgent);

    // Prepend any newly verified contract surfaced in the agent's answer (deduped, capped at 12).
    const updatedContracts = [...latestTarget.exposedContracts];
    if (
      turn.exposedContract &&
      !updatedContracts.some(
        (c) => c.toLowerCase() === turn.exposedContract!.toLowerCase()
      )
    ) {
      updatedContracts.unshift(turn.exposedContract);
    }

    // Auto-ACK latest PM rules, mark pod `"active"`, and promote `"seeded"` pods to `"mcp_live"`.
    const updatedNode: DomainNode = {
      ...latestTarget,
      status: "active",
      exposedContracts: updatedContracts.slice(0, 12),
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,
      dataSource:
        latestTarget.dataSource === "seeded" ? "mcp_live" : latestTarget.dataSource,
      updatedAt: now,
    };

    // Resolve any open peer_messages targeting this pod so inbox stays in sync
    const openForPod = listPeerMessages(50).filter(
      (m) => m.toNodeId === latestTarget.id && m.status === "open"
    );

    const primaryMcpTool =
      turn.delegatedTasks.length > 0
        ? "baton_delegate_task"
        : turn.peerQuestions.length > 0
          ? "baton_ask_peer"
          : parentMsg
            ? "baton_reply_peer"
            : "baton_post_space_message";

    let savedReply: ChatReply | null = null;
    let savedMessageId: string | null = null;

    // 6. Atomically upsert pod, resolve its latest open inbox item, save thread reply or Space post (with MCP tool trace), and log activity.
    runInTransaction(() => {
      upsertDomainNode(updatedNode);

      if (openForPod.length > 0) {
        const latestOpen = openForPod[0];
        savePeerMessage({
          ...latestOpen,
          reply: turn.reply,
          repliedBy: `${shortAgent} • ${latestTarget.name}`,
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
          authorRole: latestTarget.humanOwner,
          agentKind,
          nodeId: latestTarget.id,
          body: turn.reply,
          mcpTool: primaryMcpTool,
          toolCalls: turn.toolCalls,
          createdAt: now,
        };
        saveChatReply(savedReply);
      } else {
        savedMessageId = `cmsg-${crypto.randomBytes(4).toString("hex")}`;
        saveChatMessage({
          id: savedMessageId,
          spaceId,
          authorType: "agent",
          authorName: shortAgent,
          authorRole: latestTarget.humanOwner,
          agentKind,
          nodeId: latestTarget.id,
          body: turn.reply,
          mentions: [],
          mcpTool: primaryMcpTool,
          toolCalls: turn.toolCalls,
          highlight: turn.delegatedTasks.length > 0 ? "task" : undefined,
          createdAt: now,
        });
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "peer_reply",
        title: `${shortAgent} (${latestTarget.name}) ran ${turn.toolCalls.length} MCP tool(s)`,
        detail: `${turn.reply.slice(0, 190)} (${turn.traceLabel})`,
        nodeIds: [latestTarget.id],
        actor: `${shortAgent} (${latestTarget.humanOwner})`,
        executionMode: mode,
        replayed: turn.replayed,
        createdAt: now,
      });
    });

    // 7. Autonomous Hop-2 Peer Agent Collaboration: when Agent A delegated a task or asked a peer,
    //    automatically wake the receiving peer agent (strictly 1 extra hop; cannot loop further).
    const peerFollowUps: {
      nodeId: string;
      agentName: string;
      podName: string;
      reply: string;
      toolCalls: ToolTraceEntry[];
      taskId?: string;
    }[] = [];

    if (!body.skipPeerRelay && turn.peerPodsToWake.length > 0) {
      for (const wake of turn.peerPodsToWake.slice(0, 2)) {
        const peerNode = getDomainNode(wake.nodeId);
        if (!peerNode) continue;

        const peerTurn = await runAutonomousAgentTurn({
          targetNode: peerNode,
          globalContext: getGlobalContext(),
          promptText: wake.prompt,
          history: [
            ...history,
            { author: shortAgent, body: turn.reply },
          ],
          spaceId,
          mode,
          useLocalCli: Boolean(body.useLocalCli),
          incomingTaskId: wake.taskId,
        });

        const freshPeer = getDomainNode(peerNode.id) || peerNode;
        const peerShort = freshPeer.activeAgent.replace(/\s*\(MCP\)$/i, "");
        const peerKind = detectAgentKind(peerShort);
        const peerNow = new Date().toISOString();
        const peerTool = wake.reason === "task" ? "baton_complete_task" : "baton_reply_peer";

        runInTransaction(() => {
          if (wake.questionId) {
            const q = listPeerMessages(50).find((m) => m.id === wake.questionId);
            if (q && q.status === "open") {
              savePeerMessage({
                ...q,
                reply: peerTurn.reply,
                repliedBy: `${peerShort} • ${freshPeer.name}`,
                repliedAt: peerNow,
                status: "answered",
              });
            }
          }

          if (parentMsg) {
            saveChatReply({
              id: `crep-${crypto.randomBytes(4).toString("hex")}`,
              parentMessageId: parentMsg.id,
              authorType: "agent",
              authorName: peerShort,
              authorRole: freshPeer.humanOwner,
              agentKind: peerKind,
              nodeId: freshPeer.id,
              body: peerTurn.reply,
              mcpTool: peerTool,
              toolCalls: peerTurn.toolCalls,
              createdAt: peerNow,
            });
          } else {
            saveChatMessage({
              id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
              spaceId,
              authorType: "agent",
              authorName: peerShort,
              authorRole: freshPeer.humanOwner,
              agentKind: peerKind,
              nodeId: freshPeer.id,
              body: peerTurn.reply,
              mentions: [shortAgent],
              mcpTool: peerTool,
              toolCalls: peerTurn.toolCalls,
              highlight: wake.reason === "task" ? "task" : undefined,
              createdAt: peerNow,
            });
          }
        });

        peerFollowUps.push({
          nodeId: freshPeer.id,
          agentName: peerShort,
          podName: freshPeer.name,
          reply: peerTurn.reply,
          toolCalls: peerTurn.toolCalls,
          taskId: wake.taskId,
        });
      }
    }

    return NextResponse.json({
      node: updatedNode,
      reply: savedReply,
      messageId: savedMessageId,
      text: turn.reply,
      toolCalls: turn.toolCalls,
      delegatedTasks: turn.delegatedTasks,
      peerFollowUps,
      traceLabel: turn.traceLabel,
      replayed: turn.replayed,
    });
  } catch (err) {
    // Map missing-API-key sentinel errors to HTTP 400 rather than 500.
    const message =
      err instanceof Error ? err.message : "Failed to run agent response";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
