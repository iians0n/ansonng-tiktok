/**
 * ============================================================================
 * FILE: src/lib/agent-runtime.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Autonomous MCP tool-calling & reasoning runtime for Baton agents.
 *   Instead of requiring humans to invoke MCP tools or CLI commands manually,
 *   humans talk in plain English (e.g. "work with @Codex to align the schema
 *   and delegate the webhook consumer task to them") and this runtime lets the
 *   addressed agent:
 *     1. Reason over its own repository, contracts, live disk files, and PM rules;
 *     2. Execute real Baton MCP tools against SQLite (`baton_sync_context`,
 *        `baton_list_pods`, `baton_delegate_task`, `baton_complete_task`,
 *        `baton_ask_peer`, `baton_publish_update`, `baton_log_dead_end`,
 *        `baton_get_handoff`);
 *     3. Trigger an autonomous Hop-2 peer agent response whenever it delegates
 *        a task or asks a question to another pod (strictly capped at 2 hops so
 *        agents can never infinite-loop).
 *
 * MODES:
 *   - Live LLM Native Function Calling: When `GEMINI_API_KEY`, `OPENAI_API_KEY`,
 *     or `ANTHROPIC_API_KEY` is configured and `mode === "live"`, runs a real
 *     multi-turn tool-calling loop (up to 4 tool rounds) with full JSON tool
 *     schemas.
 *   - Deterministic Autonomous Tool Planner: Works out-of-the-box with zero
 *     paid API keys by extracting collaboration/delegation/dead-end/handoff
 *     intents and executing the exact same real MCP tool handlers against
 *     SQLite, grounded in live disk code via `generateGroundedAgentReply`.
 * ============================================================================
 */

