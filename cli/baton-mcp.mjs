#!/usr/bin/env node
// Keep stdout exclusively for MCP frames. The dashboard imports the same tool schema.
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
 * Complete catalog of 10 MCP tools returned by `tools/list`.
 * Descriptions double as behavioral instructions for autonomous coding agents.
 */
const TOOLS = JSON.parse(fs.readFileSync(new URL("./tools.json", import.meta.url), "utf8"));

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
        suggestedReply: m.suggestedReply || null,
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
        resultSummary: t.resultSummary || null,
        actionHint: `Report progress with baton_complete_task({ nodeId: "${data.node.id}", taskId: "${t.id}", status: "in_progress", resultSummary: "..." }). Complete only after review.`,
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
    if (!args.nodeId || !taskId || !args.status || !resultSummary) {
      throw new Error("nodeId, taskId, status and resultSummary are required.");
    }
    const res = await fetchJson(
      `${serverUrl}/api/tasks/${encodeURIComponent(taskId)}/update`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId: args.nodeId,
          status: args.status,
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
