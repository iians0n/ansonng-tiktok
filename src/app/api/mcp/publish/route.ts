/**
 * ============================================================================
 * FILE: src/app/api/mcp/publish/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Autonomous agent progress-publishing endpoint (`baton_publish_update`).
 *   Lets coding agents push real-time task updates, newly exposed API/event
 *   contracts, versioned Living ADRs (superseding matching active titles),
 *   owned files, validated dependency edges, and optional broadcast notes into
 *   the Baton Orchestrator Brain. Atomically updates the pod (setting
 *   `status: "building"` and auto-ACKing `contextVersion`), optionally emits a
 *   `contract_update` broadcast PeerMessage, posts a live summary into
 *   `#space-checkout`, and logs an `agent_update` activity event.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/mcp/publish`:
 *     - Request JSON: `{ nodeId: string, currentTask?: string, summary?: string,
 *       exposedContract?: string, ownedFiles?: string[], dependencies?: string[],
 *       broadcastNote?: string, author?: string,
 *       newAdr?: { title: string, decision: string, rationale?: string,
 *                  constraints?: string[] } }`.
 *     - Response `200`: `{ updatedNode, addedAdr, addedContract, broadcastMessage }`.
 *     - Response `400`: invalid JSON or missing `nodeId`.
 *     - Response `404`: pod not found via exact / slug / `<slug>-cli` lookup.
 *     - Response `500`: unexpected DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding new agent-publishable metadata fields, modifying ADR version-bump
 *     / supersession rules, or tweaking `#space-checkout` update formatting.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Recording ruled-out dead ends — use `src/app/api/node/ruled-out/route.ts`.
 *   - Asking/answering peer pod questions — use `src/app/api/messages/route.ts`
 *     and `src/app/api/messages/[id]/reply/route.ts`.
 *   - Critical invariants: keep dependency filtering against `validIds` and
 *     `id !== existing.id` (prevents dangling or self-loop graph edges), and
 *     preserve non-destructive ADR supersession so historical architectural
 *     decisions are never overwritten in place.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `cli/baton-mcp.mjs` (`baton_publish_update` MCP tool).
 *   - Depends on `src/lib/db.ts` (`getDomainNode`, `getGlobalContext`,
 *     `listDomainNodes`, `runInTransaction`, `upsertDomainNode`,
 *     `savePeerMessage`, `saveChatMessage`, `addActivityEvent`).
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  saveChatMessage,
  savePeerMessage,
  upsertDomainNode,
} from "@/lib/db";
import type { ADR, DomainNode, PeerMessage } from "@/lib/types";

// Ensure agent publish mutations are never cached by Next.js.
export const dynamic = "force-dynamic";

/** Normalizes arbitrary pod names/IDs into kebab-case for fallback lookup. */
function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Resolves a pod by exact ID, slugified ID, or `<slug>-cli` collision alias. */
function resolveNode(nodeId: string): DomainNode | null {
  return (
    getDomainNode(nodeId) ||
    getDomainNode(slugify(nodeId)) ||
    getDomainNode(`${slugify(nodeId)}-cli`)
  );
}