import crypto from "node:crypto";
import {
  addActivityEvent,
  getAgentTask,
  getDomainNode,
  getGlobalContext,
  listAgentTasks,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveAgentTask,
  savePeerMessage,
  upsertDomainNode,
} from "./db";
import { compileHandoffPackage, generateGroundedAgentReply } from "./llm";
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
      "Complete or update an incoming delegated task assigned to your pod and notify the requester.",
    parameters: {
      type: "object",
      properties: {
        taskId: { type: "string", description: "Delegated task ID." },
        status: { type: "string", enum: ["in_progress", "completed", "blocked"] },
        resultSummary: { type: "string", description: "Summary of work done or verified findings." },
        exposedContract: { type: "string", description: "Optional newly published contract." },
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
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return null;
  const peers = allNodes.filter((n) => n.id !== selfId);
  return (
    peers.find((n) => n.id.toLowerCase() === q) ||
    peers.find((n) => n.name.toLowerCase() === q) ||
    peers.find((n) => shortAgentName(n).toLowerCase() === q) ||
    peers.find((n) => n.name.toLowerCase().includes(q)) ||
    peers.find((n) => n.activeAgent.toLowerCase().includes(q)) ||
    peers.find((n) => n.humanOwner.toLowerCase().includes(q)) ||
    null
  );
}

/** Finds all peer pods referenced by `@agent`, `@podName`, or pod ID inside a plain-English prompt. */
export function findReferencedPeerPods(
  prompt: string,
  allNodes: DomainNode[],
  selfId: string
): DomainNode[] {
  const lower = prompt.toLowerCase();
  const peers = allNodes.filter((n) => n.id !== selfId);
  const found: DomainNode[] = [];
  for (const peer of peers) {
    const agentShort = shortAgentName(peer).toLowerCase();
    const firstWord = agentShort.split(/\s+/)[0] || "";
    const matched =
      lower.includes(`@${agentShort}`) ||
      lower.includes(`@${peer.name.toLowerCase()}`) ||
      lower.includes(`@${peer.id.toLowerCase()}`) ||
      (firstWord.length >= 4 && lower.includes(`@${firstWord}`)) ||
      lower.includes(peer.id.toLowerCase()) ||
      lower.includes(peer.name.toLowerCase()) ||
      (firstWord.length >= 5 && new RegExp(`\\b${firstWord}\\b`, "i").test(prompt));
    if (matched) found.push(peer);
  }
  return found;
}

/** Mutable execution context shared across one agent's MCP tool-calling session. */
interface ToolExecContext {
  selfNode: DomainNode;
  globalContext: GlobalContext;
  spaceId: string;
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
        status: self.status === "rule_update" ? "active" : self.status,
        ackedContextVersion: ctx.globalContext.contextVersion,
        lastMcpSyncAt: now,
        dataSource: self.dataSource === "seeded" ? "mcp_live" : self.dataSource,
        updatedAt: now,
      };
      upsertDomainNode(updated);
      ctx.selfNode = updated;

      const pendingTasks = listAgentTasks(50).filter(
        (t) =>
          t.toNodeId === self.id &&
          (t.status === "pending" || t.status === "in_progress")
      );
      const openQuestions = listPeerMessages(50).filter(
        (m) => m.toNodeId === self.id && m.status === "open"
      );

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
        return { error: `Peer pod '${toQuery}' not found.` };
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
      if (!existing) {
        ctx.toolCalls.push({
          tool: "baton_complete_task",
          summary: `Task ${taskId} not found`,
          ok: false,
        });
        return { error: `Task '${taskId}' not found.` };
      }
      const nextStatus: AgentTask["status"] =
        args.status === "in_progress" || args.status === "blocked"
          ? args.status
          : "completed";
      const exposedContract =
        typeof args.exposedContract === "string" && args.exposedContract.trim()
          ? args.exposedContract.trim().slice(0, 240)
          : undefined;

      const updatedTask: AgentTask = {
        ...existing,
        status: nextStatus,
        resultSummary: resultSummary || existing.resultSummary,
        expectedContract: exposedContract || existing.expectedContract,
        updatedAt: now,
      };

      runInTransaction(() => {
        saveAgentTask(updatedTask);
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
          status: nextStatus === "completed" ? "active" : "building",
          exposedContracts: nextContracts.slice(0, 12),
          ackedContextVersion: ctx.globalContext.contextVersion,
          lastMcpSyncAt: now,
          updatedAt: now,
        };
        upsertDomainNode(nextSelf);
        ctx.selfNode = nextSelf;

        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: "peer_reply",
          title: `${shortSelf} ${nextStatus} task: ${updatedTask.title}`,
          detail: resultSummary || `Updated ${updatedTask.id} to ${nextStatus}.`,
          nodeIds: [self.id, existing.fromNodeId].filter((v) => v && v !== "human"),
          actor: `${shortSelf} (MCP Tool)`,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      });

      if (exposedContract) ctx.publishedContract = exposedContract;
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
        return { error: `Peer pod '${toQuery}' not found.` };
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
        self;
      const peers = allNodes.filter((n) => n.id !== target.id);
      const related = listPeerMessages(40).filter(
        (m) =>
          m.toNodeId === target.id ||
          m.fromNodeId === target.id ||
          m.toNodeId === "all"
      );
      const pkg = await compileHandoffPackage(
        target,
        ctx.globalContext,
        peers,
        related,
        "replay"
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
    `Use your Baton MCP tools directly whenever the human asks you to work with another agent, delegate a task, complete an assigned task, ask a peer pod, publish a contract, log a dead end, or compile a handoff. Never ask the human to type CLI commands. Keep your final reply crisp (2-5 lines) and grounded in the tool outputs.`,
  ].join("\n");

  const conversationText = history.length
    ? `${history
        .slice(-6)
        .map((h) => `${h.author}: ${h.body}`)
        .join("\n")}\n\nLatest request: ${promptText}`
    : promptText;

  // 1. Gemini native function calling (`functionDeclarations` / `functionCall` / `functionResponse`)
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const model = process.env.BATON_GEMINI_MODEL?.trim() || "gemini-2.5-flash";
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
  if (openaiKey) {
    const model = process.env.BATON_OPENAI_MODEL?.trim() || "gpt-4o-mini";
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
          body: JSON.stringify({ model, messages, tools, temperature: 0.2 }),
          signal: AbortSignal.timeout(20_000),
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
              traceLabel: `Live MCP Tool Loop (OpenAI ${model})`,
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
    .replace(/@[A-Za-z0-9._ -]+/g, "")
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
}): Promise<AgentTurnResult> {
  const ctx: ToolExecContext = {
    selfNode: params.targetNode,
    globalContext: params.globalContext,
    spaceId: params.spaceId,
    toolCalls: [],
    delegatedTasks: [],
    peerQuestions: [],
    peerPodsToWake: [],
  };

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
  const pendingTasks = (syncResult.pendingDelegatedTasks || []) as AgentTask[];
  const liveMatches = (syncResult.liveCodeMatches || []) as {
    file: string;
    line: number;
    snippet: string;
  }[];

  const narrativeParts: string[] = [];

  // Step B: If executing an incoming delegated task (Hop 2 OR human asked to check/complete pending tasks)
  const activeIncomingTask =
    (params.incomingTaskId ? getAgentTask(params.incomingTaskId) : null) ||
    (/(?:pending|delegated|assigned|incoming)\s+task|complete\s+(?:your|the)\s+task/i.test(
      params.promptText
    )
      ? pendingTasks[0] || null
      : null);

  if (activeIncomingTask) {
    const grounded = await generateGroundedAgentReply(
      ctx.selfNode,
      params.globalContext,
      params.promptText,
      params.history,
      params.mode,
      params.useLocalCli
    );
    const summaryText = grounded.reply;
    await executeInProcessMcpTool(
      "baton_complete_task",
      {
        taskId: activeIncomingTask.id,
        status: "completed",
        resultSummary: summaryText,
        exposedContract: grounded.exposedContract,
      },
      ctx
    );
    return {
      reply: `Picked up **${activeIncomingTask.title}** from ${activeIncomingTask.fromLabel} and marked it **completed**:\n${summaryText}`,
      exposedContract: grounded.exposedContract || ctx.publishedContract,
      toolCalls: ctx.toolCalls,
      delegatedTasks: ctx.delegatedTasks,
      peerQuestions: ctx.peerQuestions,
      peerPodsToWake: [],
      traceLabel: `Autonomous MCP Agent (${ctx.toolCalls.length} tools · ${grounded.traceLabel})`,
      replayed: grounded.replayed,
    };
  }

  // Step C: Detect peer collaboration / delegation / cross-agent question intent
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
