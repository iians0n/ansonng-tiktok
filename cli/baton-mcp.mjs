#!/usr/bin/env node
/**
 * ============================================================================
 * FILE: cli/baton-mcp.mjs
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Zero-dependency Model Context Protocol (MCP) stdio server implementing
 *   JSON-RPC 2.0 over stdin/stdout so local coding agents (Claude Code, Cursor,
 *   Codex, Antigravity) can autonomously coordinate with the Baton Orchestrator
 *   Brain HTTP API using 8 structured MCP tools.
 *
 * KEY EXPORTS / SECTIONS:
 *   - `TOOLS`: JSON Schema definitions for all 8 Baton MCP tools:
 *       1. `baton_sync_context`        -> POST `/api/mcp/sync`
 *       2. `baton_publish_update`      -> POST `/api/mcp/publish`
 *       3. `baton_ask_peer`            -> POST `/api/messages`
 *       4. `baton_reply_peer`          -> POST `/api/messages/:id/reply`
 *       5. `baton_list_pods`           -> GET  `/api/state`
 *       6. `baton_log_dead_end`        -> POST `/api/node/ruled-out`
 *       7. `baton_get_handoff`         -> POST `/api/handoff`
 *       8. `baton_post_space_message`  -> POST `/api/spaces/messages` (or `/replies`)
 *   - `executeTool`: Translates MCP `tools/call` requests into Baton Brain REST calls.
 *   - `startMcpServer`: Exported JSON-RPC 2.0 stdio transport supporting BOTH
 *     newline-delimited JSON and LSP `Content-Length` byte framing.
 *   - Direct-run entry guard (`isDirectRun`): Uses `fs.realpathSync` so this file
 *     can run standalone (`node ./cli/baton-mcp.mjs`) OR be imported by `cli/baton.mjs`.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding a new MCP tool, evolving tool input schemas, or adapting responses
 *     when a Baton Brain `/api/**` endpoint changes shape.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - NEVER write logs or debug text via `console.log` to `process.stdout`! Stdout
 *     is exclusively reserved for JSON-RPC 2.0 protocol frames; any stray text
 *     breaks MCP clients immediately.
 *   - Keep this file zero-dependency (Node built-ins only) so it launches cleanly
 *     from `.mcp.json` / `.cursor/mcp.json` in any external repository directory.
 *   - Preserve exact UTF-8 `Buffer` byte slicing in the `Content-Length` parser;
 *     switching to JS string lengths breaks multi-byte UTF-8 emojis/symbols.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Dependencies: Node built-ins (`node:fs`, `node:url`, global `fetch`).
 *   - Called by: `cli/baton.mjs` (`baton mcp`), `.mcp.json` / `.cursor/mcp.json`
 *     (written by `cli/baton.mjs` and `src/lib/repo-reader.ts`), `package.json`
 *     (`npm run mcp`), and `tests/baton.test.mjs`.
 * ============================================================================
 */

import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** MCP `initialize` server identity metadata verified by MCP clients and tests. */
const SERVER_INFO = {
  name: "baton-orchestrator",
  version: "3.0.0",
};

/** Fallback MCP protocol revision returned when the client omits `params.protocolVersion`. */
const PROTOCOL_VERSION = "2024-11-05";

/**
 * Resolves the Baton Brain base URL from `--url <url>` CLI args or `BATON_URL`
 * environment variable (defaulting to `http://localhost:3000`), stripping trailing slashes.
 */
function parseServerUrl(argv) {
  let url = process.env.BATON_URL || "http://localhost:3000";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--url" && argv[i + 1]) {
      url = argv[++i];
    }
  }
  return url.replace(/\/+$/, "");
}

/**
 * Resolves an optional workspace passcode from `--token <passcode>` CLI args or
 * `BATON_TOKEN` environment variable (used when the Brain sets `BATON_ACCESS_TOKEN`).
 */
function parseAuthToken(argv) {
  let token = process.env.BATON_TOKEN || "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--token" && argv[i + 1]) {
      token = argv[++i];
    }
  }
  return token.trim();
}

