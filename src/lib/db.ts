import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { buildGraphEdges, generateMermaidDiagram } from "./mermaid";
import { detectLocalRuntimeStatus } from "./repo-reader";
import {
  createSeedChatMessages,
  createSeedEvents,
  createSeedGlobalContext,
  createSeedMessages,
  createSeedNodes,
  createSeedSpaces,
} from "./seed";
import type {
  ActivityEvent,
  AgentTask,
  ChatMessage,
  ChatReply,
  DomainNode,
  GlobalContext,
  HandoffPackage,
  LlmStatus,
  PeerMessage,
  Space,
  ToolTraceEntry,
  WorkspaceStateResponse,
} from "./types";

/**
 * Attach the SQLite singleton handle to `globalThis` so Next.js dev hot-reloads
 * reuse the existing open connection instead of leaking file descriptors.
 */
const globalForDb = globalThis as unknown as {
  __batonDb?: Database.Database;
};

/**
 * Resolves the SQLite database file path.
 * Uses `BATON_DB_PATH` when set (e.g. isolated temp DBs in `tests/baton.test.mjs`),
 * defaulting to `<cwd>/data/baton.db`.
 */
function getDbPath(): string {
  if (process.env.BATON_DB_PATH) {
    return path.resolve(process.env.BATON_DB_PATH);
  }
  return path.join(process.cwd(), "data", "baton.db");
}

/**
 * Configures SQLite pragmas for concurrent multi-agent access, creates core
 * tables if missing, and runs idempotent `ALTER TABLE` migrations on legacy v1 DBs.
 */
