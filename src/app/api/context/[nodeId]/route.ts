import { NextRequest, NextResponse } from "next/server";
import {
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  listPeerMessages,
} from "@/lib/db";
import { buildLocalContextMarkdown } from "@/lib/llm";

export const dynamic = "force-dynamic";

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ nodeId: string }> }
) {
  try {
    const { nodeId: rawId } = await context.params;
    const decoded = decodeURIComponent(rawId || "").trim();
    if (!decoded) {
      return NextResponse.json(
        { error: "nodeId parameter is required." },
        { status: 400 }
      );
    }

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

    const globalContext = getGlobalContext();
    const allNodes = listDomainNodes();
    const allMessages = listPeerMessages(100);
    const peerPods = allNodes.filter((n) => n.id !== node.id);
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
    const inboxMessages = allMessages.filter(
      (m) => m.toNodeId === node.id && m.status === "open"
    );
    const sentMessages = allMessages
      .filter((m) => m.fromNodeId === node.id)
      .slice(0, 15);
    const needsRuleSync =
      node.ackedContextVersion < globalContext.contextVersion ||
      node.status === "rule_update";

    const localContextMarkdown = buildLocalContextMarkdown(
      node,
      globalContext,
      neighbors.length > 0 ? neighbors : peerPods,
      relatedMessages
    );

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