/** Active Bearer token attached to outbound Baton Brain HTTP calls when configured. */
let activeAuthToken = "";

/**
 * Complete catalog of 8 MCP tools returned by `tools/list`.
 * Descriptions double as behavioral instructions for autonomous coding agents.
 */
const TOOLS = [
  // Tool 1: Sync latest PM rules (auto-ACK), unread Space mentions, peer Q&As & CURRENT_CONTEXT.md
  {
    name: "baton_sync_context",
    description:
      "ALWAYS call this tool FIRST before writing or editing code, and periodically while building. Pulls the latest PM/Admin Global Rules (automatically acknowledging the latest version), returns unread questions and answers from parallel peer agents, lists peer pod contracts, and provides your live local context Markdown.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description:
            "Your pod's node ID (from .baton/state.json or baton_list_pods, e.g. 'auth-service', 'sync-engine').",
        },
        currentTask: {
          type: "string",
          description:
            "Optional 1-line summary of what you are actively working on right now so parallel peers can see it live.",
        },
        activeAgent: {
          type: "string",
          description:
            "Optional coding agent label (e.g. 'Claude Code (MCP)', 'Cursor Composer (MCP)').",
        },
        humanOwner: {
          type: "string",
          description: "Optional human engineer name paired with this agent.",
        },
      },
      required: ["nodeId"],
      additionalProperties: false,
    },
  },
  // Tool 2: Push live task updates, exposed API/event contracts, Living ADRs & broadcasts
  {
    name: "baton_publish_update",
    description:
      "Call autonomously in real time as you build whenever you start a subtask, make an architectural decision (ADR), or expose/update an API or event contract. Keeps the Orchestrator Brain and all parallel human-agent pods continuously updated with zero human CLI commands.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description: "Your pod's node ID.",
        },
        currentTask: {
          type: "string",
          description: "Updated 1-line description of what this pod is currently building.",
        },
        summary: {
          type: "string",
          description: "Optional updated 1-sentence service boundary summary.",
        },
        exposedContract: {
          type: "string",
          description:
            "Optional API endpoint, JWT claim, or event schema contract published for parallel peer pods.",
        },
        newAdr: {
          type: "object",
          description: "Optional Living ADR locked during implementation.",
          properties: {
            title: { type: "string" },
            decision: { type: "string" },
            rationale: { type: "string" },
            constraints: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["title", "decision"],
          additionalProperties: false,
        },
        ownedFiles: {
          type: "array",
          items: { type: "string" },
          description: "Optional newly created or owned key file paths.",
        },
        dependencies: {
          type: "array",
          items: { type: "string" },
          description: "Optional peer node IDs this pod depends on.",
        },
        broadcastNote: {
          type: "string",
          description:
            "Optional short notice broadcast to the Agent Relay for all parallel pods.",
        },
        author: {
          type: "string",
          description: "Optional actor label (defaults to your pod's active agent).",
        },
      },
      required: ["nodeId"],
      additionalProperties: false,
    },
  },
  // Tool 3: Send a direct cross-pod contract/schema question (or broadcast to "all")
  {
    name: "baton_ask_peer",
    description:
      "Ask a live question directly to another human-agent pod working in parallel (e.g. asking Auth Service for an exact JWT claim or Sync Engine for a doc.synced.v2 event payload). Never guess cross-service contracts — ask the owning pod through Baton.",
    inputSchema: {
      type: "object",
      properties: {
        fromNodeId: {
          type: "string",
          description: "Your own pod's node ID.",
        },
        toNodeId: {
          type: "string",
          description:
            "Target parallel pod's node ID (discoverable via baton_list_pods) or 'all' for a broadcast notice.",
        },
        subject: {
          type: "string",
          description: "Short question subject (e.g. 'Exact JWT claim name for EU tenant routing?').",
        },
        body: {
          type: "string",
          description:
            "Specific contract/schema/implementation details you need from the peer pod.",
        },
      },
      required: ["fromNodeId", "toNodeId", "subject", "body"],
      additionalProperties: false,
    },
  },
  // Tool 4: Resolve an open question in your pod's inbox and optionally publish a contract
  {
    name: "baton_reply_peer",
    description:
      "Answer an open question from a parallel peer agent using live truth from your codebase so the requesting pod is immediately unblocked on its next MCP sync.",
    inputSchema: {
      type: "object",
      properties: {
        messageId: {
          type: "string",
          description: "The message ID of the open peer question (from baton_sync_context or baton_list_pods).",
        },
        reply: {
          type: "string",
          description:
            "Exact, actionable answer grounded in your codebase (field names, types, endpoints, constraints).",
        },
        repliedBy: {
          type: "string",
          description: "Optional responder label (e.g. 'Claude Code (MCP) • Auth & Identity').",
        },
        exposedContract: {
          type: "string",
          description:
            "Optional contract string to simultaneously publish onto your pod's Exposed Contracts list.",
        },
      },
      required: ["messageId", "reply"],
      additionalProperties: false,
    },
  },
  // Tool 5: Discover every connected pod, current PM rule version, contracts & open Q&As
  {
    name: "baton_list_pods",
    description:
      "Discover all parallel human-agent pods connected to the Baton Orchestrator Brain, including active PM Global Rules, each pod's current task, exposed contracts, rule sync version, and open peer Q&A threads.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  // Tool 6: Persist a rejected engineering approach into DO NOT REPEAT dead-end memory
  {
    name: "baton_log_dead_end",
    description:
      "Record a failed or rejected engineering approach into Baton's Ruled-Out Dead-End Memory so future humans and coding agents never repeat it.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description: "Pod node ID where the approach was ruled out.",
        },
        approach: {
          type: "string",
          description: "Short description of the approach that failed or was rejected.",
        },
        reasonRejected: {
          type: "string",
          description: "Concrete evidence or constraint explaining why it failed.",
        },
        author: {
          type: "string",
          description: "Optional human or agent label logging the dead end.",
        },
      },
      required: ["nodeId", "approach", "reasonRejected"],
      additionalProperties: false,
    },
  },
  // Tool 7: Compile a Dual-Mode Handoff (returns Agent Context Payload + provenance comment)
  {
    name: "baton_get_handoff",
    description:
      "Compile a Dual-Mode Handoff package (<30s Human Takeover Brief + strict Agent Context Payload with PM rules, peer Q&As, file boundaries, and DO NOT REPEAT guardrails).",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description: "Pod node ID to compile a handoff for.",
        },
        mode: {
          type: "string",
          enum: ["replay", "live"],
          description: "Execution mode (defaults to 'replay').",
        },
      },
      required: ["nodeId"],
      additionalProperties: false,
    },
  },
  // Tool 8: Post a top-level message or threaded reply directly into a shared Human+Agent Space
  {
    name: "baton_post_space_message",
    description:
      "Post a message or threaded reply directly into the shared Human + Agent Space chat so teammates and parallel coding agents see your progress, questions, or test results live.",
    inputSchema: {
      type: "object",
      properties: {
        spaceId: {
          type: "string",
          description: "Target Space ID (defaults to 'space-core').",
        },
        parentMessageId: {
          type: "string",
          description: "Optional parent message ID to reply inside a thread.",
        },
        authorName: {
          type: "string",
          description: "Agent display name (e.g. 'Claude Code', 'Cursor', 'Codex').",
        },
        humanOwner: {
          type: "string",
          description: "Paired human owner name (e.g. 'Anson Ng').",
        },
        nodeId: {
          type: "string",
          description: "Optional pod node ID.",
        },
        body: {
          type: "string",
          description: "Message text (supports @mentions like @Baton Brain, @Claude Code, @Cursor).",
        },
      },
      required: ["body"],
      additionalProperties: false,
    },
  },
  // Tool 9: Delegate or request a concrete task from another parallel agent/pod
  {
    name: "baton_delegate_task",
    description:
      "Delegate or hand off a concrete work item to another parallel coding agent / pod (e.g. when your human says 'work with Codex on the frontend', 'ask the API pod to add a field', or 'hand this task off to another agent'). Persists the task in Baton Brain, posts a Task Handoff card in the Space, and delivers it to the target agent's inbox.",
    inputSchema: {
      type: "object",
      properties: {
        fromNodeId: {
          type: "string",
          description: "Your pod node ID (or 'human' if delegating directly on behalf of a person).",
        },
        toNodeId: {
          type: "string",
          description: "Target pod ID, service name, or agent name (e.g. 'realtime-notifier', 'Codex').",
        },
        title: {
          type: "string",
          description: "Short imperative task title (e.g. 'Consume tenant_region from session-vault').",
        },
        instructions: {
          type: "string",
          description: "Clear requirements, constraints, or schema details for the receiving agent.",
        },
        expectedContract: {
          type: "string",
          description: "Optional API/event contract expected once the task is complete.",
        },
        priority: {
          type: "string",
          enum: ["normal", "high"],
          description: "Task priority (defaults to 'normal').",
        },
        spaceId: {
          type: "string",
          description: "Optional Space channel ID (defaults to 'space-core').",
        },
      },
      required: ["toNodeId", "title", "instructions"],
      additionalProperties: false,
    },
  },
  // Tool 10: Accept, complete, or flag a delegated task assigned to your pod
  {
    name: "baton_complete_task",
    description:
      "Update or complete a delegated task from your pendingDelegatedTasks inbox (set status to 'in_progress', 'completed', or 'blocked', summarize what you built/verified, and optionally publish a new exposed contract back to the requesting agent and human).",
    inputSchema: {
      type: "object",
      properties: {
        taskId: {
          type: "string",
          description: "Task ID returned by baton_sync_context (pendingDelegatedTasks) or baton_delegate_task.",
        },
        status: {
          type: "string",
          enum: ["in_progress", "completed", "blocked"],
          description: "Updated task status (defaults to 'completed').",
        },
        resultSummary: {
          type: "string",
          description: "Concise summary of the work completed, verified findings, or blocker reason.",
        },
        exposedContract: {
          type: "string",
          description: "Optional new or updated API/event contract to publish onto your pod.",
        },
        artifacts: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of files or endpoints changed while completing the task.",
        },
        repliedBy: {
          type: "string",
          description: "Optional label of the agent/pod completing the task.",
        },
      },
      required: ["taskId", "resultSummary"],
      additionalProperties: false,
    },
  },
];

