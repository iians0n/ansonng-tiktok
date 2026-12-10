#!/usr/bin/env node
/**
 * Baton Stdio MCP Server (`baton mcp` / `node ./cli/baton-mcp.mjs`)
 * Zero-dependency Model Context Protocol server (JSON-RPC 2.0 over stdio)
 * allowing Claude Code, Cursor, Codex, and Antigravity to autonomously query
 * the Baton Orchestrator Brain before writing code.
 */

import fs from "node:fs";
import { pathToFileURL } from "node:url";

const SERVER_INFO = {
  name: "baton-orchestrator",
  version: "2.0.0",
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
    name: "baton_list_services",
    description:
      "List all services registered in the Baton Orchestrator Brain, including global constraints, context version, status (SYNCED/PAUSED/CONFLICT/PENDING_REVIEW), owners, and active agents.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "baton_get_context",
    description:
      "Fetch the live architectural context for a service node: global constraints, active/conflicted Living ADRs, DO NOT REPEAT dead ends, adjacent service contracts, and rendered Markdown context.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description:
            "Service node ID or slug (e.g. 'auth-service', 'session-vault', 'checkout-engine').",
        },
      },
      required: ["nodeId"],
      additionalProperties: false,
    },
  },
  {
    name: "baton_check_status",
    description:
      "Pre-edit architectural safety check. Returns whether a service node is currently PAUSED by a blast-radius requirement shift, whether upstream dependencies are paused, and any active conflicts blocking code edits.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description: "Service node ID to verify before editing files.",
        },
      },
      required: ["nodeId"],
      additionalProperties: false,
    },
  },
  {
    name: "baton_get_handoff",
    description:
      "Compile a Dual-Mode Handoff package (Human Brief + strict Agent Context Payload with file boundaries and DO NOT REPEAT dead-end guardrails) for a service node.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description: "Service node ID to compile a handoff for.",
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
    name: "baton_log_dead_end",
    description:
      "Record a failed or rejected engineering approach into Baton's Ruled-Out Dead-End Memory so future humans and coding agents never repeat it.",
    inputSchema: {
      type: "object",
      properties: {
        nodeId: {
          type: "string",
          description: "Service node ID where the approach was ruled out.",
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
          description: "Optional human or agent name logging the dead end.",
        },
      },
      required: ["nodeId", "approach", "reasonRejected"],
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
    throw new Error(`Non-JSON response (${res.status}) from ${url}: ${text.slice(0, 160)}`);
  }
  if (!res.ok) {
    throw new Error(parsed.error || `HTTP ${res.status} from ${url}`);
  }
  return parsed;
}

async function executeTool(serverUrl, name, args = {}) {
  if (name === "baton_list_services") {
    const state = await fetchJson(`${serverUrl}/api/state`);
    const summary = {
      projectName: state.globalContext.projectName,
      contextVersion: state.globalContext.contextVersion,
      globalGoal: state.globalContext.globalGoal,
      constraints: state.globalContext.constraints,
      services: state.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        humanOwner: n.humanOwner,
        activeAgent: n.activeAgent,
        dependencies: n.dependencies,
        activeAdrs: n.adrs.filter((a) => a.status === "active").length,
        conflictedAdrs: n.adrs.filter((a) => a.status === "conflicted").length,
        ruledOutCount: n.ruledOut.length,
        dataSource: n.dataSource,
      })),
    };
    return {
      content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
    };
  }

  if (name === "baton_get_context") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");
    const data = await fetchJson(
      `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`
    );
    return {
      content: [{ type: "text", text: data.localContextMarkdown }],
    };
  }

  if (name === "baton_check_status") {
    const nodeId = String(args.nodeId || "").trim();
    if (!nodeId) throw new Error("nodeId is required.");
    const data = await fetchJson(
      `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`
    );
    const verdict = {
      nodeId: data.node.id,
      name: data.node.name,
      status: data.node.status,
      safeToEdit: data.node.status !== "paused",
      paused: data.paused,
      contextVersion: data.globalContext.contextVersion,
      conflictedAdrs: data.conflictedAdrs.map((a) => ({
        id: a.id,
        title: a.title,
        version: a.version,
        conflictReason: a.conflictReason,
        proposedResolution: a.proposedResolution,
      })),
      upstreamPaused: data.upstreamPaused,
      ruledOutGuardrails: data.node.ruledOut.map(
        (r) => `${r.approach} (${r.reasonRejected})`
      ),
      dashboardUrl: `${serverUrl}/dashboard?node=${encodeURIComponent(data.node.id)}`,
    };
    return {
      content: [{ type: "text", text: JSON.stringify(verdict, null, 2) }],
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
          text: `${pkg.agentPayload.systemPromptMarkdown}\n\n---\n<!-- Provenance: ${pkg.traceLabel || mode} | Context v${pkg.contextVersion} -->`,
        },
      ],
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

    // Notifications (no id) require no response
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

  // Parse newline-delimited JSON-RPC 2.0 (standard MCP stdio transport)
  // and tolerate optional Content-Length headers for LSP-style clients using exact UTF-8 byte lengths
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
