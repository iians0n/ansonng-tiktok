import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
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
      approach: body.approach.trim().slice(0, 300),
      reasonRejected: body.reasonRejected.trim().slice(0, 500),
      author:
        typeof body.author === "string" && body.author.trim()
          ? body.author.trim().slice(0, 80)
          : node.humanOwner,
      createdAt: now,
    };

    const updatedNode = {
      ...node,
      ruledOut: [item, ...node.ruledOut],
      updatedAt: now,
    };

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
