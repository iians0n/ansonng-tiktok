import { WebStandardStreamableHTTPServerTransport as Transport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getVersions } from "@/lib/db";
import { createTeamServer } from "@/lib/team-mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Session = {
  team: ReturnType<typeof createTeamServer>;
  transport: Transport;
  lastRequest: number;
  stream?: AbortSignal;
};

// Each client owns its own protocol session. Only the SQLite history is durable.
// Next may load this route more than once within one server process.
const state = globalThis as typeof globalThis & {
  batonConnections?: { sessions: Map<string, Session>; timer?: NodeJS.Timeout };
};
const connections = (state.batonConnections ??= {
  sessions: new Map<string, Session>(),
  timer: undefined,
});
const { sessions } = connections;
const idleTimeout = 30 * 60_000;

function forget(id: string) {
  sessions.delete(id);
  if (!sessions.size) {
    clearInterval(connections.timer);
    connections.timer = undefined;
  }
}

function poll() {
  let version: number | undefined;
  for (const [id, session] of sessions) {
    const listening = session.stream && !session.stream.aborted;
    if (!listening && Date.now() - session.lastRequest > idleTimeout) {
      forget(id);
      void session.team.server.close().catch(() => {});
    } else if (listening && session.team.subscribed) {
      try {
        version ??= getVersions().state;
        void session.team.notify(version).catch(() => session.transport.closeStandaloneSSEStream());
      } catch {
        // A busy database can be retried on the next tick.
      }
    }
  }
}

async function start() {
  const team = createTeamServer();
  const transport = new Transport({
    sessionIdGenerator: () => crypto.randomUUID(),
    maxRequestBodySize: 256 * 1024,
    enableJsonResponse: true,
    onsessioninitialized(id) {
      sessions.set(id, session);
      connections.timer ??= setInterval(poll, 1000).unref();
    },
    onsessionclosed: forget,
  });
  const session: Session = { team, transport, lastRequest: Date.now() };
  team.server.onclose = () => {
    if (transport.sessionId) forget(transport.sessionId);
  };
  await team.server.connect(transport);
  return session;
}

function failure(status: number, message: string) {
  return Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status });
}

async function handle(req: Request) {
  const id = req.headers.get("mcp-session-id");
  let session = id ? sessions.get(id) : undefined;
  if (id && !session) return failure(404, "Session expired. Initialize a new connection.");
  if (!session) {
    if (req.method !== "POST") return failure(400, "Initialize the MCP connection first.");
    if (sessions.size >= 128) return failure(503, "Workspace is at its connection limit.");
    session = await start();
  }
  session.lastRequest = Date.now();
  try {
    const response = await session.transport.handleRequest(req);
    if (req.method === "GET" && response.ok) session.stream = req.signal;
    return response;
  } finally {
    if (!session.transport.sessionId) await session.team.server.close();
  }
}

export async function POST(req: Request) {
  return handle(req);
}
export async function GET(req: Request) {
  return handle(req);
}
export async function DELETE(req: Request) {
  return handle(req);
}
