import { NextRequest, NextResponse } from "next/server";
import {
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages, listOpenQuestions, listAgentTasks,
} from "@/lib/db";
import { buildLocalContextMarkdown } from "@/lib/llm";

// Disable route caching so CLI polling always observes fresh PM rules and peer messages.
export const dynamic = "force-dynamic";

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

    const node = getDomainNode(decoded);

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
    const allMessages = listPeerMessages(100, node.id);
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
    const inboxMessages = listOpenQuestions(node.id);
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
      [...inboxMessages, ...relatedMessages.filter(m => m.status !== "open")],
      listAgentTasks(-1, {toNodeId: node.id, activeOnly: true})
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
