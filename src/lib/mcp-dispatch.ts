import { NextRequest } from "next/server";
import { executeTool } from "../../cli/tool-executor.mjs";
import { GET as getState } from "@/app/api/state/route";
import { POST as sync } from "@/app/api/mcp/sync/route";
import { POST as publish } from "@/app/api/mcp/publish/route";
import { POST as messages } from "@/app/api/messages/route";
import { POST as replyPeer } from "@/app/api/messages/[id]/reply/route";
import { POST as ruledOut } from "@/app/api/node/ruled-out/route";
import { POST as handoff } from "@/app/api/handoff/route";
import { POST as spaceMessages } from "@/app/api/spaces/messages/route";
import { POST as spaceReplies } from "@/app/api/spaces/messages/[id]/replies/route";
import { POST as tasks } from "@/app/api/tasks/route";
import { POST as updateTask } from "@/app/api/tasks/[id]/update/route";

type Handler = (request: NextRequest, context: { params: Promise<{ id: string }> }) => Promise<Response>;

const staticHandlers: Record<string, Handler> = {
  "GET /api/state": getState,
  "POST /api/mcp/sync": sync,
  "POST /api/mcp/publish": publish,
  "POST /api/messages": messages,
  "POST /api/node/ruled-out": ruledOut,
  "POST /api/handoff": handoff,
  "POST /api/spaces/messages": spaceMessages,
  "POST /api/tasks": tasks,
};

function errorResult(error: unknown) {
  return {
    isError: true,
    content: [
      { type: "text" as const, text: error instanceof Error ? error.message : "Tool execution failed" },
    ],
  };
}

/**
 * Executes one of the original ten MCP tools directly against its Next route
 * handler. This intentionally has no network transport, token handling, or
 * externally configurable URL; the HTTP route owns authentication.
 */
export async function invokeWorkspaceTool(name: string, args: Record<string, unknown>) {
  const callApi = async (path: string, init: RequestInit = {}) => {
    const method = (init.method || "GET").toUpperCase();
    if (!path.startsWith("/api/") || path.includes("?") || path.includes("#") || path.includes("\\")) {
      throw new Error("Invalid internal route.");
    }
    const url = new URL(path, "http://baton-internal.invalid");
    if (url.origin !== "http://baton-internal.invalid") throw new Error("Invalid internal route.");
    const key = `${method} ${url.pathname}`;
    let handler = staticHandlers[key];
    let params = { id: "" };

    if (!handler && method === "POST") {
      let match = url.pathname.match(/^\/api\/messages\/([^/]+)\/reply$/);
      if (match) {
        handler = replyPeer;
        params = { id: safeRouteId(match[1]) };
      } else if ((match = url.pathname.match(/^\/api\/spaces\/messages\/([^/]+)\/replies$/))) {
        handler = spaceReplies;
        params = { id: safeRouteId(match[1]) };
      } else if ((match = url.pathname.match(/^\/api\/tasks\/([^/]+)\/update$/))) {
        handler = updateTask;
        params = { id: safeRouteId(match[1]) };
      }
    }
    if (!handler) throw new Error(`Unsupported internal route: ${method} ${url.pathname}`);

    const request = new NextRequest(url, {
      method,
      headers: init.headers,
      body: init.body,
    });
    const response = await handler(request, { params: Promise.resolve(params) });
    const text = await response.text();
    let parsed: any;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(
        `Non-JSON response (${response.status}) from ${url.pathname}: ${text.slice(0, 160)}`,
      );
    }
    if (!response.ok) throw new Error(parsed.error || `HTTP ${response.status} from ${url.pathname}`);
    return parsed;
  };

  try {
    return await executeTool(name, args || {}, callApi, "/dashboard");
  } catch (error) {
    return errorResult(error);
  }
}

function safeRouteId(encoded: string) {
  const id = decodeURIComponent(encoded);
  if (!id || id === "." || id === ".." || /[\\/]/.test(id)) {
    throw new Error("Invalid internal route parameter.");
  }
  return id;
}
