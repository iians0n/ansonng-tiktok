import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    let body: { nodeId?: unknown };
    try {
      body = (await req.json()) as { nodeId?: unknown };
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

    const node = getDomainNode(body.nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Domain node '${body.nodeId}' not found.` },
        { status: 404 }
      );
    }

    const globalContext = getGlobalContext();
    const now = new Date().toISOString();
    const hasConflicts = node.adrs.some((a) => a.status === "conflicted");
    const updatedNode = {
      ...node,
      status: hasConflicts ? ("paused" as const) : ("synced" as const),
      contextVersion: globalContext.contextVersion,
      updatedAt: now,
    };

    runInTransaction(() => {
      upsertDomainNode(updatedNode);
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "node_approved",
        title: `${node.name} approved into active architecture`,
        detail: `Orchestrator onboarding review passed; node synced at Context v${globalContext.contextVersion}.`,
        nodeIds: [node.id],
        actor: `${node.humanOwner} (Lead Approval)`,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({ updatedNode });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Approve failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
