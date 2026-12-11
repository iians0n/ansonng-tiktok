/**
 * ============================================================================
 * FILE: src/app/api/context/[nodeId]/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Read-only live context endpoint for a single registered pod. Resolves a
 *   pod by exact ID, kebab-case slug, or `<slug>-cli` fallback, computes
 *   whether it lags behind the latest PM Rules (`needsRuleSync`), gathers its
 *   open inbox / sent peer messages and direct neighbor summaries, and renders
 *   fresh `.baton/CURRENT_CONTEXT.md` markdown.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `GET /api/context/[nodeId]`:
 *     - Path param: `nodeId` (URL-encoded pod ID or repo name slug).
 *     - Response `200`: `{ globalContext, node, needsRuleSync, inboxMessages,
 *       sentMessages, neighbors, localContextMarkdown }`.
 *     - Response `400`: `{ error: string }` when `nodeId` is empty.
 *     - Response `404`: `{ error: string }` when no pod matches exact, slug, or
 *       `<slug>-cli` lookup.
 *     - Response `500`: `{ error: string }` on unexpected DB/markdown error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding read-only fields to the CLI `baton status` / `baton connect`
 *     context payload or adjusting how `needsRuleSync` / `neighbors` are
 *     derived.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Auto-ACKing PM rules, updating `lastMcpSyncAt`, or mutating pod status —
 *     those write side-effects belong strictly in `POST /api/mcp/sync`
 *     (`src/app/api/mcp/sync/route.ts`). Keep this `GET` endpoint pure and
 *     side-effect-free.
 *   - Markdown layout of `CURRENT_CONTEXT.md` — edit
 *     `buildLocalContextMarkdown` in `src/lib/llm.ts`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `cli/baton.mjs` (`runInit` post-onboard refresh, `runConnect`
 *     watch loop, and `runStatus`).
 *   - Depends on `src/lib/db.ts` (`getDomainNode`, `getGlobalContext`,
 *     `listDomainNodes`, `listPeerMessages`) and `src/lib/llm.ts`
 *     (`buildLocalContextMarkdown`).
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import {
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
} from "@/lib/db";
import { buildLocalContextMarkdown } from "@/lib/llm";

// Disable route caching so CLI polling always observes fresh PM rules and peer messages.
export const dynamic = "force-dynamic";

/** Converts an arbitrary repo/pod string into a lowercase kebab-case slug for fallback lookup. */
function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * GET /api/context/[nodeId]
 * Pure read endpoint returning a pod's live global rules, inbox, neighbors,
 * and compiled `CURRENT_CONTEXT.md` without modifying SQLite state.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ nodeId: string }> }
) {
  try {
    // 1. Decode and validate the dynamic `[nodeId]` route segment.
    const { nodeId: rawId } = await context.params;
    const decoded = decodeURIComponent(rawId || "").trim();
    if (!decoded) {
      return NextResponse.json(
        { error: "nodeId parameter is required." },
        { status: 400 }
      );
    }

    // 2. Three-stage lookup: exact ID -> slugified ID -> `-cli` suffix (created when colliding with seeded nodes).
    const node =
      getDomainNode(decoded) ||
      getDomainNode(slugify(decoded)) ||
      getDomainNode(`${slugify(decoded)}-cli`);

    if (!node) {
      return NextResponse.json(
        {
          error: `Domain pod '${decoded}' is not registered in Baton yet. Run 'baton init' inside the repository first.`,
        },
        { status: 404 }
      );
    }

    // 3. Hydrate global rules, neighbor topology, and pod-scoped peer messages.
    const globalContext = getGlobalContext();
    const allNodes = listDomainNodes();
    const allMessages = listPeerMessages(100);
    const peerPods = allNodes.filter((n) => n.id !== node.id);
    // Bidirectional dependency neighbors (pods this node depends on OR pods that depend on it).
    const neighbors = peerPods.filter(
      (n) =>
        node.dependencies.includes(n.id) || n.dependencies.includes(node.id)
    );
    const relatedMessages = allMessages.filter(
      (m) =>
        m.toNodeId === node.id ||
        m.fromNodeId === node.id ||
        m.toNodeId === "all"
    );
    // Unanswered peer messages addressed directly to this pod.
    const inboxMessages = allMessages.filter(
      (m) => m.toNodeId === node.id && m.status === "open"
    );
    // Most recent 15 outgoing messages sent by this pod.
    const sentMessages = allMessages
      .filter((m) => m.fromNodeId === node.id)
      .slice(0, 15);
    // Flag stale rule state whenever acked version trails the Brain or status was marked `rule_update`.
    const needsRuleSync =
      node.ackedContextVersion < globalContext.contextVersion ||
      node.status === "rule_update";

    // 4. Render fresh `.baton/CURRENT_CONTEXT.md` (fall back to all peerPods when no explicit dependencies exist).
    const localContextMarkdown = buildLocalContextMarkdown(
      node,
      globalContext,
      neighbors.length > 0 ? neighbors : peerPods,
      relatedMessages
    );

    // Return lightweight neighbor projections (omitting full snapshots/ADRs) to keep payload compact.
    return NextResponse.json({
      globalContext,
      node,
      needsRuleSync,
      inboxMessages,
      sentMessages,
      neighbors: neighbors.map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        humanOwner: n.humanOwner,
        activeAgent: n.activeAgent,
        currentTask: n.currentTask,
        exposedContracts: n.exposedContracts,
        summary: n.summary,
        ackedContextVersion: n.ackedContextVersion,
      })),
      localContextMarkdown,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch live node context";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
