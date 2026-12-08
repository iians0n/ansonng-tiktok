import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { buildGraphEdges, generateMermaidDiagram } from "./mermaid";
import {
  createSeedEvents,
  createSeedGlobalContext,
  createSeedNodes,
} from "./seed";
import type {
  ActivityEvent,
  DomainNode,
  GlobalContext,
  HandoffPackage,
  LlmStatus,
  WorkspaceStateResponse,
} from "./types";

const globalForDb = globalThis as unknown as {
  __batonDb?: Database.Database;
};

function getDbPath(): string {
  if (process.env.BATON_DB_PATH) {
    return path.resolve(process.env.BATON_DB_PATH);
  }
  return path.join(process.cwd(), "data", "baton.db");
}

function initSchema(db: Database.Database): void {
  // @intent: Use local SQLite in WAL mode with busy_timeout so single-command evaluation works with zero DB setup and safe concurrent CLI + UI writes.
  // @ruled-out: External cloud Postgres or OAuth-gated DB — breaks single-command clean-machine evaluation.
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");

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
      owned_files_json TEXT NOT NULL,
      dependencies_json TEXT NOT NULL,
      adrs_json TEXT NOT NULL,
      ruled_out_json TEXT NOT NULL,
      latest_snapshot_json TEXT,
      data_source TEXT NOT NULL,
      context_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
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
  `);

  // Graceful schema migration for databases created prior to created_at
  const columns = db
    .prepare("PRAGMA table_info(domain_nodes)")
    .all() as { name: string }[];
  if (!columns.some((c) => c.name === "created_at")) {
    db.exec(
      "ALTER TABLE domain_nodes ADD COLUMN created_at TEXT NOT NULL DEFAULT ''"
    );
    db.exec(
      "UPDATE domain_nodes SET created_at = updated_at WHERE created_at = ''"
    );
  }
}

function getDb(): Database.Database {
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
    seedDatabase(db, "real_repos");
  }

  globalForDb.__batonDb = db;
  return db;
}

export function runInTransaction<T>(fn: () => T): T {
  const db = getDb();
  const tx = db.transaction(fn);
  return tx();
}

function seedDatabase(
  db: Database.Database,
  profile: "real_repos" | "empty"
): void {
  const ctx = createSeedGlobalContext(profile);
  const nodes = createSeedNodes(profile);
  const events = createSeedEvents(profile);

  const tx = db.transaction(() => {
    db.prepare("DELETE FROM global_context").run();
    db.prepare("DELETE FROM domain_nodes").run();
    db.prepare("DELETE FROM activity_events").run();
    db.prepare("DELETE FROM handoff_cache").run();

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
        owned_files_json, dependencies_json, adrs_json, ruled_out_json,
        latest_snapshot_json, data_source, context_version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const node of nodes) {
      insertNode.run(
        node.id,
        node.name,
        node.summary,
        node.status,
        node.humanOwner,
        node.activeAgent,
        JSON.stringify(node.ownedFiles),
        JSON.stringify(node.dependencies),
        JSON.stringify(node.adrs),
        JSON.stringify(node.ruledOut),
        node.latestSnapshot ? JSON.stringify(node.latestSnapshot) : null,
        node.dataSource,
        node.contextVersion,
        node.createdAt,
        node.updatedAt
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
  });

  tx();
}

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
  // Global constraint change invalidates cached handoffs across all nodes
  db.prepare("DELETE FROM handoff_cache").run();
}

interface RawNodeRow {
  id: string;
  name: string;
  summary: string;
  status: DomainNode["status"];
  human_owner: string;
  active_agent: string;
  owned_files_json: string;
  dependencies_json: string;
  adrs_json: string;
  ruled_out_json: string;
  latest_snapshot_json: string | null;
  data_source: DomainNode["dataSource"];
  context_version: number;
  created_at: string;
  updated_at: string;
}

function hydrateNode(row: RawNodeRow): DomainNode {
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    status: row.status,
    humanOwner: row.human_owner,
    activeAgent: row.active_agent,
    ownedFiles: JSON.parse(row.owned_files_json),
    dependencies: JSON.parse(row.dependencies_json),
    adrs: JSON.parse(row.adrs_json),
    ruledOut: JSON.parse(row.ruled_out_json),
    latestSnapshot: row.latest_snapshot_json
      ? JSON.parse(row.latest_snapshot_json)
      : undefined,
    dataSource: row.data_source,
    contextVersion: row.context_version,
    createdAt: row.created_at || row.updated_at,
    updatedAt: row.updated_at,
  };
}

export function listDomainNodes(): DomainNode[] {
  const db = getDb();
  // Stable ordering by created_at + rowid guarantees radial graph positions never teleport on update
  const rows = db
    .prepare("SELECT * FROM domain_nodes ORDER BY created_at ASC, rowid ASC")
    .all() as RawNodeRow[];
  return rows.map(hydrateNode);
}

export function getDomainNode(id: string): DomainNode | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM domain_nodes WHERE id = ?")
    .get(id) as RawNodeRow | undefined;
  return row ? hydrateNode(row) : null;
}

export function upsertDomainNode(node: DomainNode): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO domain_nodes (
      id, name, summary, status, human_owner, active_agent,
      owned_files_json, dependencies_json, adrs_json, ruled_out_json,
      latest_snapshot_json, data_source, context_version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      summary = excluded.summary,
      status = excluded.status,
      human_owner = excluded.human_owner,
      active_agent = excluded.active_agent,
      owned_files_json = excluded.owned_files_json,
      dependencies_json = excluded.dependencies_json,
      adrs_json = excluded.adrs_json,
      ruled_out_json = excluded.ruled_out_json,
      latest_snapshot_json = excluded.latest_snapshot_json,
      data_source = excluded.data_source,
      context_version = excluded.context_version,
      updated_at = excluded.updated_at`
  ).run(
    node.id,
    node.name,
    node.summary,
    node.status,
    node.humanOwner,
    node.activeAgent,
    JSON.stringify(node.ownedFiles),
    JSON.stringify(node.dependencies),
    JSON.stringify(node.adrs),
    JSON.stringify(node.ruledOut),
    node.latestSnapshot ? JSON.stringify(node.latestSnapshot) : null,
    node.dataSource,
    node.contextVersion,
    node.createdAt || node.updatedAt,
    node.updatedAt
  );
  // Invalidate stale cached handoff on node mutation
  db.prepare("DELETE FROM handoff_cache WHERE node_id = ?").run(node.id);
}

export function listActivityEvents(limit = 50): ActivityEvent[] {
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

export function getCachedHandoff(nodeId: string): HandoffPackage | null {
  const db = getDb();
  const row = db
    .prepare("SELECT package_json FROM handoff_cache WHERE node_id = ?")
    .get(nodeId) as { package_json: string } | undefined;
  return row ? (JSON.parse(row.package_json) as HandoffPackage) : null;
}

export function resetWorkspace(profile: "real_repos" | "empty"): void {
  const db = getDb();
  seedDatabase(db, profile);
}

export function detectLlmStatus(): LlmStatus {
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

export function getWorkspaceState(): WorkspaceStateResponse {
  const globalContext = getGlobalContext();
  const nodes = listDomainNodes();
  const edges = buildGraphEdges(nodes);
  const mermaidDiagram = generateMermaidDiagram(globalContext, nodes);
  const recentEvents = listActivityEvents(50);
  const llmStatus = detectLlmStatus();

  return {
    globalContext,
    nodes,
    edges,
    mermaidDiagram,
    recentEvents,
    llmStatus,
  };
}
