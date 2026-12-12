import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getChatMessage,
  getAgentTask,
  getDomainNode,
  getPeerMessage,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  saveChatMessage,
  savePeerDraft,
  saveChatReply,
  upsertDomainNode,
} from "@/lib/db";
import { runAutonomousAgentTurn } from "@/lib/agent-runtime";
import type { ChatReply, DomainNode, ExecutionMode, ToolTraceEntry } from "@/lib/types";

// Never cache live agent synthesis calls.
export const dynamic = "force-dynamic";
const runningReplies = new Set<string>();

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
  let claimed: string | undefined;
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
      taskId?: unknown;
      questionId?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    // 2. Resolve the caller's explicit pod. Guessing a target can cause work to
    // be written to the wrong repository, especially when agent labels repeat.
    const allNodes = listDomainNodes();
    if (allNodes.length === 0) {
      return NextResponse.json(
        { error: "No agent pods are connected yet. Run 'baton init .' first." },
        { status: 404 }
      );
    }

    if (typeof body?.nodeId !== "string" || !body.nodeId.trim()) {
      return NextResponse.json({ error: "nodeId is required." }, { status: 400 });
    }
    const targetNode = getDomainNode(body.nodeId.trim());
    if (!targetNode) {
      return NextResponse.json({ error: `Pod '${body.nodeId}' not found.` }, { status: 404 });
    }

    // Optional parent Space message when responding inside an existing thread.
    const parentMsg =
      typeof body.parentMessageId === "string" && body.parentMessageId.trim()
        ? getChatMessage(body.parentMessageId.trim())
        : null;

    if (typeof body.parentMessageId === "string" && body.parentMessageId.trim() && !parentMsg) {
      return NextResponse.json({ error: `Message '${body.parentMessageId}' not found.` }, { status: 404 });
    }
    if ([body.taskId, body.questionId, body.parentMessageId].some(id => id !== undefined && (typeof id !== "string" || !id.trim()))) {
      return NextResponse.json({error:"Supply a non-empty string for each explicit ID."}, {status:400});
    }
    const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
    const questionId = typeof body.questionId === "string" ? body.questionId.trim() : "";
    const incomingTask = taskId ? getAgentTask(taskId) : null;
    const incomingQuestion = questionId ? getPeerMessage(questionId) : null;
    if (taskId && questionId) {
      return NextResponse.json({ error: "Pass taskId or questionId, not both." }, { status: 400 });
    }
    if (taskId) {
      if (!incomingTask) return NextResponse.json({ error: `Task '${taskId}' not found.` }, { status: 404 });
      if (incomingTask.toNodeId !== targetNode.id) return NextResponse.json({ error: `Task '${taskId}' is assigned to '${incomingTask.toNodeId}'.` }, { status: 409 });
      if (incomingTask.status === "completed") return NextResponse.json({ error: `Task '${taskId}' is already completed.` }, { status: 409 });
    }
    if (questionId) {
      if (!incomingQuestion) return NextResponse.json({ error: `Question '${questionId}' not found.` }, { status: 404 });
      if (incomingQuestion.toNodeId !== targetNode.id || incomingQuestion.status !== "open" || incomingQuestion.kind !== "question") return NextResponse.json({ error: `Question '${questionId}' is not open for '${targetNode.id}'.` }, { status: 409 });
    }

    // A delayed bridge or a retry can reach the same thread after the UI.
    // Each human follow-up opens a new turn for that pod.
    if (parentMsg && !questionId && !taskId) {
      const latestHuman = [...parentMsg.replies].reverse().find(r => r.authorType === "human");
      const start = latestHuman ? parentMsg.replies.indexOf(latestHuman) + 1 : 0;
      const prior = parentMsg.replies.slice(start).find(r => r.nodeId === targetNode.id && r.authorType === "agent");
      if (prior) {
        return NextResponse.json({
          node: targetNode, reply: prior, messageId: null, text:prior.body,
          toolCalls:prior.toolCalls || [], delegatedTasks:[], peerFollowUps:[],
          traceLabel:prior.traceLabel, idempotent:true,
        });
      }
      const key = JSON.stringify([parentMsg.id, latestHuman?.id, targetNode.id]);
      if (runningReplies.has(key)) return NextResponse.json({error:"A response for this thread is already running."}, {status:409});
      runningReplies.add(key);
      claimed = key;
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
      taskId
        ? `Prepare an unverified report for delegated task ${incomingTask!.title} (${taskId}). Instructions: ${incomingTask!.instructions}. Expected contract: ${incomingTask!.expectedContract || "none specified"}. Do not claim code changes or verification without evidence.${typeof body.prompt === "string" && body.prompt.trim() ? ` Additional direction: ${body.prompt.trim()}` : ""}`
        : questionId
          ? `${incomingQuestion!.subject}\n${incomingQuestion!.body}${typeof body.prompt === "string" && body.prompt.trim() ? `\nAdditional direction: ${body.prompt.trim()}` : ""}`
          : typeof body.prompt === "string" && body.prompt.trim()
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
      useLocalCli: body.useLocalCli === true,
      incomingTaskId: taskId || undefined,
      incomingQuestionId: questionId || undefined,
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

    // Keep connection and work status intact; a status inquiry is not evidence
    // that a pod is active or backed by a live repository.
    const updatedNode: DomainNode = {
      ...latestTarget,
      exposedContracts: updatedContracts.slice(0, 12),
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,
      updatedAt: now,
    };

    const primaryMcpTool = taskId || questionId
      ? undefined
      : turn.delegatedTasks.length > 0
        ? "baton_delegate_task"
        : turn.peerQuestions.length > 0
          ? "baton_ask_peer"
          : parentMsg
            ? "baton_reply_peer"
            : "baton_post_space_message";

    let savedReply: ChatReply | null = null;
    let savedMessageId: string | null = null;

    // 6. Persist the response in conversation. Peer-question answers remain
    // drafts until a person sends an explicit reply through the peer API.
    runInTransaction(() => {
      if (questionId) savePeerDraft(questionId, updatedNode.id, turn.reply, turn.traceLabel);
      upsertDomainNode(updatedNode);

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
          traceLabel: turn.traceLabel,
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
          traceLabel: turn.traceLabel,
          highlight: turn.delegatedTasks.length > 0 ? "task" : undefined,
          createdAt: now,
        });
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: questionId ? "agent_update" : "peer_reply",
        title: questionId
          ? `${shortAgent} prepared a suggested reply for ${latestTarget.name}`
          : `${shortAgent} (${latestTarget.name}) ran ${turn.toolCalls.length} MCP tool(s)`,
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

    if (!taskId && !questionId && !body.skipPeerRelay && turn.peerPodsToWake.length > 0) {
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
          useLocalCli: body.useLocalCli === true,
          incomingTaskId: wake.taskId,
          incomingQuestionId: wake.questionId,
        });

        const freshPeer = getDomainNode(peerNode.id) || peerNode;
        const peerShort = freshPeer.activeAgent.replace(/\s*\(MCP\)$/i, "");
        const peerKind = detectAgentKind(peerShort);
        const peerNow = new Date().toISOString();
        const peerTool = wake.reason === "task" ? "baton_complete_task" : undefined;

        runInTransaction(() => {
          if (wake.questionId) savePeerDraft(wake.questionId, freshPeer.id, peerTurn.reply, peerTurn.traceLabel);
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
              traceLabel: peerTurn.traceLabel,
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
              traceLabel: peerTurn.traceLabel,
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
  } finally {
    if (claimed) runningReplies.delete(claimed);
  }
}
