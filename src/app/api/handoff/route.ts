import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getCachedHandoff,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  saveCachedHandoff,
} from "@/lib/db";
import { compileHandoffPackage } from "@/lib/llm";
import type { ExecutionMode } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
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

    const mode: ExecutionMode = body.mode === "live" ? "live" : "replay";
    const force = Boolean(body.force);
    const node = getDomainNode(body.nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Domain node '${body.nodeId}' not found.` },
        { status: 404 }
      );
    }

    const globalContext = getGlobalContext();

    // Serve valid persisted cache if not explicitly forcing a recompile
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

    const allNodes = listDomainNodes();
    const neighbors = allNodes.filter(
      (n) =>
        n.id !== node.id &&
        (node.dependencies.includes(n.id) || n.dependencies.includes(node.id))
    );

    const handoff = await compileHandoffPackage(
      node,
      globalContext,
      neighbors,
      mode
    );

    runInTransaction(() => {
      saveCachedHandoff(handoff);
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "handoff_compiled",
        title: `Dual-Mode Handoff compiled for ${node.name}`,
        detail: `Compiled Human Brief & Agent Context Payload at Context v${handoff.contextVersion} (${handoff.agentPayload.forbiddenApproaches.length} DO NOT REPEAT guardrails). (${handoff.traceLabel || mode})`,
        nodeIds: [node.id],
        actor: node.humanOwner,
        executionMode: mode,
        replayed: handoff.replayed,
        createdAt: handoff.generatedAt,
      });
    });

    return NextResponse.json(handoff);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to compile handoff";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
