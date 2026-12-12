import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent, detectLlmStatus, getCachedHandoff, getVersions,
  runInTransaction, saveCachedHandoff,
} from "@/lib/db";
import { getHandoffInputs } from "@/lib/handoff-inputs";
import { compileHandoffPackage } from "@/lib/llm";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const nodeId = typeof body?.nodeId === "string" ? body.nodeId.trim() : "";
  if (!nodeId) return NextResponse.json({ error: "A pod ID is required." }, {status: 400});
  if (body.mode !== undefined && body.mode !== "live" && body.mode !== "replay") {
    return NextResponse.json({error:"Choose replay or live mode."}, {status:400});
  }
  const mode = body.mode === "live" ? "live" : "replay";
  try {
    if (mode === "live" && !detectLlmStatus().configured) {
      return NextResponse.json({error: "LIVE_API_NOT_CONFIGURED: Choose Local Synthesis or configure a provider."}, {status: 400});
    }
    if (body.force !== true) {
      const cached = getCachedHandoff(nodeId);
      if (cached?.executionMode === mode && cached.handoffRevision === getVersions().handoff) {
        return NextResponse.json(cached);
      }
    }

    // Never hold a database transaction open during a provider request.
    for (let attempt = 0; attempt < 2; attempt++) {
      const inputs = getHandoffInputs(nodeId);
      if (!inputs) return NextResponse.json({ error: "Pod not found." }, {status: 404});
      const {node, globalContext, neighbors, relatedMessages, tasks, revision} = inputs;
      const handoff = await compileHandoffPackage(node, globalContext, neighbors, relatedMessages, mode, tasks);
      handoff.handoffRevision = revision;
      const saved = runInTransaction(() => {
        if (revision !== getVersions().handoff) return false;
        saveCachedHandoff(handoff);
        addActivityEvent({
          id: crypto.randomUUID(), type: "handoff_compiled",
          title: `Compiled handoff for ${node.name}`,
          detail: `Rules v${handoff.contextVersion} · revision ${revision} · ${handoff.traceLabel || mode}`,
          nodeIds: [nodeId], actor: node.humanOwner, executionMode: mode,
          replayed: handoff.replayed, createdAt: handoff.generatedAt,
        });
        return true;
      });
      if (saved) return NextResponse.json(handoff);
      if (mode === "live") break; // A retry can incur a second provider charge.
    }
    return NextResponse.json({ error: "The workspace changed during compilation. Recompile to use the latest inputs." }, {status: 409});
  } catch (err) {
    const error = err instanceof Error ? err.message : "Failed to compile handoff";
    return NextResponse.json({ error }, {status: 500});
  }
}
