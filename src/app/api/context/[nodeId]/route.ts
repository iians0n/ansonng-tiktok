import { NextRequest, NextResponse } from "next/server";
import { getDomainNode, getGlobalContext, listDomainNodes } from "@/lib/db";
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
          error: `Domain node '${decoded}' is not registered in Baton yet. Run 'baton join' inside the repository first.`,
        },
        { status: 404 }
      );
    }

    const globalContext = getGlobalContext();
    const allNodes = listDomainNodes();
    const neighbors = allNodes.filter(
      (n) =>
        n.id !== node.id &&
        (node.dependencies.includes(n.id) || n.dependencies.includes(node.id))
    );
    const upstreamDependencies = allNodes.filter((n) =>
      node.dependencies.includes(n.id)
    );
    const upstreamPaused = upstreamDependencies.filter(
      (n) => n.status === "paused" || n.status === "conflict"
    );
    const conflictedAdrs = node.adrs.filter((a) => a.status === "conflicted");
    const localContextMarkdown = buildLocalContextMarkdown(
      node,
      globalContext,
      neighbors
    );

    return NextResponse.json({
      globalContext,
      node,
      neighbors: neighbors.map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        humanOwner: n.humanOwner,
        activeAgent: n.activeAgent,
        summary: n.summary,
        contextVersion: n.contextVersion,
      })),
      upstreamPaused: upstreamPaused.map((n) => ({
        id: n.id,
        name: n.name,
        status: n.status,
        humanOwner: n.humanOwner,
      })),
      paused: node.status === "paused",
      conflictedAdrs,
      localContextMarkdown,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch live node context";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
