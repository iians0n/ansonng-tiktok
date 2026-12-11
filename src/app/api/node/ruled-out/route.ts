/**
 * ============================================================================
 * FILE: src/app/api/node/ruled-out/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Dead-end ("DO NOT REPEAT") persistence endpoint (`baton_log_dead_end` /
 *   `baton dead-end`). Prepends a new `RuledOutItem` onto a pod's `ruledOut`
 *   guardrail list, bumps `node.updatedAt` (automatically invalidating cached
 *   Dual-Mode Handoffs so the new guardrail appears immediately), and logs a
 *   `ruled_out_added` activity event inside one SQLite transaction.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/node/ruled-out`:
 *     - Request JSON: `{ nodeId: string, approach: string,
 *       reasonRejected: string, author?: string }`.
 *     - Response `200`: `{ updatedNode: DomainNode, item: RuledOutItem }`.
 *     - Response `400`: invalid JSON or missing `nodeId` / `approach` /
 *       `reasonRejected`.
 *     - Response `404`: `{ error: string }` when `nodeId` is not found.
 *     - Response `500`: unexpected DB failure.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding validation caps, deduplication, or delete/edit support for
 *     `RuledOutItem` guardrails.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Rendering ruled-out guardrails inside compiled handoffs or
 *     `CURRENT_CONTEXT.md` — edit `src/lib/llm.ts`.
 *   - Critical invariant: always bump `updatedAt: now` on `updatedNode` so
 *     `POST /api/handoff`'s cache freshness check (`generatedAt >= node.updatedAt`)
 *     recompiles with the newly forbidden approach included.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (Context & Handoff dead-end form),
 *     `cli/baton.mjs` (`runDeadEnd` / `baton dead-end`), and
 *     `cli/baton-mcp.mjs` (`baton_log_dead_end` MCP tool).
 *   - Depends on `src/lib/db.ts` (`getDomainNode`, `runInTransaction`,
 *     `upsertDomainNode`, `addActivityEvent`).
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";

// Ensure dead-end writes execute dynamically on every request.
export const dynamic = "force-dynamic";

/**
 * POST /api/node/ruled-out
 * Prepends a rejected engineering approach onto a pod's `ruledOut` guardrails
 * and records a `ruled_out_added` activity event.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse JSON body and enforce required fields (`nodeId`, `approach`, `reasonRejected`).
    let body: {
      nodeId?: unknown;
      approach?: unknown;
      reasonRejected?: unknown;
      author?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (
      !body ||
      typeof body.nodeId !== "string" ||
      !body.nodeId.trim() ||
      typeof body.approach !== "string" ||
      !body.approach.trim() ||
      typeof body.reasonRejected !== "string" ||
      !body.reasonRejected.trim()
    ) {
      return NextResponse.json(
        { error: "nodeId, approach, and reasonRejected (strings) are required." },
        { status: 400 }
      );
    }

    // 2. Verify target pod exists in SQLite before mutating.
    const node = getDomainNode(body.nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Domain node '${body.nodeId}' not found.` },
        { status: 404 }
      );
    }

    // 3. Build sanitized `RuledOutItem` (defaulting attribution to the pod's `humanOwner`).
    const now = new Date().toISOString();
    const item = {
      id: `ro-${crypto.randomBytes(4).toString("hex")}`,
      approach: body.approach.trim().slice(0, 300),
      reasonRejected: body.reasonRejected.trim().slice(0, 500),
      author:
        typeof body.author === "string" && body.author.trim()
          ? body.author.trim().slice(0, 80)
          : node.humanOwner,
      createdAt: now,
    };

    // Prepend newest dead end and advance `updatedAt` to invalidate stale handoff caches.
    const updatedNode = {
      ...node,
      ruledOut: [item, ...node.ruledOut],
      updatedAt: now,
    };

    // 4. Atomically update the node and append a `ruled_out_added` audit event.
    runInTransaction(() => {
      upsertDomainNode(updatedNode);
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "ruled_out_added",
        title: `Dead-end logged on ${node.name}`,
        detail: `Ruled out "${item.approach}" — ${item.reasonRejected}`,
        nodeIds: [node.id],
        actor: item.author,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({ updatedNode, item });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to log dead end";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
