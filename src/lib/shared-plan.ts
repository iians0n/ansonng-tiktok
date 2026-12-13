import { randomUUID } from "node:crypto";
import { addActivityEvent, getDb, listDomainNodes, runInTransaction } from "./db";
import { proposeSharedPlan } from "./llm";
import type { Assignment, PlanPod, Proposal, SharedPlan } from "./plan-types";

const EMPTY: SharedPlan = {
  revision: 0, idea: "", document: "", assignments: [], proposals: [], history: [],
};

export class PlanError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

function db() {
  const store = getDb();
  store.exec(`CREATE TABLE IF NOT EXISTS shared_plan (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    content TEXT NOT NULL
  )`);
  return store;
}

export function readPlan(): SharedPlan {
  const row = db().prepare("SELECT content FROM shared_plan WHERE id = 1").get() as
    { content: string } | undefined;
  return row ? JSON.parse(row.content) as SharedPlan : structuredClone(EMPTY);
}

export function readPlanPods(): PlanPod[] {
  return listDomainNodes().map(({ id, name, humanOwner }) => ({ id, name, owner: humanOwner }));
}

function writePlan(plan: SharedPlan) {
  db().prepare(`INSERT INTO shared_plan (id, content) VALUES (1, ?)
    ON CONFLICT(id) DO UPDATE SET content = excluded.content`).run(JSON.stringify(plan));
  return plan;
}

function checkedText(value: unknown, name: string, limit: number, empty = false): string {
  if (typeof value !== "string") throw new PlanError(`${name} must be text.`);
  const trimmed = value.trim();
  if (!empty && !trimmed) throw new PlanError(`${name} is required.`);
  if (trimmed.length > limit) throw new PlanError(`${name} must be at most ${limit} characters.`);
  return trimmed;
}

function assertCurrent(plan: SharedPlan, expected: unknown) {
  if (plan.revision !== expected) throw new PlanError("Someone updated the draft. Load the latest version before saving.", 409);
}

function revised(plan: SharedPlan, change: string, at: string) {
  ++plan.revision;
  plan.history = [{ revision: plan.revision, change, at }, ...plan.history].slice(0, 20);
  return plan;
}

function validatedAssignments(value: unknown): Assignment[] {
  if (!Array.isArray(value) || value.length > 10) throw new PlanError("Use at most ten proposed assignments.");
  const pods = new Set(readPlanPods().map(p => p.id));
  const ids = new Set<string>();
  return value.map((row) => {
    if (!row || typeof row !== "object") throw new PlanError("Each assignment must be an object.");
    const id = checkedText(row.id, "Assignment id", 80);
    const podId = checkedText(row.podId, "Pod", 120);
    if (!pods.has(podId)) throw new PlanError("Choose a pod that is in this workspace.");
    if (ids.has(id)) throw new PlanError("Duplicate assignment id.");
    ids.add(id);
    return { id, podId, title: checkedText(row.title, "Title", 100),
      instructions: checkedText(row.instructions, "Instructions", 2_000) };
  });
}

/** A template, not a model simulation. No task or provider is invoked here. */
export function makeDraft(idea: unknown): string {
  const goal = checkedText(idea, "Idea", 800);
  return `# Goal\n${goal}\n\n# Proposed approach\n1. Agree on the smallest useful result.\n2. Split the work by the boundary each pod owns.\n3. Review the result together before calling it done.\n\n# What to check\n- What should a teammate be able to do when this is ready?\n- What should still work the same way?\n\n# Open questions\n- Add assumptions or decisions that need a human answer.`;
}

/** Model drafts are editable text, never writes or actions. */
export async function makeLiveDraft(idea: unknown) {
  const goal = checkedText(idea, "Idea", 800);
  const pods = readPlanPods().slice(0, 30).map(({ id, name }) => ({ id, name }));
  const known = new Set(pods.map(p => p.id));
  const result = await proposeSharedPlan(goal, pods);
  if (!result || typeof result !== "object") throw Error("The provider did not return a plan.");
  const raw = result as { document?: unknown; suggestions?: unknown };
  if (typeof raw.document !== "string" || !raw.document.trim()) throw Error("The provider did not return a plan.");
  const rows = Array.isArray(raw.suggestions) ? raw.suggestions.slice(0, 5) : [];
  const assignments = rows.flatMap((row): Assignment[] => {
    if (!row || typeof row !== "object" || typeof row.podId !== "string" ||
        !known.has(row.podId) || typeof row.title !== "string" || !row.title.trim() ||
        typeof row.instructions !== "string" || !row.instructions.trim()) return [];
    return [{
      id: randomUUID(), podId: row.podId, title: row.title.trim().slice(0, 100),
      instructions: row.instructions.trim().slice(0, 2000)
    }];
  });
  return { document: raw.document.trim().slice(0, 12_000), assignments };
}

