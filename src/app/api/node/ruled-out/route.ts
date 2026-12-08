import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { addActivityEvent, getDomainNode, upsertDomainNode } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      nodeId?: string;
      approach?: string;
      reasonRejected?: string;
      author?: string;
    };

    if (!body?.nodeId || !body?.approach?.trim() || !body?.reasonRejected?.trim()) {
      return NextResponse.json(
        { error: "nodeId, approach, and reasonRejected are required." },
        { status: 400 }
      );
    }

    const node = getDomainNode(body.nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Domain node '${body.nodeId}' not found.` },
        { status: 404 }
      );
    }

    const now = new Date().toISOString();
    const item = {
      id: `ro-${crypto.randomBytes(4).toString("hex")}`,
      approach: body.approach.trim(),
      reasonRejected: body.reasonRejected.trim(),
      author: body.author?.trim() || node.humanOwner,
      createdAt: now,
    };

    const updatedNode = {
      ...node,
      ruledOut: [item, ...node.ruledOut],
      updatedAt: now,
    };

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

    return NextResponse.json({ updatedNode, item });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to log dead end";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
