#!/usr/bin/env node
// Keep stdout exclusively for MCP frames. The dashboard imports the same tool schema.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { executeTool } from "./tool-executor.mjs";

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

/** Creates the CLI HTTP transport used by the shared, environment-agnostic tool executor. */
async function fetchJson(url, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (activeAuthToken && !headers.Authorization) headers.Authorization = `Bearer ${activeAuthToken}`;
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(25_000) });
  const text = await res.text();
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error(`Non-JSON response (${res.status}) from ${url}: ${text.slice(0, 160)}`); }
  if (!res.ok) throw new Error(parsed.error || `HTTP ${res.status} from ${url}`);
  return parsed;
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
          const result = await executeTool(toolName, toolArgs, (path, init) => fetchJson(`${serverUrl}${path}`, init), `${serverUrl}/dashboard`);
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
