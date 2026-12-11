/**
 * ============================================================================
 * FILE: src/app/api/handoff/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Dual-Mode Handoff compilation endpoint. Produces a lossless `HandoffPackage`
 *   containing both a `<30s` Human Brief (`humanBrief`) and an Autonomous Agent
 *   Context Payload (`agentPayload`, including `DO NOT REPEAT` ruled-out
 *   guardrails) for any registered pod. Serves cached handoffs from SQLite when
 *   still fresh, or recompiles, caches, and logs a `handoff_compiled` activity
 *   event inside a transaction.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/handoff`:
 *     - Request JSON: `{ nodeId: string, mode?: "live" | "replay", force?: boolean }`
 *       (`mode` defaults to `"replay"` when omitted or not `"live"`).
 *     - Response `200`: `HandoffPackage` JSON object.
 *     - Response `400`: invalid JSON, missing `nodeId`, or `"live"` requested
 *       without a configured LLM API key (`LIVE_API_NOT_CONFIGURED`).
 *     - Response `404`: `{ error: string }` when `nodeId` does not exist.
 *     - Response `500`: unexpected compilation or DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adjusting cache invalidation rules (`executionMode`, `contextVersion`,
 *     `node.updatedAt`, `force`) or the `handoff_compiled` activity log entry.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Handoff schema, prompt generation, or deterministic replay compiler —
 *     edit `compileHandoffPackage` in `src/lib/llm.ts` and `HandoffPackage` in
 *     `src/lib/types.ts`.
 *   - Cache freshness invariant: keep all three cache checks (`executionMode`,
 *     `contextVersion`, and `generatedAt >= node.updatedAt`) so PM rule bumps
 *     or newly logged dead-ends never serve a stale handoff.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (Context & Handoff tab),
 *     `cli/baton.mjs` (`runHandoff` / `baton handoff`), and
 *     `cli/baton-mcp.mjs` (`baton_get_handoff` MCP tool).
 *   - Depends on `src/lib/db.ts` (`getDomainNode`, `getGlobalContext`,
 *     `getCachedHandoff`, `listDomainNodes`, `listPeerMessages`,
 *     `runInTransaction`, `saveCachedHandoff`, `addActivityEvent`) and
 *     `src/lib/llm.ts` (`compileHandoffPackage`).
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getCachedHandoff,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
  runInTransaction,
  saveCachedHandoff,
} from "@/lib/db";
import { compileHandoffPackage } from "@/lib/llm";
import type { ExecutionMode } from "@/lib/types";

// Always run dynamically so cache freshness is checked against live SQLite timestamps.
export const dynamic = "force-dynamic";

/**
 * POST /api/handoff
 * Returns a fresh cached `HandoffPackage` or compiles, persists, and logs a
 * new Dual-Mode Handoff for the requested domain pod.
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Parse JSON body and enforce required non-empty `nodeId`.
    let body: { nodeId?: unknown; mode?: unknown; force?: unknown };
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

    // 2. Resolve compilation mode (defaults to fast deterministic "replay") and target pod.
    const mode: ExecutionMode = body.mode === "live" ? "live" : "replay";
    const force = Boolean(body.force);
    const node = getDomainNode(body.nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Domain pod '${body.nodeId}' not found.` },
        { status: 404 }
      );
    }

    const globalContext = getGlobalContext();

    // 3. Cache short-circuit: reuse cached handoff unless `force` is true or
    //    mode / PM rule version / pod `updatedAt` has advanced since generation.
    if (!force) {
      const cached = getCachedHandoff(node.id);
      if (
        cached &&
        cached.executionMode === mode &&
        cached.contextVersion === globalContext.contextVersion &&
        cached.generatedAt >= node.updatedAt
      ) {
        return NextResponse.json(cached);
      }
    }

    // 4. Gather bidirectional dependency neighbors and pod-relevant peer messages as compiler context.
    const allNodes = listDomainNodes();
    const allMessages = listPeerMessages(80);
    const neighbors = allNodes.filter(
      (n) =>
        n.id !== node.id &&
        (node.dependencies.includes(n.id) || n.dependencies.includes(node.id))
    );
    const relatedMessages = allMessages.filter(
      (m) =>
        m.fromNodeId === node.id ||
        m.toNodeId === node.id ||
        m.toNodeId === "all"
    );

    // 5. Compile the Dual-Mode Handoff (live LLM or deterministic replay).
    const handoff = await compileHandoffPackage(
      node,
      globalContext,
      neighbors,
      relatedMessages,
      mode
    );

    // 6. Atomically cache the compiled package and append a `handoff_compiled` audit event.
    runInTransaction(() => {
      saveCachedHandoff(handoff);
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "handoff_compiled",
        title: `Dual-Mode Handoff compiled for ${node.name}`,
        detail: `Compiled <30s Human Brief & Autonomous MCP Agent Payload at PM Rules v${handoff.contextVersion} (${handoff.agentPayload.forbiddenApproaches.length} DO NOT REPEAT guardrails). (${handoff.traceLabel || mode})`,
        nodeIds: [node.id],
        actor: node.humanOwner,
        executionMode: mode,
        replayed: handoff.replayed,
        createdAt: handoff.generatedAt,
      });
    });

    return NextResponse.json(handoff);
  } catch (err) {
    // Surface unconfigured live LLM keys as HTTP 400 rather than 500.
    const message =
      err instanceof Error ? err.message : "Failed to compile handoff";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
