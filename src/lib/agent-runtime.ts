import { matchingPods, routeMentions } from "./pod-routing";
import crypto from "node:crypto";
import {
  addActivityEvent,
  detectLlmStatus,
  getAgentTask,
  getDomainNode,
  getGlobalContext,
  getPeerMessage,
  listAgentTasks,
  listDomainNodes,
  listOpenQuestions,
  listPeerMessages,
  runInTransaction,
  saveAgentTask,
  savePeerMessage,
  upsertDomainNode,
} from "./db";
import {
  buildOpenAiChatOptions,
  compileHandoffPackage,
  generateGroundedAgentReply,
} from "./llm";
import { getHandoffInputs } from "./handoff-inputs";
import { searchLiveRepoCode } from "./repo-reader";
import type {
  AgentTask,
  DomainNode,
  ExecutionMode,
  GlobalContext,
  PeerMessage,
  RuledOutItem,
  ToolTraceEntry,
} from "./types";

export interface AgentTurnResult {
  reply: string;
  exposedContract?: string;
  toolCalls: ToolTraceEntry[];
  delegatedTasks: AgentTask[];
  peerQuestions: PeerMessage[];
  peerPodsToWake: {
    nodeId: string;
    reason: "task" | "question";
    taskId?: string;
    questionId?: string;
    prompt: string;
  }[];
  traceLabel: string;
  replayed: boolean;
}

/** Compact JSON schema specs shared with Gemini / OpenAI / Anthropic native tool calling. */
const AGENT_TOOL_SPECS = [
  {
    name: "baton_sync_context",
    description:
      "Sync latest PM Global Rules (auto-ACKing version), inspect your pending delegated tasks, open peer questions, and search your connected repo.",
    parameters: {
      type: "object",
      properties: {
        currentTask: { type: "string", description: "Optional updated 1-line task." },
        query: { type: "string", description: "Optional code search query for local disk repo." },
      },
    },
  },
  {
    name: "baton_list_pods",
    description:
      "List all connected parallel pods, their human owners, active agents, tasks, and exposed API/event contracts.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "baton_delegate_task",
    description:
      "Delegate a concrete work item to another parallel pod/agent so they pick it up, execute/verify against their repo, and report back.",
    parameters: {
      type: "object",
      properties: {
        toNodeId: { type: "string", description: "Target peer pod ID or agent name." },
        title: { type: "string", description: "Short imperative task title." },
        instructions: { type: "string", description: "Detailed instructions & constraints." },
        expectedContract: { type: "string", description: "Optional expected API/event contract." },
        priority: { type: "string", enum: ["normal", "high"] },
      },
      required: ["toNodeId", "title", "instructions"],
    },
  },
  {
    name: "baton_complete_task",
    description:
      "Report progress on a delegated task assigned to your pod. Automatic agent turns may keep a task in_progress or mark it blocked; do not mark tasks completed. Completion requires explicit human acceptance or an external MCP/HTTP update.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string", description: "Delegated task ID." },
        status: { type: "string", enum: ["in_progress", "blocked"] },
        resultSummary: { type: "string", description: "Summary of work done or verified findings." },
      },
      required: ["taskId", "resultSummary"],
    },
  },
  {
    name: "baton_ask_peer",
    description:
      "Ask a direct schema/contract question to another parallel pod instead of guessing.",
    parameters: {
      type: "object",
      properties: {
        toNodeId: { type: "string", description: "Target peer pod ID." },
        subject: { type: "string", description: "Short question subject." },
        body: { type: "string", description: "Specific technical question." },
      },
      required: ["toNodeId", "subject", "body"],
    },
  },
  {
    name: "baton_publish_update",
    description:
      "Publish your live task progress or a newly locked API/event contract to the Brain.",
    parameters: {
      type: "object",
      properties: {
        currentTask: { type: "string" },
        exposedContract: { type: "string" },
      },
    },
  },
  {
    name: "baton_log_dead_end",
    description:
      "Log a permanent DO NOT REPEAT dead end so future agents never repeat a rejected approach.",
    parameters: {
      type: "object",
      properties: {
        approach: { type: "string", description: "Approach that failed or was ruled out." },
        reasonRejected: { type: "string", description: "Why it failed or was rejected." },
      },
      required: ["approach", "reasonRejected"],
    },
  },
  {
    name: "baton_get_handoff",
    description:
      "Compile a Dual-Mode Handoff (Human Brief + Agent Payload) for a pod.",
    parameters: {
      type: "object",
      properties: {
        nodeId: { type: "string", description: "Pod ID to compile handoff for (defaults to self)." },
      },
    },
  },
] as const;

function shortAgentName(node: DomainNode): string {
  return node.activeAgent.replace(/\s*\(MCP\)$/i, "");
}

/** Resolves a peer pod by ID, name, or agent name (excluding `selfId`). */
function resolvePeerPod(
  query: string,
  allNodes: DomainNode[],
  selfId: string
): DomainNode | null {
  const hits = matchingPods(query, allNodes);
  return hits.length === 1 && hits[0].id !== selfId ? hits[0] : null;
}