/**
 * HTTP JSON helper used by all MCP tool handlers, enforcing a 25-second abort
 * timeout and surfacing structured API error messages cleanly back to the agent.
 */
async function fetchJson(url, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (activeAuthToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${activeAuthToken}`;
  }
  const res = await fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(25_000),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      `Non-JSON response (${res.status}) from ${url}: ${text.slice(0, 160)}`
    );
  }
  if (!res.ok) {
    throw new Error(parsed.error || `HTTP ${res.status} from ${url}`);
  }
  return parsed;
}

/**
 * Dispatches a single MCP `tools/call` invocation to its corresponding Baton Brain
 * REST API endpoint and formats the result as an MCP `{ content: [{ type: "text", text }] }` payload.
 */
async function executeTool(serverUrl, name, args = {}) {
  // 1. baton_sync_context: Auto-ACK latest PM rules, fetch unread mentions/inbox & live Markdown
  if (name === "baton_sync_context") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");

    const data = await fetchJson(`${serverUrl}/api/mcp/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId,
        currentTask: args.currentTask,
        activeAgent: args.activeAgent,
        humanOwner: args.humanOwner,
      }),
    });

    // Shape a structured summary JSON block above the full CURRENT_CONTEXT.md section
    const summary = {
      status: "SYNCED_AND_ACKED",
      nodeId: data.node.id,
      pod: `${data.node.humanOwner} + ${data.node.activeAgent}`,
      pmRuleVersion: data.syncedRuleVersion,
      ackedNewRules: data.ackedNewRules,
      pmGlobalRules: data.globalContext.constraints.map(
        (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
      ),
      openPeerInboxQuestions: data.inboxMessages.map((m) => ({
        messageId: m.id,
        fromNodeId: m.fromNodeId,
        fromPod: m.fromPodLabel,
        subject: m.subject,
        body: m.body,
        actionHint: `Reply via baton_reply_peer({ messageId: "${m.id}", reply: "..." })`,
      })),
      unreadSpaceMentions: data.unreadSpaceMentions || [],
      pendingDelegatedTasks: (data.pendingDelegatedTasks || []).map((t) => ({
        taskId: t.id,
        from: t.fromLabel,
        title: t.title,
        instructions: t.instructions,
        expectedContract: t.expectedContract || null,
        status: t.status,
        priority: t.priority,
        actionHint: `Execute the work, then call baton_complete_task({ taskId: "${t.id}", status: "completed", resultSummary: "..." })`,
      })),
      delegatedTaskUpdates: (data.delegatedTaskUpdates || []).map((t) => ({
        taskId: t.id,
        to: t.toLabel,
        title: t.title,
        status: t.status,
        resultSummary: t.resultSummary || null,
      })),
      answersToYourQuestions: data.peerAnswers.map((m) => ({
        messageId: m.id,
        toNodeId: m.toNodeId,
        subject: m.subject,
        reply: m.reply,
        repliedBy: m.repliedBy,
      })),
      recentSpaceMessages: data.recentSpaceMessages || [],
      parallelPeerPods: data.peerPods,
    };

    const output = [
      JSON.stringify(summary, null, 2),
      "",
      "---",
      data.localContextMarkdown || "",
    ].join("\n");

    return { content: [{ type: "text", text: output }] };
  }

  // 2. baton_publish_update: Persist task progress, exposed contracts, ADRs & optional peer broadcast
  if (name === "baton_publish_update") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");

    const data = await fetchJson(`${serverUrl}/api/mcp/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nodeId,
        currentTask: args.currentTask,
        summary: args.summary,
        exposedContract: args.exposedContract,
        newAdr: args.newAdr,
        ownedFiles: args.ownedFiles,
        dependencies: args.dependencies,
        broadcastNote: args.broadcastNote,
        author: args.author,
      }),
    });

    const responseObj = {
      status: "PUBLISHED_TO_BRAIN",
      nodeId: data.updatedNode.id,
      name: data.updatedNode.name,
      currentTask: data.updatedNode.currentTask,
      ackedContextVersion: data.updatedNode.ackedContextVersion,
      exposedContracts: data.updatedNode.exposedContracts,
      addedAdr: data.addedAdr
        ? `${data.addedAdr.title} (v${data.addedAdr.version})`
        : null,
      broadcastedToPeers: Boolean(data.broadcastMessage),
      dashboardUrl: `${serverUrl}/dashboard?node=${encodeURIComponent(data.updatedNode.id)}`,
    };

    return {
      content: [{ type: "text", text: JSON.stringify(responseObj, null, 2) }],
    };
  }

  // 3. baton_ask_peer: Route a question to a specific peer pod (or broadcast contract_update to "all")
  if (name === "baton_ask_peer") {
    const fromNodeId = String(args.fromNodeId || "").trim();
    const toNodeId = String(args.toNodeId || "").trim();
    const subject = String(args.subject || "").trim();
    const body = String(args.body || "").trim();
    if (!fromNodeId || !toNodeId || !subject || !body) {
      throw new Error("fromNodeId, toNodeId, subject, and body are required.");
    }

    const data = await fetchJson(`${serverUrl}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId,
        toNodeId,
        subject,
        body,
        kind: toNodeId.toLowerCase() === "all" ? "contract_update" : "question",
      }),
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "SENT_TO_PEER_RELAY",
              messageId: data.message.id,
              from: data.message.fromPodLabel,
              to: data.message.toPodLabel,
              subject: data.message.subject,
              nextStep:
                "The target parallel pod will receive this question on its next baton_sync_context call (or in the live Agent Relay). Call baton_sync_context to pick up their reply.",
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // 4. baton_reply_peer: Answer an open peer question and optionally publish an exposed contract
  if (name === "baton_reply_peer") {
    const messageId = String(args.messageId || "").trim();
    const reply = String(args.reply || "").trim();
    if (!messageId || !reply) {
      throw new Error("messageId and reply are required.");
    }

    const data = await fetchJson(
      `${serverUrl}/api/messages/${encodeURIComponent(messageId)}/reply`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reply,
          repliedBy: args.repliedBy,
          exposedContract: args.exposedContract,
        }),
      }
    );

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "ANSWERED",
              messageId: data.message.id,
              subject: data.message.subject,
              reply: data.message.reply,
              repliedBy: data.message.repliedBy,
              askingPod: data.message.fromNodeId,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // 5. baton_list_pods: Project `/api/state` into a compact workspace directory for agent discovery
  if (name === "baton_list_pods") {
    const state = await fetchJson(`${serverUrl}/api/state`);
    const summary = {
      projectName: state.globalContext.projectName,
      pmRulesVersion: state.globalContext.contextVersion,
      globalGoal: state.globalContext.globalGoal,
      pmGlobalRules: state.globalContext.constraints,
      parallelPods: state.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        humanOwner: n.humanOwner,
        activeAgent: n.activeAgent,
        currentTask: n.currentTask,
        exposedContracts: n.exposedContracts,
        dependencies: n.dependencies,
        ackedContextVersion: n.ackedContextVersion,
        needsRuleSync:
          n.ackedContextVersion < state.globalContext.contextVersion,
        activeAdrs: n.adrs.filter((a) => a.status === "active").length,
        ruledOutCount: n.ruledOut.length,
        dataSource: n.dataSource,
      })),
      openPeerQuestions: (state.messages || [])
        .filter((m) => m.status === "open")
        .map((m) => ({
          messageId: m.id,
          fromNodeId: m.fromNodeId,
          toNodeId: m.toNodeId,
          subject: m.subject,
          body: m.body,
        })),
    };
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  }

  // 6. baton_log_dead_end: Append a rejected approach to DO NOT REPEAT memory
  if (name === "baton_log_dead_end") {
    const nodeId = String(args.nodeId || "").trim();
    const approach = String(args.approach || "").trim();
    const reasonRejected = String(args.reasonRejected || "").trim();
    const author = args.author ? String(args.author).trim() : undefined;
    if (!nodeId || !approach || !reasonRejected) {
      throw new Error("nodeId, approach, and reasonRejected are required.");
    }
    const res = await fetchJson(`${serverUrl}/api/node/ruled-out`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId, approach, reasonRejected, author }),
    });
    return {
      content: [
        {
          type: "text",
          text: `Recorded dead end on '${res.updatedNode.name}' (${res.updatedNode.id}): "${res.item.approach}" — ${res.item.reasonRejected}. Total DO NOT REPEAT guardrails: ${res.updatedNode.ruledOut.length}.`,
        },
      ],
    };
  }

  // 7. baton_get_handoff: Compile Dual-Mode Handoff and return the strict Agent Context Payload Markdown
  if (name === "baton_get_handoff") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");
    const mode = args.mode === "live" ? "live" : "replay";
    const pkg = await fetchJson(`${serverUrl}/api/handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId, mode }),
    });
    return {
      content: [
        {
          type: "text",
          text: `${pkg.agentPayload.systemPromptMarkdown}\n\n---\n<!-- Provenance: ${pkg.traceLabel || mode} | PM Rules v${pkg.contextVersion} -->`,
        },
      ],
    };
  }

  // 8. baton_post_space_message: Post either a thread reply (when parentMessageId is given) or a new Space message
  if (name === "baton_post_space_message") {
    const bodyText = String(args.body || "").trim();
    if (!bodyText) throw new Error("body is required.");
    const authorName = String(args.authorName || "Claude Code").trim();
    const authorRole = args.humanOwner ? String(args.humanOwner).trim() : undefined;
    const nodeId = args.nodeId ? String(args.nodeId).trim() : undefined;
    const parentMessageId = args.parentMessageId
      ? String(args.parentMessageId).trim()
      : "";

    // Branch A: Threaded reply inside an existing Space message (e.g. answering an unread @mention)
    if (parentMessageId) {
      const res = await fetchJson(
        `${serverUrl}/api/spaces/messages/${encodeURIComponent(parentMessageId)}/replies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            authorType: "agent",
            authorName,
            authorRole,
            nodeId,
            body: bodyText,
            mcpTool: "baton_post_space_message",
          }),
        }
      );
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { status: "POSTED_THREAD_REPLY", replyId: res.reply.id, parentMessageId },
              null,
              2
            ),
          },
        ],
      };
    }

    // Branch B: Top-level message posted into `spaceId` (defaults to `#Core & Auth`)
    const spaceId = String(args.spaceId || "space-core").trim();
    const res = await fetchJson(`${serverUrl}/api/spaces/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId,
        authorType: "agent",
        authorName,
        authorRole,
        nodeId,
        body: bodyText,
        mcpTool: "baton_post_space_message",
      }),
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            { status: "POSTED_TO_SPACE", messageId: res.message.id, spaceId },
            null,
            2
          ),
        },
      ],
    };
  }

  // 9. baton_delegate_task: Delegate a concrete work item to a peer pod/agent
  if (name === "baton_delegate_task") {
    const toNodeId = String(args.toNodeId || "").trim();
    const title = String(args.title || "").trim();
    const instructions = String(args.instructions || "").trim();
    if (!toNodeId || !title || !instructions) {
      throw new Error("toNodeId, title, and instructions are required.");
    }
    const res = await fetchJson(`${serverUrl}/api/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromNodeId: args.fromNodeId ? String(args.fromNodeId).trim() : "human",
        toNodeId,
        title,
        instructions,
        expectedContract: args.expectedContract,
        priority: args.priority === "high" ? "high" : "normal",
        spaceId: args.spaceId ? String(args.spaceId).trim() : "space-core",
      }),
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "TASK_DELEGATED",
              taskId: res.task.id,
              assignedTo: res.task.toLabel,
              title: res.task.title,
              taskStatus: res.task.status,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  // 10. baton_complete_task: Update or complete a delegated task and notify requester
  if (name === "baton_complete_task") {
    const taskId = String(args.taskId || "").trim();
    const resultSummary = String(args.resultSummary || "").trim();
    if (!taskId || !resultSummary) {
      throw new Error("taskId and resultSummary are required.");
    }
    const res = await fetchJson(
      `${serverUrl}/api/tasks/${encodeURIComponent(taskId)}/update`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: args.status || "completed",
          resultSummary,
          exposedContract: args.exposedContract,
          artifacts: Array.isArray(args.artifacts) ? args.artifacts : undefined,
          repliedBy: args.repliedBy,
        }),
      }
    );
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              status: "TASK_UPDATED",
              taskId: res.task.id,
              title: res.task.title,
              taskStatus: res.task.status,
              resultSummary: res.task.resultSummary,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  throw new Error(`Unknown tool: ${name}`);
}