/**
 * POST /api/mcp/publish
 * Called autonomously by coding agents via MCP (`baton_publish_update`) to push
 * real-time progress, newly exposed API/event contracts, Living ADRs, or contract
 * notices to the Baton Orchestrator Brain while building.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse request JSON and validate mandatory `nodeId`.
    let body: {
      nodeId?: unknown;
      currentTask?: unknown;
      summary?: unknown;
      exposedContract?: unknown;
      ownedFiles?: unknown;
      dependencies?: unknown;
      broadcastNote?: unknown;
      author?: unknown;
      newAdr?: {
        title?: unknown;
        decision?: unknown;
        rationale?: unknown;
        constraints?: unknown;
      };
    };

    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body || typeof body.nodeId !== "string" || !body.nodeId.trim()) {
      return NextResponse.json(
        { error: "nodeId (non-empty string) is required." },
        { status: 400 }
      );
    }

    // 2. Resolve target pod; reject with 404 if unregistered.
    const existing = resolveNode(body.nodeId.trim());
    if (!existing) {
      return NextResponse.json(
        { error: `Domain pod '${body.nodeId}' not found.` },
        { status: 404 }
      );
    }

    const now = new Date().toISOString();
    const globalContext = getGlobalContext();
    const allNodes = listDomainNodes();
    // Allowed dependency IDs for graph edge integrity (excludes unknown pods & self-loops).
    const validIds = new Set(allNodes.map((n) => n.id));

    // 3. Prepend newly exposed contract (case-insensitive dedupe; capped at 12 when saved).
    const updatedContracts = [...existing.exposedContracts];
    let addedContract: string | null = null;
    if (typeof body.exposedContract === "string" && body.exposedContract.trim()) {
      const clean = body.exposedContract.trim().slice(0, 260);
      if (
        !updatedContracts.some((c) => c.toLowerCase() === clean.toLowerCase())
      ) {
        updatedContracts.unshift(clean);
        addedContract = clean;
      }
    }

    // 4. Living ADR versioning: if an active ADR shares the same title, mark it
    //    `"superseded"` and insert a new `"active"` ADR at `version + 1`.
    const updatedAdrs: ADR[] = [...existing.adrs];
    let addedAdr: ADR | null = null;
    if (
      body.newAdr &&
      typeof body.newAdr === "object" &&
      typeof body.newAdr.title === "string" &&
      body.newAdr.title.trim() &&
      typeof body.newAdr.decision === "string" &&
      body.newAdr.decision.trim()
    ) {
      const title = body.newAdr.title.trim().slice(0, 140);
      const decision = body.newAdr.decision.trim().slice(0, 600);
      const rationale =
        typeof body.newAdr.rationale === "string" && body.newAdr.rationale.trim()
          ? body.newAdr.rationale.trim().slice(0, 400)
          : "Published live by autonomous coding agent via MCP.";
      const constraints = Array.isArray(body.newAdr.constraints)
        ? body.newAdr.constraints
            .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
            .map((c) => c.trim().slice(0, 200))
        : [];

      const existingIdx = updatedAdrs.findIndex(
        (a) =>
          a.status === "active" &&
          a.title.toLowerCase() === title.toLowerCase()
      );
      if (existingIdx !== -1) {
        const prev = updatedAdrs[existingIdx];
        updatedAdrs[existingIdx] = { ...prev, status: "superseded", updatedAt: now };
        addedAdr = {
          id: `adr-${crypto.randomBytes(3).toString("hex")}`,
          title,
          decision,
          rationale,
          constraints,
          status: "active",
          version: prev.version + 1,
          updatedAt: now,
        };
      } else {
        addedAdr = {
          id: `adr-${crypto.randomBytes(3).toString("hex")}`,
          title,
          decision,
          rationale,
          constraints,
          status: "active",
          version: 1,
          updatedAt: now,
        };
      }
      updatedAdrs.unshift(addedAdr);
    }

    // 5. Merge ownedFiles (new paths first, deduped, max 16) and validated dependency IDs.
    const ownedFiles = Array.isArray(body.ownedFiles)
      ? Array.from(
          new Set([
            ...body.ownedFiles
              .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
              .map((f) => f.trim().slice(0, 180)),
            ...existing.ownedFiles,
          ])
        ).slice(0, 16)
      : existing.ownedFiles;

    const dependencies = Array.isArray(body.dependencies)
      ? Array.from(
          new Set([
            ...existing.dependencies,
            ...body.dependencies.filter(
              (id): id is string =>
                typeof id === "string" && validIds.has(id) && id !== existing.id
            ),
          ])
        )
      : existing.dependencies;

    // 6. Construct updated DomainNode: mark `"building"`, auto-ACK latest PM rules, and promote seeded pods to `"mcp_live"`.
    const updatedNode: DomainNode = {
      ...existing,
      status: "building",
      currentTask:
        typeof body.currentTask === "string" && body.currentTask.trim()
          ? body.currentTask.trim().slice(0, 240)
          : existing.currentTask,
      summary:
        typeof body.summary === "string" && body.summary.trim()
          ? body.summary.trim().slice(0, 320)
          : existing.summary,
      exposedContracts: updatedContracts.slice(0, 12),
      ownedFiles,
      dependencies,
      adrs: updatedAdrs,
      ackedContextVersion: globalContext.contextVersion,
      lastMcpSyncAt: now,
      dataSource: existing.dataSource === "seeded" ? "mcp_live" : existing.dataSource,
      updatedAt: now,
    };

    const actor =
      typeof body.author === "string" && body.author.trim()
        ? body.author.trim().slice(0, 80)
        : updatedNode.activeAgent.includes("(MCP)")
          ? updatedNode.activeAgent
          : `${updatedNode.activeAgent} (MCP)`;

    // 7. Create a broadcast PeerMessage whenever the agent passed `broadcastNote` OR published a new contract.
    let broadcastMessage: PeerMessage | null = null;
    const broadcastText =
      typeof body.broadcastNote === "string" && body.broadcastNote.trim()
        ? body.broadcastNote.trim().slice(0, 600)
        : addedContract
          ? `Published new contract from ${updatedNode.name}: ${addedContract}`
          : null;

    if (broadcastText) {
      broadcastMessage = {
        id: `msg-${crypto.randomBytes(4).toString("hex")}`,
        fromNodeId: updatedNode.id,
        fromPodLabel: `${updatedNode.humanOwner} + ${updatedNode.activeAgent}`,
        toNodeId: "all",
        toPodLabel: "All Parallel Pods",
        kind: "contract_update",
        subject: addedContract
          ? `Contract Published: ${updatedNode.name}`
          : `Live Update from ${updatedNode.name}`,
        body: broadcastText,
        status: "broadcast",
        createdAt: now,
      };
    }

    // Build human-readable bullet summary shared across the Space chat post and Activity Feed.
    const changeParts: string[] = [];
    if (typeof body.currentTask === "string" && body.currentTask.trim()) {
      changeParts.push(`task → "${updatedNode.currentTask}"`);
    }
    if (addedContract) {
      changeParts.push(`contract "${addedContract}"`);
    }
    if (addedAdr) {
      changeParts.push(`ADR "${addedAdr.title}" (v${addedAdr.version})`);
    }
    if (changeParts.length === 0) {
      changeParts.push("live heartbeat & state sync");
    }

    // 8. Atomically save pod update, optional contract broadcast, `#space-checkout` message, and activity event.
    runInTransaction(() => {
      upsertDomainNode(updatedNode);
      if (broadcastMessage) {
        savePeerMessage(broadcastMessage);
      }
      const agentLower = updatedNode.activeAgent.toLowerCase();
      const agentKind = agentLower.includes("claude")
        ? "claude"
        : agentLower.includes("cursor")
          ? "cursor"
          : agentLower.includes("codex")
            ? "codex"
            : agentLower.includes("antigravity")
              ? "antigravity"
              : undefined;
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-checkout",
        authorType: "agent",
        authorName: updatedNode.activeAgent.replace(/\s*\(MCP\)$/i, ""),
        authorRole: updatedNode.humanOwner,
        agentKind,
        nodeId: updatedNode.id,
        body: `Published live update from **${updatedNode.name}**: ${changeParts.join(" · ")}.`,
        mentions: [],
        mcpTool: "baton_publish_update",
        createdAt: now,
      });
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "agent_update",
        title: `${updatedNode.name} auto-updated Brain via MCP`,
        detail: `${actor} published ${changeParts.join(" · ")}.`,
        nodeIds: [updatedNode.id],
        actor,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({
      updatedNode,
      addedAdr,
      addedContract,
      broadcastMessage,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to publish MCP update";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