export function savePlan(expected: unknown, idea: unknown, document: unknown, rows: unknown) {
  const goal = checkedText(idea, "Idea", 800);
  const text = checkedText(document, "Plan", 12_000);
  return runInTransaction(() => {
    const plan = readPlan();
    assertCurrent(plan, expected);
    plan.idea = goal;
    plan.document = text;
    plan.assignments = validatedAssignments(rows);
    return writePlan(revised(plan, "Draft saved", new Date().toISOString()));
  });
}

function same(a: Assignment, b: Assignment) {
  return a.podId === b.podId && a.title === b.title && a.instructions === b.instructions;
}

function poke(podId: string, title: string, detail: string, at: string) {
  addActivityEvent({
    id: randomUUID(), type: "agent_update", title, detail, actor: "Shared plan",
    nodeIds: [podId], createdAt: at, executionMode: "replay", replayed: false,
  });
}

/** A publish makes proposals visible. It does not call an agent or start code. */
export function publishPlan(expected: unknown) {
  return runInTransaction(() => {
    const plan = readPlan();
    assertCurrent(plan, expected);
    if (!plan.document) throw new PlanError("Save a draft first.");
    const rows = validatedAssignments(plan.assignments);
    const prior = new Map(plan.proposals.map(p => [p.id, p]));
    const stamp = new Date().toISOString();
    for (const row of rows) {
      const old = prior.get(row.id);
      if (old && old.status !== "withdrawn" && same(old, row)) continue;
      if (old && old.podId !== row.podId && old.status !== "withdrawn") {
        poke(old.podId, "Plan assignment moved to another pod", old.title, stamp);
      }
      const version = old ? old.version + 1 : 1;
      prior.set(row.id, { ...row, version, status: "pending", updatedAt: stamp });
      poke(row.podId, version === 1 ? "New plan proposal" : "Revised plan proposal",
        `${row.title} (version ${version}) is ready for review.`, stamp);
    }
    const activeIds = new Set(rows.map(row => row.id));
    for (const [id, old] of prior) {
      if (old.status === "withdrawn" || activeIds.has(id)) continue;
      prior.set(id, { ...old, version: old.version + 1, status: "withdrawn", updatedAt: stamp });
      poke(old.podId, "Plan proposal withdrawn", old.title, stamp);
    }
    if (prior.size > 100) throw new PlanError("This demo plan holds up to 100 distinct proposals.");
    plan.proposals = [...prior.values()];
    return writePlan(revised(plan, "Proposals shared", stamp));
  });
}

/** The API supplies the acting pod, not an editable author label in the UI action. */
export function decideProposal(
  actingPod: string, id: unknown, version: unknown, decision: unknown, note: unknown,
) {
  if (decision !== "accepted" && decision !== "sent_back") throw new PlanError("Choose Accept or Send back.");
  const feedback = checkedText(note ?? "", "Feedback", 500, decision === "accepted");
  return runInTransaction(() => {
    const plan = readPlan();
    const p = plan.proposals.find(x => x.id === id);
    if (!p) throw new PlanError("Proposal not found.", 404);
    if (p.podId !== actingPod) throw new PlanError("Only the assigned pod can decide.", 403);
    if (p.version !== version || p.status !== "pending") {
      throw new PlanError("This proposal has changed or was already reviewed. Load the latest version.", 409);
    }
    const updated: Proposal = { ...p, status: decision, feedback,
      updatedAt: new Date().toISOString() };
    plan.proposals = plan.proposals.map(row => row.id === p.id ? updated : row);
    poke(actingPod, decision === "accepted" ? "Plan proposal accepted" : "Plan proposal sent back",
      p.title, updated.updatedAt);
    return writePlan(plan);
  });
}
