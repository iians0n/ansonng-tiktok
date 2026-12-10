#!/usr/bin/env node
/**
 * Baton Autonomous Stdio MCP Server (`baton mcp` / `node ./cli/baton-mcp.mjs`)
 * Zero-dependency Model Context Protocol server (JSON-RPC 2.0 over stdio)
 * giving Claude Code, Cursor, Codex, and Antigravity full autonomous access
 * to the Baton Orchestrator Brain:
 *   1. baton_sync_context   — Pull latest PM rules (auto-ACK) & peer inbox/answers before building
 *   2. baton_publish_update — Auto-update the Brain in real time with tasks, ADRs & exposed contracts
 *   3. baton_ask_peer       — Ask a live question directly to another parallel human-agent pod
 *   4. baton_reply_peer     — Answer another pod's question from live codebase truth
 *   5. baton_list_pods      — Discover all parallel pods, current tasks, contracts & open Q&As
 *   6. baton_log_dead_end   — Persist a ruled-out approach so no agent or human repeats it
 *   7. baton_get_handoff    — Compile a Dual-Mode Handoff (Human Brief + Agent Context Payload)
 */

import fs from "node:fs";
import { pathToFileURL } from "node:url";

const SERVER_INFO = {
  name: "baton-orchestrator",
  version: "3.0.0",
};

const PROTOCOL_VERSION = "2024-11-05";

function parseServerUrl(argv) {
  let url = process.env.BATON_URL || "http://localhost:3000";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--url" && argv[i + 1]) {
      url = argv[++i];
    }
  }
  return url.replace(/\/+$/, "");
}

const TOOLS = [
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
            "Your pod's node ID (from .baton/state.json or baton_list_pods, e.g. 'auth-service', 'checkout-engine').",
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
  {
    name: "baton_ask_peer",
    description:
      "Ask a live question directly to another human-agent pod working in parallel (e.g. asking Auth Service for an exact JWT claim or Checkout Engine for a Kafka event payload). Never guess cross-service contracts — ask the owning pod through Baton.",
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
  {
    name: "baton_post_space_message",
    description:
      "Post a message or threaded reply directly into the shared Human + Agent Space chat so teammates and parallel coding agents see your progress, questions, or test results live.",
    inputSchema: {
      type: "object",
      properties: {
        spaceId: {
          type: "string",
          description: "Target Space ID (defaults to 'space-checkout').",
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
          description: "Paired human owner name (e.g. 'Maya Lin').",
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
];

async function fetchJson(url, init = {}) {
  const res = await fetch(url, {
    ...init,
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

async function executeTool(serverUrl, name, args = {}) {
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

  if (name === "baton_post_space_message") {
    const bodyText = String(args.body || "").trim();
    if (!bodyText) throw new Error("body is required.");
    const authorName = String(args.authorName || "Claude Code").trim();
    const authorRole = args.humanOwner ? String(args.humanOwner).trim() : undefined;
    const nodeId = args.nodeId ? String(args.nodeId).trim() : undefined;
    const parentMessageId = args.parentMessageId
      ? String(args.parentMessageId).trim()
      : "";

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

    const spaceId = String(args.spaceId || "space-checkout").trim();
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

  throw new Error(`Unknown tool: ${name}`);
}

export function startMcpServer(argv = process.argv.slice(2)) {
  const serverUrl = parseServerUrl(argv);

  function writeMessage(msg) {
    process.stdout.write(`${JSON.stringify(msg)}\n`);
  }

  async function handleRequest(msg) {
    if (!msg || typeof msg !== "object") return;
    const { id, method, params } = msg;

    // JSON-RPC notifications (no id) require no response
    if (id === undefined || id === null) {
      return;
    }

    try {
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

      if (method === "ping") {
        writeMessage({ jsonrpc: "2.0", id, result: {} });
        return;
      }

      if (method === "tools/list") {
        writeMessage({
          jsonrpc: "2.0",
          id,
          result: { tools: TOOLS },
        });
        return;
      }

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

      writeMessage({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    } catch (err) {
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

  // Standard MCP stdio newline-delimited JSON-RPC 2.0 + optional Content-Length LSP framing (exact UTF-8 byte lengths)
  let byteBuf = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    const incoming = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "utf8");
    byteBuf = Buffer.concat([byteBuf, incoming]);

    while (byteBuf.length > 0) {
      if (byteBuf.subarray(0, 15).toString("utf8") === "Content-Length:") {
        const sepIdx = byteBuf.indexOf("\r\n\r\n");
        if (sepIdx === -1) break;
        const header = byteBuf.subarray(0, sepIdx).toString("utf8");
        const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
        const contentLen = lenMatch ? Number(lenMatch[1]) : 0;
        const bodyStart = sepIdx + 4;
        const bodyEnd = bodyStart + contentLen;
        if (byteBuf.length < bodyEnd) break;
        const bodyStr = byteBuf.subarray(bodyStart, bodyEnd).toString("utf8");
        byteBuf = byteBuf.subarray(bodyEnd);
        try {
          void handleRequest(JSON.parse(bodyStr));
        } catch {
          // ignore malformed frame
        }
        continue;
      }

      const nlIdx = byteBuf.indexOf(0x0a);
      if (nlIdx === -1) break;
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

// Allow running directly: `node ./cli/baton-mcp.mjs --url http://localhost:3000`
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