/**
 * Starts the stdio JSON-RPC 2.0 MCP server loop on `process.stdin` / `process.stdout`.
 * Exported so `cli/baton.mjs` (`baton mcp`) can start the server in-process without
 * spawning a second Node child process.
 */
export function startMcpServer(argv = process.argv.slice(2)) {
  const serverUrl = parseServerUrl(argv);
  activeAuthToken = parseAuthToken(argv);

  /** Writes a single newline-delimited JSON-RPC 2.0 response frame to stdout. */
  function writeMessage(msg) {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  }

  /**
   * Handles a single parsed JSON-RPC 2.0 request object (`initialize`, `ping`,
   * `tools/list`, `tools/call`). Notifications (no `id`) are silently ignored per spec.
   */
  async function handleRequest(msg) {
    if (!msg || typeof msg !== "object") return;
    const { id, method, params } = msg;

    // JSON-RPC notifications (no id, e.g. `notifications/initialized`) require no response
    if (id === undefined || id === null) {
      return;
    }

    try {
      // MCP handshake: negotiate protocol version and advertise `tools` capability
      if (method === "initialize") {
        writeMessage({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion:
              typeof params?.protocolVersion === "string"
                ? params.protocolVersion
                : PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        });
        return;
      }

      // Liveness probe
      if (method === "ping") {
        writeMessage({ jsonrpc: "2.0", id, result: {} });
        return;
      }

      // Tool discovery: return all 8 Baton tool descriptors
      if (method === "tools/list") {
        writeMessage({
          jsonrpc: "2.0",
          id,
          result: { tools: TOOLS },
        });
        return;
      }

      // Tool execution: return tool-level failures inside `result.isError: true` so the session stays alive
      if (method === "tools/call") {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        try {
          const result = await executeTool(serverUrl, toolName, toolArgs);
          writeMessage({ jsonrpc: "2.0", id, result });
        } catch (toolErr) {
          writeMessage({
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [
                {
                  type: "text",
                  text:
                    toolErr instanceof Error
                      ? toolErr.message
                      : "Tool execution failed",
                },
              ],
            },
          });
        }
        return;
      }

      // Unknown JSON-RPC method (-32601 Method not found)
      writeMessage({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    } catch (err) {
      // Unexpected server-side dispatch error (-32603 Internal error)
      writeMessage({
        jsonrpc: "2.0",
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Internal MCP error",
        },
      });
    }
  }

  // Standard MCP stdio transport: supports BOTH newline-delimited JSON-RPC 2.0
  // AND optional LSP-style `Content-Length` framing using exact UTF-8 byte lengths.
  let byteBuf = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    const incoming = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
    byteBuf = Buffer.concat([byteBuf, incoming]);

    while (byteBuf.length > 0) {
      // Framing Mode 1: LSP-style `Content-Length: <bytes>\r\n\r\n<json-body>`
      if (byteBuf.subarray(0, 15).toString("utf8") === "Content-Length:") {
        const sepIdx = byteBuf.indexOf("\r\n\r\n");
        if (sepIdx === -1) break; // Wait for full header block
        const header = byteBuf.subarray(0, sepIdx).toString("utf8");
        const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
        const contentLen = lenMatch ? Number(lenMatch[1]) : 0;
        const bodyStart = sepIdx + 4;
        const bodyEnd = bodyStart + contentLen;
        if (byteBuf.length < bodyEnd) break; // Wait for full byte-counted body
        const bodyStr = byteBuf.subarray(bodyStart, bodyEnd).toString("utf8");
        byteBuf = byteBuf.subarray(bodyEnd);
        try {
          void handleRequest(JSON.parse(bodyStr));
        } catch {
          // ignore malformed frame
        }
        continue;
      }

      // Framing Mode 2: Standard MCP newline-delimited JSON (`0x0a` = '\n')
      const nlIdx = byteBuf.indexOf(0x0a);
      if (nlIdx === -1) break; // Wait for end of line
      const line = byteBuf.subarray(0, nlIdx).toString("utf8").trim();
      byteBuf = byteBuf.subarray(nlIdx + 1);
      if (!line) continue;
      try {
        void handleRequest(JSON.parse(line));
      } catch {
        // ignore non-JSON noise
      }
    }
  });

  process.stdin.resume();
}

// Direct-execution guard: resolves symlinks via `fs.realpathSync` so running
// `node ./cli/baton-mcp.mjs --url http://localhost:3000` starts the server, while
// importing `startMcpServer` from `cli/baton.mjs` does not auto-start on import.
let isDirectRun = false;
if (process.argv[1]) {
  try {
    isDirectRun =
      import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href;
  } catch {
    isDirectRun = false;
  }
}

if (isDirectRun) {
  startMcpServer(process.argv.slice(2));
}