function initSchema(db: Database.Database): void {
  // @intent: Use local SQLite in WAL mode with busy_timeout so multiple parallel MCP agents and the live UI can read/write concurrently with zero DB setup.
  // @ruled-out: External cloud Postgres or OAuth-gated DB — breaks single-command clean-machine evaluation.
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");

  // Core schema:
  //   1. global_context   — Singleton PM/Admin goal, version counter, and JSON constraint array
  //   2. domain_nodes     — Connected Human+Agent pods with JSON-serialized contracts, ADRs, dead ends & snapshots
  //   3. peer_messages    — Asynchronous pod-to-pod Q&A and broadcast relay messages
  //   4. activity_events  — Chronological orchestration audit timeline
  //   5. handoff_cache    — Per-pod compiled Dual-Mode Handoff cache (invalidated on mutations)
  //   6. spaces           — Collaborative Space channels shown in the left navigation rail
  //   7. chat_messages    — Top-level Space messages (with parsed mentions & MCP tool metadata)
  //   8. chat_replies     — Threaded replies joined to chat_messages via parent_message_id
  db.exec(`
    CREATE TABLE IF NOT EXISTS global_context (
      id TEXT PRIMARY KEY,
      project_name TEXT NOT NULL,
      global_goal TEXT NOT NULL,
      context_version INTEGER NOT NULL DEFAULT 1,
      constraints_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS domain_nodes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      summary TEXT NOT NULL,
      status TEXT NOT NULL,
      human_owner TEXT NOT NULL,
      active_agent TEXT NOT NULL,
      repo_path TEXT,
      current_task TEXT NOT NULL DEFAULT '',
      exposed_contracts_json TEXT NOT NULL DEFAULT '[]',
      owned_files_json TEXT NOT NULL,
      dependencies_json TEXT NOT NULL,
      adrs_json TEXT NOT NULL,
      ruled_out_json TEXT NOT NULL,
      latest_snapshot_json TEXT,
      data_source TEXT NOT NULL,
      acked_context_version INTEGER NOT NULL DEFAULT 1,
      last_mcp_sync_at TEXT,
      created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS peer_messages (
      id TEXT PRIMARY KEY,
      from_node_id TEXT NOT NULL,
      from_pod_label TEXT NOT NULL,
      to_node_id TEXT NOT NULL,
      to_pod_label TEXT NOT NULL,
      kind TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      reply TEXT,
      replied_by TEXT,
      replied_at TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_events (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      node_ids_json TEXT NOT NULL,
      actor TEXT NOT NULL,
      execution_mode TEXT NOT NULL,
      replayed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS handoff_cache (
      node_id TEXT PRIMARY KEY,
      package_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS spaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      kind TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      visibility TEXT NOT NULL DEFAULT 'Team',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      space_id TEXT NOT NULL,
      author_type TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT,
      agent_kind TEXT,
      node_id TEXT,
      body TEXT NOT NULL,
      mentions_json TEXT NOT NULL DEFAULT '[]',
      mcp_tool TEXT,
      tool_calls_json TEXT NOT NULL DEFAULT '[]',
      highlight TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_replies (
      id TEXT PRIMARY KEY,
      parent_message_id TEXT NOT NULL,
      author_type TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_role TEXT,
      agent_kind TEXT,
      node_id TEXT,
      body TEXT NOT NULL,
      mcp_tool TEXT,
      tool_calls_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_tasks (
      id TEXT PRIMARY KEY,
      from_node_id TEXT NOT NULL,
      from_label TEXT NOT NULL,
      to_node_id TEXT NOT NULL,
      to_label TEXT NOT NULL,
      title TEXT NOT NULL,
      instructions TEXT NOT NULL,
      expected_contract TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'pending',
      result_summary TEXT,
      artifacts_json TEXT NOT NULL DEFAULT '[]',
      space_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Versions are durable across restarts. A chat reply or activity event changes
  // the dashboard, but cannot invalidate a handoff that never reads it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS workspace_versions (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state INTEGER NOT NULL DEFAULT 0, handoff INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS member_invites (
      invite_hash TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      team TEXT NOT NULL,
      invite_expires_at INTEGER NOT NULL,
      member_id TEXT,
      session_hash TEXT UNIQUE,
      session_expires_at INTEGER,
      revoked_at INTEGER
    );
    INSERT OR IGNORE INTO workspace_versions(id) VALUES (1);
    CREATE INDEX IF NOT EXISTS chat_recent ON chat_messages(created_at);
    CREATE INDEX IF NOT EXISTS space_recent ON chat_messages(space_id, created_at);
    CREATE INDEX IF NOT EXISTS replies_by_parent ON chat_replies(parent_message_id, created_at);
    CREATE INDEX IF NOT EXISTS questions_by_recipient ON peer_messages(to_node_id, status, created_at);
    CREATE INDEX IF NOT EXISTS tasks_by_recipient ON agent_tasks(to_node_id, status, created_at);
  `);

  // Graceful, idempotent column migrations so existing v1/v2 `baton.db` files upgrade cleanly in place
  const columns = db
    .prepare("PRAGMA table_info(domain_nodes)")
    .all() as { name: string }[];
  const colNames = new Set(columns.map((c) => c.name));

  if (!colNames.has("created_at")) {
    db.exec("ALTER TABLE domain_nodes ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
    db.exec("UPDATE domain_nodes SET created_at = updated_at WHERE created_at = ''");
  }
  if (!colNames.has("current_task")) {
    db.exec("ALTER TABLE domain_nodes ADD COLUMN current_task TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has("exposed_contracts_json")) {
    db.exec("ALTER TABLE domain_nodes ADD COLUMN exposed_contracts_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!colNames.has("acked_context_version")) {
    db.exec("ALTER TABLE domain_nodes ADD COLUMN acked_context_version INTEGER NOT NULL DEFAULT 1");
    if (colNames.has("context_version")) {
      db.exec("UPDATE domain_nodes SET acked_context_version = context_version");
    }
  }
  if (!colNames.has("last_mcp_sync_at")) {
    db.exec("ALTER TABLE domain_nodes ADD COLUMN last_mcp_sync_at TEXT");
  }
  if (!colNames.has("repo_path")) {
    db.exec("ALTER TABLE domain_nodes ADD COLUMN repo_path TEXT");
  }

  const questionColumns = db.prepare("PRAGMA table_info(peer_messages)").all() as {name:string}[];
  for (const name of ["suggested_reply", "suggestion_source"]) {
    if (!questionColumns.some(c => c.name === name)) db.exec(`ALTER TABLE peer_messages ADD COLUMN ${name} TEXT`);
  }

  const chatMsgCols = new Set(
    (db.prepare("PRAGMA table_info(chat_messages)").all() as { name: string }[]).map((c) => c.name)
  );
  if (!chatMsgCols.has("tool_calls_json")) {
    db.exec("ALTER TABLE chat_messages ADD COLUMN tool_calls_json TEXT NOT NULL DEFAULT '[]'");
  }

  const chatReplyCols = new Set(
    (db.prepare("PRAGMA table_info(chat_replies)").all() as { name: string }[]).map((c) => c.name)
  );
  if (!chatReplyCols.has("tool_calls_json")) {
    db.exec("ALTER TABLE chat_replies ADD COLUMN tool_calls_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!chatMsgCols.has("trace_label")) db.exec("ALTER TABLE chat_messages ADD COLUMN trace_label TEXT");
  if (!chatReplyCols.has("trace_label")) db.exec("ALTER TABLE chat_replies ADD COLUMN trace_label TEXT");

  const inputs = ["domain_nodes", "global_context", "agent_tasks", "peer_messages"];
  for (const table of [...inputs, "spaces", "chat_messages", "chat_replies", "activity_events"]) {
    for (const action of ["INSERT", "UPDATE", "DELETE"]) {
      const affectsHandoff = inputs.includes(table);
      // Compare content fields, ignoring last_mcp_sync_at and updated_at heartbeats.
      const when = table === "domain_nodes" && action === "UPDATE"
        ? "WHEN " + [...new Set([...colNames, "acked_context_version", "repo_path", "current_task", "exposed_contracts_json"])]
            .filter(k => !["updated_at", "last_mcp_sync_at"].includes(k))
            .map(k => `OLD."${k}" IS NOT NEW."${k}"`).join(" OR ")
        : "";
      db.exec(`CREATE TRIGGER IF NOT EXISTS bump_${table}_${action} AFTER ${action} ON ${table}
        ${when} BEGIN
          UPDATE workspace_versions SET state = state + 1${affectsHandoff ? ", handoff = handoff + 1" : ""} WHERE id = 1;
        END;`);
    }
  }
}

export function getVersions(): {state: number; handoff: number} {
  return getDb().prepare("SELECT state, handoff FROM workspace_versions WHERE id = 1").get() as {state: number; handoff: number};
}

export const isDemo = () => ["1", "true"].includes(process.env.BATON_DEMO_MODE || "");

/**
 * Lazily opens, initializes, and seeds the singleton SQLite database connection.
 * If an older pre-Spaces database already has `global_context` rows but zero `spaces`,
 * backfills only the collaborative Spaces tables without wiping existing pods.
 */
export function getDb(): Database.Database {
  if (globalForDb.__batonDb) {
    return globalForDb.__batonDb;
  }

  const dbPath = getDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  initSchema(db);

  const row = db
    .prepare("SELECT COUNT(*) as count FROM global_context")
    .get() as { count: number };

  if (row.count === 0) {
    seedDatabase(db, isDemo() ? "real_repos" : "empty");
  } else {
    // Existing pre-Spaces DB: backfill default channels non-destructively
    const spacesRow = db
      .prepare("SELECT COUNT(*) as count FROM spaces")
      .get() as { count: number };
    if (spacesRow.count === 0) {
      seedSpacesOnly(db, "empty");
    }
  }

  globalForDb.__batonDb = db;
  return db;
}

/**
 * Non-destructively (`INSERT OR IGNORE`) populates `spaces`, `chat_messages`, and
 * `chat_replies` inside a single SQLite transaction when upgrading an older database.
 */
function seedSpacesOnly(
  db: Database.Database,
  profile: "real_repos" | "empty"
): void {
  const spaces = createSeedSpaces(profile);
  const chatMsgs = createSeedChatMessages(profile);
  const insertSpace = db.prepare(
    `INSERT OR IGNORE INTO spaces (id, name, description, kind, pinned, visibility, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertMsg = db.prepare(
    `INSERT OR IGNORE INTO chat_messages (
      id, space_id, author_type, author_name, author_role, agent_kind,
      node_id, body, mentions_json, mcp_tool, highlight, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertReply = db.prepare(
    `INSERT OR IGNORE INTO chat_replies (
      id, parent_message_id, author_type, author_name, author_role,
      agent_kind, node_id, body, mcp_tool, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const tx = db.transaction(() => {
    for (const s of spaces) {
      insertSpace.run(
        s.id,
        s.name,
        s.description,
        s.kind,
        s.pinned ? 1 : 0,
        s.visibility,
        s.createdAt
      );
    }
    for (const m of chatMsgs) {
      insertMsg.run(
        m.id,
        m.spaceId,
        m.authorType,
        m.authorName,
        m.authorRole || null,
        m.agentKind || null,
        m.nodeId || null,
        m.body,
        JSON.stringify(m.mentions || []),
        m.mcpTool || null,
        m.highlight || null,
        m.createdAt
      );
      for (const r of m.replies || []) {
        insertReply.run(
          r.id,
          r.parentMessageId,
          r.authorType,
          r.authorName,
          r.authorRole || null,
          r.agentKind || null,
          r.nodeId || null,
          r.body,
          r.mcpTool || null,
          r.createdAt
        );
      }
    }
  });
  tx();
}

/**
 * Executes a synchronous multi-statement callback inside an atomic SQLite
 * `BEGIN ... COMMIT` transaction (auto-rolling back on thrown errors).
 * Used by API routes that atomically update global rules, pods, messages, and events together.
 */
export function runInTransaction<T>(fn: () => T): T {
  const db = getDb();
  const tx = db.transaction(fn);
  return tx();
}

/**
 * Atomically replaces workspace data and repopulates them from `src/lib/seed.ts`
 * for the requested profile (`"real_repos"` or `"empty"`).
 */
function seedDatabase(
  db: Database.Database,
  profile: "real_repos" | "empty"
): void {
  const ctx = createSeedGlobalContext(profile);
  const nodes = createSeedNodes(profile);
  const messages = createSeedMessages(profile);
  const events = createSeedEvents(profile);
  const spaces = createSeedSpaces(profile);
  const chatMsgs = createSeedChatMessages(profile);

  // Single transaction ensures concurrent readers never see a half-reset database
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM global_context").run();
    db.prepare("DELETE FROM domain_nodes").run();
    db.prepare("DELETE FROM peer_messages").run();
    db.prepare("DELETE FROM activity_events").run();
    db.prepare("DELETE FROM handoff_cache").run();
    db.prepare("DELETE FROM spaces").run();
    db.prepare("DELETE FROM chat_messages").run();
    db.prepare("DELETE FROM chat_replies").run();
    db.prepare("DELETE FROM agent_tasks").run();
    db.prepare("DELETE FROM member_invites").run();

    db.prepare(
      `INSERT INTO global_context (id, project_name, global_goal, context_version, constraints_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      ctx.id,
      ctx.projectName,
      ctx.globalGoal,
      ctx.contextVersion,
      JSON.stringify(ctx.constraints),
      ctx.updatedAt
    );

    const insertNode = db.prepare(
      `INSERT INTO domain_nodes (
        id, name, summary, status, human_owner, active_agent,
        current_task, exposed_contracts_json, owned_files_json,
        dependencies_json, adrs_json, ruled_out_json, latest_snapshot_json,
        data_source, acked_context_version, last_mcp_sync_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const node of nodes) {
      insertNode.run(
        node.id,
        node.name,
        node.summary,
        node.status,
        node.humanOwner,
        node.activeAgent,
        node.currentTask,
        JSON.stringify(node.exposedContracts),
        JSON.stringify(node.ownedFiles),
        JSON.stringify(node.dependencies),
        JSON.stringify(node.adrs),
        JSON.stringify(node.ruledOut),
        node.latestSnapshot ? JSON.stringify(node.latestSnapshot) : null,
        node.dataSource,
        node.ackedContextVersion,
        node.lastMcpSyncAt || null,
        node.createdAt,
        node.updatedAt
      );
    }

    const insertMsg = db.prepare(
      `INSERT INTO peer_messages (
        id, from_node_id, from_pod_label, to_node_id, to_pod_label,
        kind, subject, body, reply, replied_by, replied_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const msg of messages) {
      insertMsg.run(
        msg.id,
        msg.fromNodeId,
        msg.fromPodLabel,
        msg.toNodeId,
        msg.toPodLabel,
        msg.kind,
        msg.subject,
        msg.body,
        msg.reply || null,
        msg.repliedBy || null,
        msg.repliedAt || null,
        msg.status,
        msg.createdAt
      );
    }

    const insertEvent = db.prepare(
      `INSERT INTO activity_events (
        id, type, title, detail, node_ids_json, actor, execution_mode, replayed, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const evt of events) {
      insertEvent.run(
        evt.id,
        evt.type,
        evt.title,
        evt.detail,
        JSON.stringify(evt.nodeIds),
        evt.actor,
        evt.executionMode,
        evt.replayed ? 1 : 0,
        evt.createdAt
      );
    }

    const insertSpace = db.prepare(
      `INSERT INTO spaces (id, name, description, kind, pinned, visibility, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const s of spaces) {
      insertSpace.run(
        s.id,
        s.name,
        s.description,
        s.kind,
        s.pinned ? 1 : 0,
        s.visibility,
        s.createdAt
      );
    }

    const insertChat = db.prepare(
      `INSERT INTO chat_messages (
        id, space_id, author_type, author_name, author_role, agent_kind,
        node_id, body, mentions_json, mcp_tool, highlight, trace_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sample conversation', ?)`
    );
    const insertReply = db.prepare(
      `INSERT INTO chat_replies (
        id, parent_message_id, author_type, author_name, author_role,
        agent_kind, node_id, body, mcp_tool, trace_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Sample conversation', ?)`
    );
    for (const m of chatMsgs) {
      insertChat.run(
        m.id,
        m.spaceId,
        m.authorType,
        m.authorName,
        m.authorRole || null,
        m.agentKind || null,
        m.nodeId || null,
        m.body,
        JSON.stringify(m.mentions || []),
        m.mcpTool || null,
        m.highlight || null,
        m.createdAt
      );
      for (const r of m.replies || []) {
        insertReply.run(
          r.id,
          r.parentMessageId,
          r.authorType,
          r.authorName,
          r.authorRole || null,
          r.agentKind || null,
          r.nodeId || null,
          r.body,
          r.mcpTool || null,
          r.createdAt
        );
      }
    }
  });

  tx();
}

/** Fetches the singleton `GlobalContext` record (project goal, PM rule version, and constraints). */
export function getGlobalContext(): GlobalContext {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM global_context LIMIT 1")
    .get() as {
    id: string;
    project_name: string;
    global_goal: string;
    context_version: number;
    constraints_json: string;
    updated_at: string;
  };

  return {
    id: row.id,
    projectName: row.project_name,
    globalGoal: row.global_goal,
    contextVersion: row.context_version,
    constraints: JSON.parse(row.constraints_json),
    updatedAt: row.updated_at,
  };
}

/**
 * Upserts the singleton `GlobalContext` row and clears the ENTIRE `handoff_cache`
 * table because global PM rule changes affect every pod's compiled handoff payload.
 */
export function saveGlobalContext(ctx: GlobalContext): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO global_context (id, project_name, global_goal, context_version, constraints_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       project_name = excluded.project_name,
       global_goal = excluded.global_goal,
       context_version = excluded.context_version,
       constraints_json = excluded.constraints_json,
       updated_at = excluded.updated_at`
  ).run(
    ctx.id,
    ctx.projectName,
    ctx.globalGoal,
    ctx.contextVersion,
    JSON.stringify(ctx.constraints),
    ctx.updatedAt
  );
  // Invalidate every cached handoff so no pod serves stale PM Global Rules
  db.prepare("DELETE FROM handoff_cache").run();
}

/** Snake-case SQLite row shape returned from `SELECT * FROM domain_nodes`. */
interface RawNodeRow {
  id: string;
  name: string;
  summary: string;
  status: string;
  human_owner: string;
  active_agent: string;
  repo_path: string | null;
  current_task: string;
  exposed_contracts_json: string;
  owned_files_json: string;
  dependencies_json: string;
  adrs_json: string;
  ruled_out_json: string;
  latest_snapshot_json: string | null;
  data_source: string;
  acked_context_version: number;
  last_mcp_sync_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Normalizes raw DB status strings into the current v3 `NodeStatus` union,
 * mapping legacy v1 statuses (`paused`, `conflict`, `pending_review`) to `"rule_update"`.
 */
function normalizeNodeStatus(raw: string): DomainNode["status"] {
  if (raw === "building" || raw === "rule_update" || raw === "needs_input") {
    return raw;
  }
  if (raw === "paused" || raw === "conflict" || raw === "pending_review") {
    return "rule_update";
  }
  return "active";
}

/** Normalizes raw `data_source` column values into the `DataSource` union. */
function normalizeDataSource(raw: string): DomainNode["dataSource"] {
  if (raw === "real_cli" || raw === "mcp_live") return raw;
  return "seeded";
}

/** Converts a raw SQLite `domain_nodes` row (parsing JSON columns) into a typed `DomainNode`. */
function hydrateNode(row: RawNodeRow): DomainNode {
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    status: normalizeNodeStatus(row.status),
    humanOwner: row.human_owner,
    activeAgent: row.active_agent,
    repoPath: row.repo_path || undefined,
    currentTask: row.current_task || "",
    exposedContracts: JSON.parse(row.exposed_contracts_json || "[]"),
    ownedFiles: JSON.parse(row.owned_files_json || "[]"),
    dependencies: JSON.parse(row.dependencies_json || "[]"),
    adrs: JSON.parse(row.adrs_json || "[]"),
    ruledOut: JSON.parse(row.ruled_out_json || "[]"),
    latestSnapshot: row.latest_snapshot_json
      ? JSON.parse(row.latest_snapshot_json)
      : undefined,
    dataSource: normalizeDataSource(row.data_source),
    ackedContextVersion: row.acked_context_version || 1,
    lastMcpSyncAt: row.last_mcp_sync_at || undefined,
    createdAt: row.created_at || row.updated_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Lists all connected `DomainNode` pods in deterministic creation order.
 * INVARIANT: `ORDER BY created_at ASC, rowid ASC` ensures updates (`updated_at`)
 * never reorder pods and cause nodes to teleport in the radial React Flow layout.
 */
export function listDomainNodes(): DomainNode[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM domain_nodes ORDER BY created_at ASC, rowid ASC")
    .all() as RawNodeRow[];
  return rows.map(hydrateNode);
}

/** Looks up a single `DomainNode` by its slug `id`, returning `null` if not found. */
export function getDomainNode(id: string): DomainNode | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM domain_nodes WHERE id = ?")
    .get(id) as RawNodeRow | undefined;
  return row ? hydrateNode(row) : null;
}

/**
 * Inserts or updates a pod. Content changes advance the handoff revision.
 *
 * CRITICAL INVARIANT (`COALESCE` on `repo_path`):
 *   `repo_path = COALESCE(excluded.repo_path, domain_nodes.repo_path)` preserves an
 *   existing local disk repository path whenever subsequent MCP sync or publish calls
 *   omit `repoPath`, preventing accidental disconnection from live disk scanning.
 */
export function upsertDomainNode(node: DomainNode): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO domain_nodes (
      id, name, summary, status, human_owner, active_agent, repo_path,
      current_task, exposed_contracts_json, owned_files_json,
      dependencies_json, adrs_json, ruled_out_json, latest_snapshot_json,
      data_source, acked_context_version, last_mcp_sync_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      summary = excluded.summary,
      status = excluded.status,
      human_owner = excluded.human_owner,
      active_agent = excluded.active_agent,
      repo_path = COALESCE(excluded.repo_path, domain_nodes.repo_path),
      current_task = excluded.current_task,
      exposed_contracts_json = excluded.exposed_contracts_json,
      owned_files_json = excluded.owned_files_json,
      dependencies_json = excluded.dependencies_json,
      adrs_json = excluded.adrs_json,
      ruled_out_json = excluded.ruled_out_json,
      latest_snapshot_json = excluded.latest_snapshot_json,
      data_source = excluded.data_source,
      acked_context_version = excluded.acked_context_version,
      last_mcp_sync_at = excluded.last_mcp_sync_at,
      updated_at = excluded.updated_at`
  ).run(
    node.id,
    node.name,
    node.summary,
    node.status,
    node.humanOwner,
    node.activeAgent,
    node.repoPath || null,
    node.currentTask || "",
    JSON.stringify(node.exposedContracts || []),
    JSON.stringify(node.ownedFiles || []),
    JSON.stringify(node.dependencies || []),
    JSON.stringify(node.adrs || []),
    JSON.stringify(node.ruledOut || []),
    node.latestSnapshot ? JSON.stringify(node.latestSnapshot) : null,
    node.dataSource,
    node.ackedContextVersion,
    node.lastMcpSyncAt || null,
    node.createdAt || node.updatedAt,
    node.updatedAt
  );

}

/** Snake-case SQLite row shape returned from `SELECT * FROM peer_messages`. */
interface RawMessageRow {
  id: string;
  from_node_id: string;
  from_pod_label: string;
  to_node_id: string;
  to_pod_label: string;
  kind: PeerMessage["kind"];
  subject: string;
  body: string;
  reply: string | null;
  replied_by: string | null;
  suggested_reply: string | null;
  suggestion_source: string | null;
  replied_at: string | null;
  status: PeerMessage["status"];
  created_at: string;
}

/** Converts a raw SQLite `peer_messages` row into a camelCase `PeerMessage`. */
function hydrateMessage(r: RawMessageRow): PeerMessage {
  return {
    id: r.id,
    fromNodeId: r.from_node_id,
    fromPodLabel: r.from_pod_label,
    toNodeId: r.to_node_id,
    toPodLabel: r.to_pod_label,
    kind: r.kind,
    subject: r.subject,
    body: r.body,
    reply: r.reply || undefined,
    repliedBy: r.replied_by || undefined,
    suggestedReply: r.status === "open" ? r.suggested_reply || undefined : undefined,
    suggestionSource: r.status === "open" ? r.suggestion_source || undefined : undefined,
    repliedAt: r.replied_at || undefined,
    status: r.status,
    createdAt: r.created_at,
  };
}

/** Attach the draft to its question only if it is still awaiting this pod. */
export function savePeerDraft(id: string, nodeId: string, text: string, source: string) {
  return getDb().prepare(`UPDATE peer_messages SET suggested_reply = ?, suggestion_source = ?
    WHERE id = ? AND to_node_id = ? AND kind = 'question' AND status = 'open'`)
    .run(text.slice(0,1500), source, id, nodeId).changes === 1;
}

/** Scope before limiting. Old chat mirrors remain on disk but are notifications, not work. */
export function listPeerMessages(limit = 60, nodeId?: string): PeerMessage[] {
  const scoped = nodeId ? "AND (from_node_id = ? OR to_node_id = ? OR to_node_id = 'all')" : "";
  const rows = getDb().prepare(`
    SELECT * FROM peer_messages
    WHERE NOT (from_node_id = 'orchestrator-brain' AND subject LIKE 'Mentioned in Space:%')
    ${scoped} ORDER BY created_at DESC, rowid DESC LIMIT ?`)
    .all(...(nodeId ? [nodeId, nodeId] : []), limit) as RawMessageRow[];
  return rows.map(hydrateMessage);
}

export function listOpenQuestions(nodeId?: string): PeerMessage[] {
  const rows = getDb().prepare(`
    SELECT * FROM peer_messages WHERE status = 'open' AND kind = 'question'
    AND NOT (from_node_id = 'orchestrator-brain' AND subject LIKE 'Mentioned in Space:%')
    ${nodeId ? "AND to_node_id = ?" : ""} ORDER BY created_at DESC, rowid DESC`)
    .all(...(nodeId ? [nodeId] : [])) as RawMessageRow[];
  return rows.map(hydrateMessage);
}

/** Looks up a single cross-pod `PeerMessage` by ID (used when answering via `/api/messages/[id]/reply`). */
export function getPeerMessage(id: string): PeerMessage | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM peer_messages WHERE id = ?")
    .get(id) as RawMessageRow | undefined;
  return row ? hydrateMessage(row) : null;
}

/**
 * Inserts a new `PeerMessage` or updates its reply fields (`reply`, `replied_by`,
 * `replied_at`, `status`) on conflict, then invalidates `handoff_cache` for both
 * the asking and answering pods so new Q&As appear immediately in compiled handoffs.
 */
export function savePeerMessage(msg: PeerMessage): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO peer_messages (
      id, from_node_id, from_pod_label, to_node_id, to_pod_label,
      kind, subject, body, reply, replied_by, replied_at, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      reply = excluded.reply,
      replied_by = excluded.replied_by,
      replied_at = excluded.replied_at,
      status = excluded.status`
  ).run(
    msg.id,
    msg.fromNodeId,
    msg.fromPodLabel,
    msg.toNodeId,
    msg.toPodLabel,
    msg.kind,
    msg.subject,
    msg.body,
    msg.reply || null,
    msg.repliedBy || null,
    msg.repliedAt || null,
    msg.status,
    msg.createdAt
  );
  // Invalidate handoff cache for participating nodes so peer Q&As appear immediately
  db.prepare("DELETE FROM handoff_cache WHERE node_id IN (?, ?)").run(
    msg.fromNodeId,
    msg.toNodeId
  );
}

/** Returns up to `limit` recent `ActivityEvent` audit items, newest first. */
export function listActivityEvents(limit = 60): ActivityEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM activity_events ORDER BY created_at DESC, rowid DESC LIMIT ?"
    )
    .all(limit) as {
    id: string;
    type: ActivityEvent["type"];
    title: string;
    detail: string;
    node_ids_json: string;
    actor: string;
    execution_mode: ActivityEvent["executionMode"];
    replayed: number;
    created_at: string;
  }[];

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    detail: r.detail,
    nodeIds: JSON.parse(r.node_ids_json),
    actor: r.actor,
    executionMode: r.execution_mode,
    replayed: Boolean(r.replayed),
    createdAt: r.created_at,
  }));
}

/** Appends a single immutable `ActivityEvent` record to the orchestration timeline. */
export function addActivityEvent(event: ActivityEvent): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO activity_events (
      id, type, title, detail, node_ids_json, actor, execution_mode, replayed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    event.id,
    event.type,
    event.title,
    event.detail,
    JSON.stringify(event.nodeIds),
    event.actor,
    event.executionMode,
    event.replayed ? 1 : 0,
    event.createdAt
  );
}

/** Persists a compiled `HandoffPackage` in `handoff_cache`, replacing any prior cache entry for that pod. */
export function saveCachedHandoff(pkg: HandoffPackage): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO handoff_cache (node_id, package_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(node_id) DO UPDATE SET
       package_json = excluded.package_json,
       updated_at = excluded.updated_at`
  ).run(pkg.nodeId, JSON.stringify(pkg), pkg.generatedAt);
}

/** Retrieves a cached `HandoffPackage` for `nodeId`, or `null` on cache miss/invalidation. */
export function getCachedHandoff(nodeId: string): HandoffPackage | null {
  const db = getDb();
  const row = db
    .prepare("SELECT package_json FROM handoff_cache WHERE node_id = ?")
    .get(nodeId) as { package_json: string } | undefined;
  return row ? (JSON.parse(row.package_json) as HandoffPackage) : null;
}

/** Resets all workspace tables atomically to either the `"real_repos"` baseline or `"empty"` clean slate. */
export function resetWorkspace(profile: "real_repos" | "empty"): void {
  const db = getDb();
  seedDatabase(db, profile);
}

/**
 * Inspects server environment variables to determine whether a live LLM provider is
 * configured. Respects an explicit `BATON_LLM_PROVIDER` override (`openai` | `gemini` |
 * `anthropic`), otherwise selects the first available key in OpenAI -> Gemini -> Anthropic order.
 * Never leaks raw API keys in the returned `LlmStatus` object.
 */
export function detectLlmStatus(): LlmStatus {
  if (isDemo()) return { configured: false, provider: null, model: null };
  const explicit = process.env.BATON_LLM_PROVIDER?.toLowerCase();

  if (
    (explicit === "openai" || (!explicit && process.env.OPENAI_API_KEY)) &&
    process.env.OPENAI_API_KEY
  ) {
    return {
      configured: true,
      provider: "openai",
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    };
  }
  if (
    (explicit === "gemini" || (!explicit && process.env.GEMINI_API_KEY)) &&
    process.env.GEMINI_API_KEY
  ) {
    return {
      configured: true,
      provider: "gemini",
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    };
  }
  if (
    (explicit === "anthropic" || (!explicit && process.env.ANTHROPIC_API_KEY)) &&
    process.env.ANTHROPIC_API_KEY
  ) {
    return {
      configured: true,
      provider: "anthropic",
      model: process.env.ANTHROPIC_MODEL || "claude-3-5-sonnet-latest",
    };
  }

  return { configured: false, provider: null, model: null };
}

/** Lists all collaborative Spaces with pinned channels first, then chronological creation order. */
export function listSpaces(): Space[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM spaces ORDER BY pinned DESC, created_at ASC, rowid ASC")
    .all() as {
    id: string;
    name: string;
    description: string;
    kind: Space["kind"];
    pinned: number;
    visibility: Space["visibility"];
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    kind: r.kind,
    pinned: Boolean(r.pinned),
    visibility: r.visibility,
    createdAt: r.created_at,
  }));
}

/** Inserts a new Space channel or updates its display metadata (`name`, `description`, `pinned`, `visibility`). */
export function saveSpace(space: Space): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO spaces (id, name, description, kind, pinned, visibility, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       pinned = excluded.pinned,
       visibility = excluded.visibility`
  ).run(
    space.id,
    space.name,
    space.description,
    space.kind,
    space.pinned ? 1 : 0,
    space.visibility,
    space.createdAt
  );
}

/** Select the newest window first. Display it in chronological order. */
export function listChatMessages(spaceId?: string, limit = 120): ChatMessage[] {
  const sql = `SELECT * FROM chat_messages ${spaceId ? "WHERE space_id = ?" : ""}
    ORDER BY created_at DESC, rowid DESC LIMIT ?`;
  return hydrateChatRows(getDb().prepare(sql).all(...(spaceId ? [spaceId] : []), limit).reverse());
}

/** Delivery is independent of the timeline window. Match structured targets, never substrings. */
export function listUnreadMentions(node: DomainNode): ChatMessage[] {
  const aliases = [node.id, node.name, node.activeAgent.replace(/\s*\(MCP\)$/i, "")]
    .map(v => v.toLowerCase());
  const rows = getDb().prepare(`
    SELECT m.* FROM chat_messages AS m
    WHERE m.author_type = 'human' AND (m.node_id IS NULL OR m.node_id <> ?)
      AND EXISTS (SELECT 1 FROM json_each(m.mentions_json) WHERE lower(value) IN (?, ?, ?))
      AND NOT EXISTS (SELECT 1 FROM chat_replies AS r WHERE r.parent_message_id = m.id
        AND (r.node_id = ? OR (r.node_id IS NULL AND r.author_type = 'agent' AND lower(r.author_name) = ?)))
    ORDER BY m.created_at ASC, m.rowid ASC LIMIT 40
  `).all(node.id, ...aliases, node.id, aliases[2]);
  return hydrateChatRows(rows);
}

function hydrateChatRows(rows: unknown[]): ChatMessage[] {
  if (!rows.length) return [];
  const db = getDb();
  const msgRows = rows as {
    trace_label?: string;
    id: string;
    space_id: string;
    author_type: ChatMessage["authorType"];
    author_name: string;
    author_role: string | null;
    agent_kind: ChatMessage["agentKind"] | null;
    node_id: string | null;
    body: string;
    mentions_json: string;
    mcp_tool: string | null;
    tool_calls_json?: string | null;
    highlight: ChatMessage["highlight"] | null;
    created_at: string;
  }[];

  const replyRows = db
    .prepare(`SELECT * FROM chat_replies WHERE parent_message_id IN (SELECT value FROM json_each(?))
              ORDER BY created_at ASC, rowid ASC`)
    .all(JSON.stringify(msgRows.map(row => row.id))) as {
    trace_label?: string;
    id: string;
    parent_message_id: string;
    author_type: ChatReply["authorType"];
    author_name: string;
    author_role: string | null;
    agent_kind: ChatReply["agentKind"] | null;
    node_id: string | null;
    body: string;
    mcp_tool: string | null;
    tool_calls_json?: string | null;
    created_at: string;
  }[];

  const parseToolCalls = (raw?: string | null): ToolTraceEntry[] | undefined => {
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : undefined;
    } catch {
      return undefined;
    }
  };

  const repliesByParent = new Map<string, ChatReply[]>();
  for (const r of replyRows) {
    const list = repliesByParent.get(r.parent_message_id) || [];
    list.push({
      id: r.id,
      parentMessageId: r.parent_message_id,
      authorType: r.author_type,
      authorName: r.author_name,
      authorRole: r.author_role || undefined,
      agentKind: r.agent_kind || undefined,
      nodeId: r.node_id || undefined,
      body: r.body,
      mcpTool: r.mcp_tool || undefined,
      toolCalls: parseToolCalls(r.tool_calls_json),
      traceLabel: r.trace_label || undefined,
      createdAt: r.created_at,
    });
    repliesByParent.set(r.parent_message_id, list);
  }

  // Step 3: Hydrate camelCase ChatMessage objects with their attached thread replies
  return msgRows.map((m) => ({
    id: m.id,
    spaceId: m.space_id,
    authorType: m.author_type,
    authorName: m.author_name,
    authorRole: m.author_role || undefined,
    agentKind: m.agent_kind || undefined,
    nodeId: m.node_id || undefined,
    body: m.body,
    mentions: JSON.parse(m.mentions_json || "[]"),
    mcpTool: m.mcp_tool || undefined,
    toolCalls: parseToolCalls(m.tool_calls_json),
    traceLabel: m.trace_label || undefined,
    highlight: m.highlight || undefined,
    replies: repliesByParent.get(m.id) || [],
    createdAt: m.created_at,
  }));
}

/** Looks up a single hydrated `ChatMessage` (including its `replies`) by ID, or `null` if not found. */
export function getChatMessage(id: string): ChatMessage | null {
  const row = getDb().prepare("SELECT * FROM chat_messages WHERE id = ?").get(id);
  return row ? hydrateChatRows([row])[0] : null;
}

/** Inserts a new top-level `ChatMessage` into `chat_messages`. */
export function saveChatMessage(msg: Omit<ChatMessage, "replies">): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO chat_messages (
      id, space_id, author_type, author_name, author_role, agent_kind,
      node_id, body, mentions_json, mcp_tool, tool_calls_json, highlight, trace_label, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    msg.id,
    msg.spaceId,
    msg.authorType,
    msg.authorName,
    msg.authorRole || null,
    msg.agentKind || null,
    msg.nodeId || null,
    msg.body,
    JSON.stringify(msg.mentions || []),
    msg.mcpTool || null,
    JSON.stringify(msg.toolCalls || []),
    msg.highlight || null,
    msg.traceLabel || null,
    msg.createdAt
  );
}

/** Inserts a threaded `ChatReply` into `chat_replies` linked to `reply.parentMessageId`. */
export function saveChatReply(reply: ChatReply): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO chat_replies (
      id, parent_message_id, author_type, author_name, author_role,
      agent_kind, node_id, body, mcp_tool, tool_calls_json, trace_label, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    reply.id,
    reply.parentMessageId,
    reply.authorType,
    reply.authorName,
    reply.authorRole || null,
    reply.agentKind || null,
    reply.nodeId || null,
    reply.body,
    reply.mcpTool || null,
    JSON.stringify(reply.toolCalls || []),
    reply.traceLabel || null,
    reply.createdAt
  );
}

/** Lists delegated agent tasks ordered newest-first. */
export function listAgentTasks(limit = 80, options: {
  fromNodeId?: string; toNodeId?: string; activeOnly?: boolean; nodeId?:string; status?:string;
} = {}): AgentTask[] {
  const { fromNodeId, toNodeId, activeOnly, nodeId, status } = options;
  const rows = getDb().prepare(`SELECT * FROM agent_tasks WHERE 1=1
    ${fromNodeId ? "AND from_node_id = ?" : ""}
    ${toNodeId ? "AND to_node_id = ?" : ""}
    ${nodeId ? "AND (from_node_id = ? OR to_node_id = ?)" : ""}
    ${status ? "AND status = ?" : ""}
    ${activeOnly ? "AND status <> 'completed'" : ""}
    ORDER BY ${activeOnly ? "(priority = 'high') DESC," : ""} created_at DESC, rowid DESC LIMIT ?`)
    .all(...[fromNodeId, toNodeId, nodeId, nodeId, status].filter(Boolean), limit) as {
    id: string;
    from_node_id: string;
    from_label: string;
    to_node_id: string;
    to_label: string;
    title: string;
    instructions: string;
    expected_contract: string | null;
    priority: "normal" | "high";
    status: AgentTask["status"];
    result_summary: string | null;
    artifacts_json: string;
    space_id: string | null;
    created_at: string;
    updated_at: string;
  }[];

  return rows.map((r) => ({
    id: r.id,
    fromNodeId: r.from_node_id,
    fromLabel: r.from_label,
    toNodeId: r.to_node_id,
    toLabel: r.to_label,
    title: r.title,
    instructions: r.instructions,
    expectedContract: r.expected_contract || undefined,
    priority: r.priority || "normal",
    status: r.status,
    resultSummary: r.result_summary || undefined,
    artifacts: JSON.parse(r.artifacts_json || "[]"),
    spaceId: r.space_id || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

/** Looks up a single delegated `AgentTask` by ID, or `null` if not found. */
export function getAgentTask(id: string): AgentTask | null {
  const db = getDb();
  const r = db.prepare("SELECT * FROM agent_tasks WHERE id = ?").get(id) as
    | {
        id: string;
        from_node_id: string;
        from_label: string;
        to_node_id: string;
        to_label: string;
        title: string;
        instructions: string;
        expected_contract: string | null;
        priority: "normal" | "high";
        status: AgentTask["status"];
        result_summary: string | null;
        artifacts_json: string;
        space_id: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;
  if (!r) return null;
  return {
    id: r.id,
    fromNodeId: r.from_node_id,
    fromLabel: r.from_label,
    toNodeId: r.to_node_id,
    toLabel: r.to_label,
    title: r.title,
    instructions: r.instructions,
    expectedContract: r.expected_contract || undefined,
    priority: r.priority || "normal",
    status: r.status,
    resultSummary: r.result_summary || undefined,
    artifacts: JSON.parse(r.artifacts_json || "[]"),
    spaceId: r.space_id || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Upserts an `AgentTask` into SQLite and invalidates cached handoffs. */
export function saveAgentTask(task: AgentTask): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO agent_tasks (
      id, from_node_id, from_label, to_node_id, to_label, title, instructions,
      expected_contract, priority, status, result_summary, artifacts_json,
      space_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      status = excluded.status,
      result_summary = excluded.result_summary,
      artifacts_json = excluded.artifacts_json,
      expected_contract = COALESCE(excluded.expected_contract, agent_tasks.expected_contract),
      updated_at = excluded.updated_at`
  ).run(
    task.id,
    task.fromNodeId,
    task.fromLabel,
    task.toNodeId,
    task.toLabel,
    task.title,
    task.instructions,
    task.expectedContract || null,
    task.priority || "normal",
    task.status,
    task.resultSummary || null,
    JSON.stringify(task.artifacts || []),
    task.spaceId || "space-core",
    task.createdAt,
    task.updatedAt
  );
  db.prepare("DELETE FROM handoff_cache").run();
}

/**
 * Assembles the complete `WorkspaceStateResponse` snapshot returned by `GET /api/state`,
 * combining persisted SQLite state with derived React Flow edges, XSS-safe Mermaid DSL,
 * LLM configuration status, and cached local CLI runtime availability.
 */
export function getWorkspaceState(): WorkspaceStateResponse {
  const globalContext = getGlobalContext();
  const nodes = listDomainNodes();
  const messages = listPeerMessages(60);
  const recent = new Set(messages.map(m => m.id));
  messages.push(...listOpenQuestions().filter(q => !recent.has(q.id)));
  const tasks = listAgentTasks(80);
  const visible = new Set(tasks.map(t => t.id));
  tasks.push(...listAgentTasks(-1, {activeOnly: true}).filter(t => !visible.has(t.id)));
  const spaces = listSpaces();
  const chatMessages = listChatMessages(undefined, 200);
  const edges = buildGraphEdges(globalContext, nodes, messages);
  const mermaidDiagram = generateMermaidDiagram(globalContext, nodes, messages);
  const recentEvents = listActivityEvents(60);
  const llmStatus = detectLlmStatus();
  const runtimeStatus = isDemo()
    ? {claudeCli:false, codexCli:false, geminiCli:false}
    : detectLocalRuntimeStatus();

  return {
    globalContext,
    nodes,
    edges,
    messages,
    tasks,
    spaces,
    chatMessages,
    mermaidDiagram,
    demoMode: isDemo(),
    handoffRevision: getVersions().handoff,
    recentEvents,
    llmStatus,
    runtimeStatus,
  };
}