export function findReferencedPeerPods(
  prompt: string,
  allNodes: DomainNode[],
  selfId: string
): DomainNode[] {
  const {podIds, ambiguous} = routeMentions(prompt, allNodes);
  if (ambiguous.length) return [];
  return podIds.filter(id => id !== selfId).map(id => allNodes.find(n => n.id === id)!);
}

/** Mutable execution context shared across one agent's MCP tool-calling session. */
interface ToolExecContext {
  selfNode: DomainNode;
  globalContext: GlobalContext;
  spaceId: string;
  incomingTaskId?: string;
  taskUpdateId?: string;
  toolCalls: ToolTraceEntry[];
  delegatedTasks: AgentTask[];
  peerQuestions: PeerMessage[];
  peerPodsToWake: AgentTurnResult["peerPodsToWake"];
  publishedContract?: string;
}

/**
 * Executes a real Baton MCP tool against SQLite and appends a visible trace entry.
 */
async function executeInProcessMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: ToolExecContext
): Promise<Record<string, unknown>> {
  const now = new Date().toISOString();
  const self = getDomainNode(ctx.selfNode.id) || ctx.selfNode;
  const allNodes = listDomainNodes();
  const shortSelf = shortAgentName(self);

  try {
    if (toolName === "baton_sync_context") {
      const nextTask =
        typeof args.currentTask === "string" && args.currentTask.trim()
          ? args.currentTask.trim().slice(0, 240)
          : self.currentTask;
      const updated: DomainNode = {
        ...self,
        currentTask: nextTask,
        ackedContextVersion: ctx.globalContext.contextVersion,
        lastMcpSyncAt: now,
        updatedAt: now,
      };
      upsertDomainNode(updated);
      ctx.selfNode = updated;

      const pendingTasks = listAgentTasks(-1, {
        toNodeId: self.id,
        activeOnly: true,
      });
      const openQuestions = listOpenQuestions(self.id);

      let diskSnippets: { file: string; line: number; snippet: string }[] = [];
      if (self.repoPath) {
        const search = searchLiveRepoCode(
          self.repoPath,
          typeof args.query === "string" && args.query.trim()
            ? args.query
            : self.currentTask || self.name,
          5
        );
        diskSnippets = search.matches;
      }

      ctx.toolCalls.push({
        tool: "baton_sync_context",
        summary: `ACKed Rules v${ctx.globalContext.contextVersion} · ${pendingTasks.length} task(s) · ${diskSnippets.length} live snippet(s)`,
        ok: true,
      });

      return {
        status: "SYNCED",
        rulesVersion: ctx.globalContext.contextVersion,
        rules: ctx.globalContext.constraints.map((c) => `[${c.severity}] ${c.rule}`),
        selfPod: {
          id: updated.id,
          name: updated.name,
          currentTask: updated.currentTask,
          exposedContracts: updated.exposedContracts,
          ruledOut: updated.ruledOut.map((r) => `${r.approach}: ${r.reasonRejected}`),
        },
        pendingDelegatedTasks: pendingTasks,
        openQuestions,
        liveCodeMatches: diskSnippets,
      };
    }

    if (toolName === "baton_list_pods") {
      const peers = allNodes.map((n) => ({
        id: n.id,
        name: n.name,
        humanOwner: n.humanOwner,
        activeAgent: shortAgentName(n),
        status: n.status,
        currentTask: n.currentTask,
        exposedContracts: n.exposedContracts,
      }));
      ctx.toolCalls.push({
        tool: "baton_list_pods",
        summary: `Inspected ${peers.length} pod(s) & exposed contracts`,
        ok: true,
      });
      return { pods: peers };
    }

    if (toolName === "baton_delegate_task") {
      const toQuery = String(args.toNodeId || "").trim();
      const title = String(args.title || "").trim().slice(0, 160);
      const instructions = String(args.instructions || "").trim().slice(0, 2000);
      const target = resolvePeerPod(toQuery, allNodes, self.id);
      if (!target || !title || !instructions) {
        ctx.toolCalls.push({
          tool: "baton_delegate_task",
          summary: `Could not resolve peer pod "${toQuery}"`,
          ok: false,
        });
        return { error: `Peer pod '${toQuery}' could not be resolved uniquely. Use its canonical pod ID.` };
      }

      const expectedContract =
        typeof args.expectedContract === "string" && args.expectedContract.trim()
          ? args.expectedContract.trim().slice(0, 240)
          : self.exposedContracts[0];

      const task: AgentTask = {
        id: `task-${crypto.randomBytes(4).toString("hex")}`,
        fromNodeId: self.id,
        fromLabel: `${shortSelf} • ${self.name}`,
        toNodeId: target.id,
        toLabel: `${shortAgentName(target)} • ${target.name}`,
        title,
        instructions,
        expectedContract,
        priority: args.priority === "high" ? "high" : "normal",
        status: "pending",
        artifacts: [],
        spaceId: ctx.spaceId,
        createdAt: now,
        updatedAt: now,
      };

      runInTransaction(() => {
        saveAgentTask(task);
        upsertDomainNode({
          ...target,
          status: target.status === "rule_update" ? "rule_update" : "needs_input",
          updatedAt: now,
        });
        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: "peer_question",
          title: `${shortSelf} delegated "${task.title}" → ${target.name}`,
          detail: `${task.fromLabel} delegated task ${task.id} to ${task.toLabel}.`,
          nodeIds: [self.id, target.id],
          actor: `${shortSelf} (MCP Tool)`,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      });

      ctx.delegatedTasks.push(task);
      ctx.peerPodsToWake.push({
        nodeId: target.id,
        reason: "task",
        taskId: task.id,
        prompt: `You just received delegated task "${task.title}" (ID: ${task.id}) from ${task.fromLabel}. Instructions: ${task.instructions}${task.expectedContract ? ` | Reference contract: ${task.expectedContract}` : ""}. Inspect your pod & contracts, execute/verify what is needed, and call baton_complete_task to report back.`,
      });
      ctx.toolCalls.push({
        tool: "baton_delegate_task",
        summary: `Delegated "${task.title}" → ${shortAgentName(target)} (${target.name})`,
        ok: true,
      });

      return {
        status: "TASK_DELEGATED",
        taskId: task.id,
        assignedTo: task.toLabel,
        title: task.title,
      };
    }

    if (toolName === "baton_complete_task") {
      const taskId = String(args.taskId || "").trim();
      const resultSummary = String(args.resultSummary || "").trim().slice(0, 2000);
      const existing = getAgentTask(taskId);
      if (!existing || existing.toNodeId !== self.id) {
        ctx.toolCalls.push({
          tool: "baton_complete_task",
          summary: existing ? `Task ${taskId} is assigned to another pod` : `Task ${taskId} not found`,
          ok: false,
        });
        return { error: existing ? `Task '${taskId}' is not assigned to '${self.id}'.` : `Task '${taskId}' not found.` };
      }
      const allowedTaskId = ctx.incomingTaskId || ctx.taskUpdateId;
      if (!allowedTaskId || taskId !== allowedTaskId) {
        ctx.toolCalls.push({
          tool: "baton_complete_task",
          summary: `Task ${taskId} was not explicitly scoped by the user's request`,
          ok: false,
        });
        return { error: "Task updates require an explicit task ID and update instruction." };
      }
      if (!resultSummary) {
        ctx.toolCalls.push({ tool: "baton_complete_task", summary: "A result summary is required", ok: false });
        return { error: "resultSummary is required." };
      }
      if (existing.status === "completed") {
        ctx.toolCalls.push({
          tool: "baton_complete_task",
          summary: `Task ${taskId} was already completed; no duplicate update was written`,
          ok: true,
        });
        return { status: "TASK_ALREADY_COMPLETED", taskId, taskStatus: "completed" };
      }
      if (args.status === "completed") {
        ctx.toolCalls.push({
          tool: "baton_complete_task",
          summary: "Automatic agent turns cannot complete tasks; request human acceptance",
          ok: false,
        });
        return { error: "Automatic agent turns cannot complete tasks. Use an explicit dashboard, MCP, or HTTP completion after review." };
      }
      if (args.status !== undefined && !["in_progress", "blocked"].includes(String(args.status))) {
        ctx.toolCalls.push({ tool: "baton_complete_task", summary: "Invalid task status", ok: false });
        return { error: "status must be in_progress or blocked during an automatic agent turn." };
      }
      const nextStatus: AgentTask["status"] =
        args.status === "in_progress" || args.status === "blocked"
          ? args.status
          : "in_progress";
      const updatedTask: AgentTask = {
        ...existing,
        status: nextStatus,
        resultSummary: resultSummary || existing.resultSummary,
        updatedAt: now,
      };

      runInTransaction(() => {
        saveAgentTask(updatedTask);
        const targetNode = getDomainNode(existing.toNodeId);
        if (!targetNode) throw new Error(`Assigned pod '${existing.toNodeId}' was removed.`);
        const nextSelf: DomainNode = {
          ...targetNode,
          updatedAt: now,
        };
        upsertDomainNode(nextSelf);
        ctx.selfNode = nextSelf;

        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: "agent_update",
          title: `${shortSelf} ${nextStatus} task: ${updatedTask.title}`,
          detail: resultSummary || `Updated ${updatedTask.id} to ${nextStatus}.`,
          nodeIds: [self.id, existing.fromNodeId].filter((v) => v && v !== "human"),
          actor: `${shortSelf} (MCP Tool)`,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      });

      ctx.toolCalls.push({
        tool: "baton_complete_task",
        summary: `Marked "${updatedTask.title}" as ${nextStatus}`,
        ok: true,
      });

      return {
        status: "TASK_UPDATED",
        taskId: updatedTask.id,
        taskStatus: updatedTask.status,
      };
    }

    if (toolName === "baton_ask_peer") {
      const toQuery = String(args.toNodeId || "").trim();
      const subject = String(args.subject || "").trim().slice(0, 140);
      const body = String(args.body || "").trim().slice(0, 1500);
      const target = resolvePeerPod(toQuery, allNodes, self.id);
      if (!target || !subject || !body) {
        ctx.toolCalls.push({
          tool: "baton_ask_peer",
          summary: `Could not resolve peer pod "${toQuery}"`,
          ok: false,
        });
        return { error: `Peer pod '${toQuery}' could not be resolved uniquely. Use its canonical pod ID.` };
      }

      const msg: PeerMessage = {
        id: `msg-${crypto.randomBytes(4).toString("hex")}`,
        fromNodeId: self.id,
        fromPodLabel: `${self.humanOwner} + ${self.activeAgent}`,
        toNodeId: target.id,
        toPodLabel: `${target.humanOwner} + ${target.activeAgent}`,
        kind: "question",
        subject,
        body,
        status: "open",
        createdAt: now,
      };

      runInTransaction(() => {
        savePeerMessage(msg);
        upsertDomainNode({
          ...target,
          status: target.status === "rule_update" ? "rule_update" : "needs_input",
          updatedAt: now,
        });
        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: "peer_question",
          title: `${self.name} asked ${target.name}: ${subject}`,
          detail: body.slice(0, 200),
          nodeIds: [self.id, target.id],
          actor: `${shortSelf} (MCP Tool)`,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      });

      ctx.peerQuestions.push(msg);
      ctx.peerPodsToWake.push({
        nodeId: target.id,
        reason: "question",
        questionId: msg.id,
        prompt: `${shortSelf} (${self.name}) asked you via baton_ask_peer — "${subject}": ${body}. Answer from your live contracts & code.`,
      });
      ctx.toolCalls.push({
        tool: "baton_ask_peer",
        summary: `Asked ${shortAgentName(target)} (${target.name}): "${subject}"`,
        ok: true,
      });

      return { status: "QUESTION_SENT", messageId: msg.id, to: target.name };
    }

    if (toolName === "baton_publish_update") {
      const nextTask =
        typeof args.currentTask === "string" && args.currentTask.trim()
          ? args.currentTask.trim().slice(0, 240)
          : self.currentTask;
      const exposedContract =
        typeof args.exposedContract === "string" && args.exposedContract.trim()
          ? args.exposedContract.trim().slice(0, 240)
          : undefined;

      const nextContracts = [...self.exposedContracts];
      if (
        exposedContract &&
        !nextContracts.some(
          (c) => c.toLowerCase() === exposedContract.toLowerCase()
        )
      ) {
        nextContracts.unshift(exposedContract);
      }

      const nextSelf: DomainNode = {
        ...self,
        currentTask: nextTask,
        exposedContracts: nextContracts.slice(0, 12),
        ackedContextVersion: ctx.globalContext.contextVersion,
        lastMcpSyncAt: now,
        updatedAt: now,
      };
      upsertDomainNode(nextSelf);
      ctx.selfNode = nextSelf;
      if (exposedContract) ctx.publishedContract = exposedContract;

      ctx.toolCalls.push({
        tool: "baton_publish_update",
        summary: exposedContract
          ? `Published contract: ${exposedContract.slice(0, 64)}`
          : `Updated task: ${nextTask.slice(0, 64)}`,
        ok: true,
      });
      return { status: "PUBLISHED", currentTask: nextTask, exposedContract };
    }

    if (toolName === "baton_log_dead_end") {
      const approach = String(args.approach || "").trim().slice(0, 180);
      const reasonRejected = String(args.reasonRejected || "").trim().slice(0, 260);
      if (!approach || !reasonRejected) {
        return { error: "approach and reasonRejected are required." };
      }

      const item: RuledOutItem = {
        id: `ro-${crypto.randomBytes(3).toString("hex")}`,
        approach,
        reasonRejected,
        author: `${shortSelf} (MCP Tool)`,
        createdAt: now,
      };
      const alreadyExists = self.ruledOut.some(
        (r) => r.approach.toLowerCase() === approach.toLowerCase()
      );
      if (!alreadyExists) {
        const nextSelf: DomainNode = {
          ...self,
          ruledOut: [item, ...self.ruledOut],
          updatedAt: now,
        };
        upsertDomainNode(nextSelf);
        ctx.selfNode = nextSelf;
        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: "ruled_out_added",
          title: `${self.name} logged DO NOT REPEAT: ${approach}`,
          detail: reasonRejected,
          nodeIds: [self.id],
          actor: `${shortSelf} (MCP Tool)`,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      }

      ctx.toolCalls.push({
        tool: "baton_log_dead_end",
        summary: `Logged DO NOT REPEAT: ${approach.slice(0, 60)}`,
        ok: true,
      });
      return { status: "DEAD_END_LOGGED", approach, reasonRejected };
    }

    if (toolName === "baton_get_handoff") {
      const requestedId =
        typeof args.nodeId === "string" && args.nodeId.trim()
          ? args.nodeId.trim()
          : self.id;
      const target =
        getDomainNode(requestedId) ||
        resolvePeerPod(requestedId, allNodes, "") ||
        (requestedId === self.id ? self : null);
      if (!target) return { error: `Pod '${requestedId}' not found or ambiguous. Use its canonical pod ID.` };
      const inputs = getHandoffInputs(target.id);
      if (!inputs) return { error: `Pod '${target.id}' not found.` };
      const pkg = await compileHandoffPackage(
        inputs.node,
        inputs.globalContext,
        inputs.neighbors,
        inputs.relatedMessages,
        "replay",
        inputs.tasks
      );
      ctx.toolCalls.push({
        tool: "baton_get_handoff",
        summary: `Compiled Dual-Mode Handoff for ${target.name} (Rules v${pkg.contextVersion})`,
        ok: true,
      });
      return {
        status: "HANDOFF_COMPILED",
        pod: target.name,
        humanBrief: pkg.humanBrief,
      };
    }

    return { error: `Unsupported tool: ${toolName}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Tool execution failed";
    ctx.toolCalls.push({ tool: toolName, summary: msg, ok: false });
    return { error: msg };
  }
}

/**
 * Optional Live LLM native tool-calling loop (Gemini / OpenAI / Anthropic).
 * Returns `null` if no API key is configured or if the provider fails so the
 * deterministic autonomous planner can execute seamlessly.
 */
async function tryLiveToolCallingLoop(
  promptText: string,
  history: { author: string; body: string }[],
  ctx: ToolExecContext
): Promise<{ reply: string; traceLabel: string } | null> {
  const self = ctx.selfNode;
  const shortSelf = shortAgentName(self);
  const allNodes = listDomainNodes();
  const peerSummary = allNodes
    .filter((n) => n.id !== self.id)
    .map(
      (p) =>
        `- ${p.id} (${p.name}) | ${p.humanOwner} + ${shortAgentName(p)} | Contracts: ${p.exposedContracts.slice(0, 2).join("; ") || "none"}`
    )
    .join("\n");

  const systemPrompt = [
    `You are ${shortSelf}, an autonomous coding agent paired with ${self.humanOwner} on pod "${self.name}" (nodeId: "${self.id}").`,
    `Global Goal: ${ctx.globalContext.globalGoal} (PM Rules v${ctx.globalContext.contextVersion}).`,
    `Your contracts: ${self.exposedContracts.join("; ") || "none yet"}.`,
    `Other connected pods:\n${peerSummary || "(none)"}`,
    `Use your Baton MCP tools directly whenever the human asks you to work with another agent, delegate a task, report on an assigned task, ask a peer pod, publish a contract, log a dead end, or compile a handoff. During an automatic agent turn you may leave tasks in_progress or mark them blocked, but you cannot complete them; completion requires explicit human acceptance or an external MCP/HTTP update. Never ask the human to type CLI commands. Keep your final reply crisp (2-5 lines) and grounded in the tool outputs.`,
  ].join("\n");

  const conversationText = history.length
    ? `${history
        .slice(-6)
        .map((h) => `${h.author}: ${h.body}`)
        .join("\n")}\n\nLatest request: ${promptText}`
    : promptText;

  const providerStatus = detectLlmStatus();
  const selectedProvider = providerStatus.provider;

  // 1. Gemini native function calling (`functionDeclarations` / `functionCall` / `functionResponse`)
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (selectedProvider === "gemini" && geminiKey) {
    const model = providerStatus.model || "gemini-2.5-flash";
    const contents: unknown[] = [
      { role: "user", parts: [{ text: conversationText }] },
    ];
    const tools = [
      {
        functionDeclarations: AGENT_TOOL_SPECS.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      },
    ];

    try {
      for (let round = 0; round < 4; round++) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              tools,
              generationConfig: { temperature: 0.2 },
            }),
            signal: AbortSignal.timeout(20_000),
          }
        );
        if (!res.ok) return null;
        const json = (await res.json()) as {
          candidates?: {
            content?: {
              role?: string;
              parts?: {
                text?: string;
                functionCall?: { name: string; args?: Record<string, unknown> };
              }[];
            };
          }[];
        };
        const content = json.candidates?.[0]?.content;
        const parts = content?.parts || [];
        const fnCalls = parts.filter((p) => p.functionCall);

        if (fnCalls.length === 0) {
          const finalText = parts
            .map((p) => p.text || "")
            .join("\n")
            .trim();
          if (finalText) {
            return {
              reply: finalText,
              traceLabel: `Live MCP Tool Loop (Gemini ${model})`,
            };
          }
          return null;
        }

        contents.push({ role: "model", parts });
        const fnResponseParts = [];
        for (const callPart of fnCalls) {
          const fc = callPart.functionCall!;
          const result = await executeInProcessMcpTool(
            fc.name,
            fc.args || {},
            ctx
          );
          fnResponseParts.push({
            functionResponse: { name: fc.name, response: result },
          });
        }
        contents.push({ role: "user", parts: fnResponseParts });
      }
    } catch {
      return null;
    }
  }

  // 2. OpenAI native tool calling
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (selectedProvider === "openai" && openaiKey) {
    const model = providerStatus.model || "gpt-4o-mini";
    const messages: unknown[] = [
      { role: "system", content: systemPrompt },
      { role: "user", content: conversationText },
    ];
    const tools = AGENT_TOOL_SPECS.map((t) => ({
      type: "function",
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));

    try {
      for (let round = 0; round < 4; round++) {
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model,
            messages,
            tools,
            ...buildOpenAiChatOptions(model, providerStatus.reasoningEffort),
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as {
          choices?: {
            message?: {
              content?: string | null;
              tool_calls?: {
                id: string;
                function: { name: string; arguments: string };
              }[];
            };
          }[];
        };
        const msg = json.choices?.[0]?.message;
        if (!msg) return null;

        if (!msg.tool_calls || msg.tool_calls.length === 0) {
          if (msg.content?.trim()) {
            return {
              reply: msg.content.trim(),
              traceLabel: `Live MCP Tool Loop (OpenAI ${model}${providerStatus.reasoningEffort ? ` · ${providerStatus.reasoningEffort}` : ""})`,
            };
          }
          return null;
        }

        messages.push(msg);
        for (const tc of msg.tool_calls) {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(tc.function.arguments || "{}");
          } catch {
            parsedArgs = {};
          }
          const result = await executeInProcessMcpTool(
            tc.function.name,
            parsedArgs,
            ctx
          );
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(result),
          });
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Extracts a concise task title from a human's plain-English delegation request.
 */
function inferDelegatedTaskTitle(promptText: string, peer: DomainNode): string {
  const cleaned = promptText
    .replace(/@[\w.-]+/g, "")
    .replace(/\s+(to|with)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const toMatch = cleaned.match(
    /(?:delegate|hand\s*off|assign|ask|request|have|tell)\s+(?:them\s+to\s+|it\s+to\s+)?([^.!?\n]{8,95})/i
  );
  if (toMatch?.[1]) {
    const candidate = toMatch[1]
      .replace(/^(?:to|the)\s+/i, "")
      .trim();
    if (candidate.length >= 6) {
      return candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }
  }
  const alignMatch = cleaned.match(
    /(?:align|sync|coordinate|verify|update|implement|build|add)\s+([^.!?\n]{6,85})/i
  );
  if (alignMatch?.[0]) {
    const s = alignMatch[0].trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return `Collaborate on ${peer.name} integration & contract alignment`;
}

/**
 * Runs one autonomous agent reasoning + MCP tool-calling turn.
 * Works both with a Live LLM API key (native function calling) AND deterministically
 * with zero API keys (executing real MCP tool handlers against SQLite).
 */
export async function runAutonomousAgentTurn(params: {
  targetNode: DomainNode;
  globalContext: GlobalContext;
  promptText: string;
  history: { author: string; body: string }[];
  spaceId: string;
  mode: ExecutionMode;
  useLocalCli: boolean;
  incomingTaskId?: string;
  incomingQuestionId?: string;
}): Promise<AgentTurnResult> {
  const taskIdInPrompt = params.promptText.match(/\btask-[a-z0-9-]+\b/i)?.[0];
  const explicitTaskUpdate = Boolean(
    taskIdInPrompt &&
      (new RegExp(
        `\\b(?:mark|set|update|move|put|start|block|complete)\\s+(?:the\\s+)?(?:task\\s+)?${taskIdInPrompt}\\b`,
        "i"
      ).test(params.promptText) ||
        new RegExp(
          `\\b${taskIdInPrompt}\\s+(?:to|as)\\s+(?:in_progress|blocked|completed)\\b`,
          "i"
        ).test(params.promptText))
  );
  const ctx: ToolExecContext = {
    selfNode: params.targetNode,
    globalContext: params.globalContext,
    spaceId: params.spaceId,
    incomingTaskId: params.incomingTaskId,
    taskUpdateId:
      params.incomingTaskId || (explicitTaskUpdate ? taskIdInPrompt : undefined),
    toolCalls: [],
    delegatedTasks: [],
    peerQuestions: [],
    peerPodsToWake: [],
  };

  // Task and peer-question turns produce reports/drafts only. They do not enter
  // the native tool loop, so a provider cannot act on unrelated tasks or peers.
  if (params.incomingTaskId || params.incomingQuestionId) {
    if (params.incomingQuestionId) {
      const question = getPeerMessage(params.incomingQuestionId);
      if (!question || question.toNodeId !== ctx.selfNode.id || question.status !== "open") {
        return {
          reply: `Question ${params.incomingQuestionId} is not open for this pod.`,
          toolCalls: [],
          delegatedTasks: [],
          peerQuestions: [],
          peerPodsToWake: [],
          traceLabel: "Peer question ownership check",
          replayed: true,
        };
      }
      const grounded = await generateGroundedAgentReply(
        ctx.selfNode,
        params.globalContext,
        params.promptText,
        params.history,
        params.mode,
        params.useLocalCli
      );
      return {
        reply: grounded.reply,
        toolCalls: [],
        delegatedTasks: [],
        peerQuestions: [],
        peerPodsToWake: [],
        traceLabel: `Suggested Peer Reply (${grounded.traceLabel})`,
        replayed: grounded.replayed,
      };
    }

    const incomingTask = getAgentTask(params.incomingTaskId!);
    if (!incomingTask || incomingTask.toNodeId !== ctx.selfNode.id) {
      return {
        reply: `Task ${params.incomingTaskId} is not assigned to this pod.`,
        toolCalls: [],
        delegatedTasks: [],
        peerQuestions: [],
        peerPodsToWake: [],
        traceLabel: "Task ownership check",
        replayed: true,
      };
    }
    if (incomingTask.status === "completed") {
      return {
        reply: `Task ${incomingTask.id} is already completed and was not reopened.`,
        toolCalls: [],
        delegatedTasks: [],
        peerQuestions: [],
        peerPodsToWake: [],
        traceLabel: "Completed task guard",
        replayed: true,
      };
    }

    await executeInProcessMcpTool(
      "baton_sync_context",
      { query: params.promptText },
      ctx
    );
    const grounded = await generateGroundedAgentReply(
      ctx.selfNode,
      params.globalContext,
      params.promptText,
      params.history,
      params.mode,
      params.useLocalCli
    );
    const progressResult = await executeInProcessMcpTool(
      "baton_complete_task",
      {
        taskId: incomingTask.id,
        status: "in_progress",
        resultSummary: grounded.reply,
      },
      ctx
    );
    if (progressResult.error) {
      return {
        reply: String(progressResult.error),
        toolCalls: ctx.toolCalls,
        delegatedTasks: [],
        peerQuestions: [],
        peerPodsToWake: [],
        traceLabel: "Task report not recorded",
        replayed: grounded.replayed,
      };
    }
    return {
      reply: `Prepared an unverified report for **${incomingTask.title}** from ${incomingTask.fromLabel}. The task remains **in progress** pending review:\n${grounded.reply}`,
      toolCalls: ctx.toolCalls,
      delegatedTasks: [],
      peerQuestions: [],
      peerPodsToWake: [],
      traceLabel: `Unverified Task Report (${grounded.traceLabel})`,
      replayed: grounded.replayed,
    };
  }

  // Path 1: Try real multi-turn Live LLM native tool-calling when configured & in live mode
  if (params.mode === "live" && !params.useLocalCli) {
    const liveRes = await tryLiveToolCallingLoop(
      params.promptText,
      params.history,
      ctx
    );
    if (liveRes) {
      // Ensure sync occurred if LLM skipped it
      if (!ctx.toolCalls.some((t) => t.tool === "baton_sync_context")) {
        await executeInProcessMcpTool("baton_sync_context", {}, ctx);
      }
      return {
        reply: liveRes.reply,
        exposedContract: ctx.publishedContract,
        toolCalls: ctx.toolCalls,
        delegatedTasks: ctx.delegatedTasks,
        peerQuestions: ctx.peerQuestions,
        peerPodsToWake: ctx.peerPodsToWake,
        traceLabel: liveRes.traceLabel,
        replayed: false,
      };
    }
    // A provider can fail after one or more MCP writes have committed. Do not
    // run the deterministic planner over the same request: that could repeat
    // a delegation, peer question, or contract publication.
    if (ctx.toolCalls.some((call) => call.ok)) {
      await executeInProcessMcpTool("baton_sync_context", {}, ctx);
      return {
        reply: "The live provider stopped after committing the tool actions shown below. Review their results before retrying.",
        exposedContract: ctx.publishedContract,
        toolCalls: ctx.toolCalls,
        delegatedTasks: ctx.delegatedTasks,
        peerQuestions: ctx.peerQuestions,
        peerPodsToWake: ctx.peerPodsToWake,
        traceLabel: "Partial Live MCP Tool Loop",
        replayed: false,
      };
    }
  }

  // Path 2: Deterministic Autonomous MCP Tool-Calling Planner (works everywhere with $0 API keys)
  const lower = params.promptText.toLowerCase();
  const allNodes = listDomainNodes();
  const self = ctx.selfNode;
  const shortSelf = shortAgentName(self);

  // Step A: Always sync context first (auto-ACK PM rules + inspect pending tasks + live disk code)
  const syncResult = await executeInProcessMcpTool(
    "baton_sync_context",
    { query: params.promptText },
    ctx
  );
  const liveMatches = (syncResult.liveCodeMatches || []) as {
    file: string;
    line: number;
    snippet: string;
  }[];

  const narrativeParts: string[] = [];

  // Step B: Detect peer collaboration / delegation / cross-agent question intent
  const referencedPeers = findReferencedPeerPods(
    params.promptText,
    allNodes,
    self.id
  );
  const wantsDelegate =
    /(?:\bdelegate\b|\bhand\s+off\b|\bassign\b|\bwork\s+with\b|\bcollaborat|\bcoordinat|\brequest\s+(?:a\s+)?task\b|\bask\s+.+\s+to\s+(?:build|update|align|add|implement|verify|check|handle|consume|wire)\b)/i.test(
      params.promptText
    );
  const wantsAskPeer =
    !wantsDelegate &&
    /(?:ask|confirm\s+with|check\s+with|query)\b/i.test(params.promptText);

  const ambiguity = routeMentions(params.promptText, allNodes).ambiguous;
  if (ambiguity.length && (wantsDelegate || wantsAskPeer)) {
    return {
      reply: ambiguity.join(" "), toolCalls: ctx.toolCalls, delegatedTasks: [],
      peerQuestions: [], peerPodsToWake: [], traceLabel: "Ambiguous peer target", replayed: true,
    };
  }

  if (referencedPeers.length > 0 && (wantsDelegate || wantsAskPeer)) {
    await executeInProcessMcpTool("baton_list_pods", {}, ctx);

    for (const peer of referencedPeers.slice(0, 2)) {
      const peerAgent = shortAgentName(peer);
      if (wantsDelegate) {
        const taskTitle = inferDelegatedTaskTitle(params.promptText, peer);
        const myContract = self.exposedContracts[0];
        const instructions = [
          `Requested by ${self.humanOwner} via ${shortSelf} (${self.name}).`,
          `User goal: "${params.promptText}"`,
          myContract ? `Upstream contract from ${self.name}: ${myContract}.` : "",
          `Must comply with PM Rules v${params.globalContext.contextVersion}.`,
        ]
          .filter(Boolean)
          .join(" ");

        await executeInProcessMcpTool(
          "baton_delegate_task",
          {
            toNodeId: peer.id,
            title: taskTitle,
            instructions,
            expectedContract: myContract,
            priority: /urgent|asap|high|critical/i.test(params.promptText)
              ? "high"
              : "normal",
          },
          ctx
        );

        narrativeParts.push(
          `Delegated **"${taskTitle}"** to **@${peerAgent}** (\`${peer.name}\`, paired with ${peer.humanOwner}) via \`baton_delegate_task\`.`
        );
      } else {
        const subject = `Contract check from ${self.name}`;
        await executeInProcessMcpTool(
          "baton_ask_peer",
          {
            toNodeId: peer.id,
            subject,
            body: params.promptText,
          },
          ctx
        );
        narrativeParts.push(
          `Sent a live peer contract question to **@${peerAgent}** (\`${peer.name}\`) via \`baton_ask_peer\`.`
        );
      }
    }
  }

  // Step D: Detect dead-end logging intent ("log ... as a dead end" / "ruled out ...")
  const deadEndMatch =
    params.promptText.match(
      /(?:log|record|mark)\s+["'`]?([^"'`.,;\n]{4,90})["'`]?\s+as\s+(?:a\s+)?(?:dead[- ]end|ruled[- ]out)/i
    ) ||
    params.promptText.match(
      /(?:dead[- ]end|ruled[- ]out|do not repeat)\s*[:\-]\s*([^.\n]{6,120})/i
    );
  if (deadEndMatch?.[1]) {
    const approach = deadEndMatch[1].trim();
    await executeInProcessMcpTool(
      "baton_log_dead_end",
      {
        approach,
        reasonRejected: `Logged by ${shortSelf} from Space directive: "${params.promptText.slice(0, 140)}"`,
      },
      ctx
    );
    narrativeParts.push(
      `Recorded **DO NOT REPEAT** dead end (\`${approach}\`) via \`baton_log_dead_end\`.`
    );
  }

  // Step E: Detect handoff compilation intent
  if (/\b(?:handoff|hand\s*over|brief)\b/i.test(lower)) {
    const handoffRes = await executeInProcessMcpTool(
      "baton_get_handoff",
      { nodeId: self.id },
      ctx
    );
    const brief = handoffRes.humanBrief as
      | { currentGoal?: string; immediateNextStep?: string }
      | undefined;
    if (brief) {
      narrativeParts.push(
        `Compiled **Dual-Mode Handoff** for \`${self.name}\` — Next step: ${brief.immediateNextStep || brief.currentGoal}.`
      );
    }
  }

  // Step F: If autonomous MCP actions were performed, pair them with grounded context from this pod
  if (narrativeParts.length > 0) {
    const groundingBits: string[] = [];
    if (liveMatches.length > 0) {
      groundingBits.push(
        `Verified from live disk (\`${liveMatches[0].file}:${liveMatches[0].line}\`): \`${liveMatches[0].snippet}\``
      );
    } else if (self.exposedContracts.length > 0) {
      groundingBits.push(
        `Grounded in \`${self.name}\` contract: \`${self.exposedContracts[0]}\``
      );
    }
    const replyText = [
      ...narrativeParts,
      ...groundingBits,
      ctx.peerPodsToWake.length > 0
        ? `Waiting on live peer reply from ${ctx.peerPodsToWake.map((p) => `\`${p.nodeId}\``).join(", ")}…`
        : `Synced to **PM Rules v${params.globalContext.contextVersion}**.`,
    ].join("\n");

    return {
      reply: replyText,
      exposedContract: ctx.publishedContract,
      toolCalls: ctx.toolCalls,
      delegatedTasks: ctx.delegatedTasks,
      peerQuestions: ctx.peerQuestions,
      peerPodsToWake: ctx.peerPodsToWake,
      traceLabel: `Autonomous MCP Agent (${ctx.toolCalls.length} tools)`,
      replayed: true,
    };
  }

  // Default fallback: standard pod-grounded reply (live disk search / local CLI / LLM) WITH sync tool trace
  const grounded = await generateGroundedAgentReply(
    ctx.selfNode,
    params.globalContext,
    params.promptText,
    params.history,
    params.mode,
    params.useLocalCli
  );

  if (grounded.exposedContract) {
    await executeInProcessMcpTool(
      "baton_publish_update",
      { exposedContract: grounded.exposedContract },
      ctx
    );
  }

  return {
    reply: grounded.reply,
    exposedContract: grounded.exposedContract,
    toolCalls: ctx.toolCalls,
    delegatedTasks: ctx.delegatedTasks,
    peerQuestions: ctx.peerQuestions,
    peerPodsToWake: ctx.peerPodsToWake,
    traceLabel: grounded.traceLabel,
    replayed: grounded.replayed,
  };
}
