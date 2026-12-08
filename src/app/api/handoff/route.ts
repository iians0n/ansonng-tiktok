import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  saveCachedHandoff,
} from "@/lib/db";
import { compileHandoffPackage } from "@/lib/llm";
import type { ExecutionMode } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      nodeId?: string;
      mode?: ExecutionMode;
    };

    if (!body?.nodeId) {
      return NextResponse.json(
        { error: "nodeId is required." },
        { status: 400 }
      );
    }

    const mode: ExecutionMode = body.mode === "live" ? "live" : "replay";
    const node = getDomainNode(body.nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Domain node '${body.nodeId}' not found.` },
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

    const handoff = await compileHandoffPackage(
      node,
      globalContext,
      neighbors,
      mode
    );

    saveCachedHandoff(handoff);

    addActivityEvent({
      id: `evt-${crypto.randomBytes(4).toString("hex")}`,
      type: "handoff_compiled",
      title: `Dual-Mode Handoff compiled for ${node.name}`,
      detail: `Compiled Human Brief & Agent Context Payload at Context v${handoff.contextVersion} (${handoff.agentPayload.forbiddenApproaches.length} DO NOT REPEAT guardrails). ${handoff.traceLabel || ""}`.trim(),
      nodeIds: [node.id],
      actor: node.humanOwner,
      executionMode: mode,
      replayed: handoff.replayed,
      createdAt: handoff.generatedAt,
    });

    return NextResponse.json(handoff);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to compile handoff";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
