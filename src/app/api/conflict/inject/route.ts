import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getGlobalContext,
  listDomainNodes,
  saveGlobalContext,
  upsertDomainNode,
} from "@/lib/db";
import { analyzeBlastRadius } from "@/lib/llm";
import type { DomainNode, ExecutionMode, GlobalConstraint } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      rule?: string;
      severity?: "hard" | "soft";
      mode?: ExecutionMode;
    };

    if (!body?.rule || !body.rule.trim()) {
      return NextResponse.json(
        { error: "Requirement rule text is required." },
        { status: 400 }
      );
    }

    const severity: "hard" | "soft" = body.severity === "soft" ? "soft" : "hard";
    const mode: ExecutionMode = body.mode === "live" ? "live" : "replay";
    const now = new Date().toISOString();

    const globalContext = getGlobalContext();
    const nodes = listDomainNodes();

    const newConstraint: GlobalConstraint = {
      id: `c-${crypto.randomBytes(4).toString("hex")}`,
      rule: body.rule.trim(),
      severity,
      createdAt: now,
    };

    // Analyze blast radius BEFORE persisting constraint so live-mode failures stay atomic
    const { affected, replayed, traceLabel } = await analyzeBlastRadius(
      newConstraint,
      nodes,
      mode
    );

    const updatedGlobalContext = {
      ...globalContext,
      contextVersion: globalContext.contextVersion + 1,
      constraints: [newConstraint, ...globalContext.constraints],
      updatedAt: now,
    };
    saveGlobalContext(updatedGlobalContext);

    const affectedMap = new Map(affected.map((item) => [item.nodeId, item]));
    const updatedNodes: DomainNode[] = [];
    const affectedNodeIds: string[] = [];

    for (const node of nodes) {
      const impact = affectedMap.get(node.id);
      if (!impact) continue;

      const impactedAdrSet = new Set(impact.affectedAdrIds);
      const updatedAdrs = node.adrs.map((adr) => {
        if (!impactedAdrSet.has(adr.id)) return adr;
        return {
          ...adr,
          status: "conflicted" as const,
          conflictReason: impact.conflictReason,
          proposedResolution: impact.proposedResolution,
          updatedAt: now,
        };
      });

      const hasConflictedAdr = updatedAdrs.some(
        (a) => a.status === "conflicted"
      );

      // Fallback: if LLM returned an unknown ADR id, flag the first active ADR
      const finalAdrs =
        hasConflictedAdr || updatedAdrs.length === 0
          ? updatedAdrs
          : updatedAdrs.map((adr, idx) =>
              idx === 0
                ? {
                    ...adr,
                    status: "conflicted" as const,
                    conflictReason: impact.conflictReason,
                    proposedResolution: impact.proposedResolution,
                    updatedAt: now,
                  }
                : adr
            );

      const updatedNode: DomainNode = {
        ...node,
        status: impact.shouldPauseAgent ? "paused" : "conflict",
        adrs: finalAdrs,
        updatedAt: now,
      };

      upsertDomainNode(updatedNode);
      updatedNodes.push(updatedNode);
      affectedNodeIds.push(updatedNode.id);
    }

    const eventId = `evt-${crypto.randomBytes(4).toString("hex")}`;
    addActivityEvent({
      id: eventId,
      type: "conflict_injected",
      title: `Requirement injected (v${updatedGlobalContext.contextVersion}): ${affectedNodeIds.length} of ${nodes.length} services impacted`,
      detail: `[${severity.toUpperCase()}] "${newConstraint.rule}" — Auto-paused ${updatedNodes.filter((n) => n.status === "paused").length} agent(s). ${traceLabel}`,
      nodeIds: affectedNodeIds,
      actor: "Orchestrator Brain",
      executionMode: mode,
      replayed,
      createdAt: now,
    });

    if (updatedNodes.some((n) => n.status === "paused")) {
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "agent_paused",
        title: `Auto-paused agents on ${updatedNodes
          .filter((n) => n.status === "paused")
          .map((n) => n.name)
          .join(", ")}`,
        detail: `Agents halted from emitting PRs against invalidated ADRs pending human reconciliation.`,
        nodeIds: updatedNodes
          .filter((n) => n.status === "paused")
          .map((n) => n.id),
        actor: "Blast-Radius Guard",
        executionMode: mode,
        replayed,
        createdAt: new Date(Date.now() + 10).toISOString(),
      });
    }

    return NextResponse.json({
      affectedNodeIds,
      updatedNodes,
      eventId,
      constraint: newConstraint,
      contextVersion: updatedGlobalContext.contextVersion,
      executionMode: mode,
      replayed,
      traceLabel,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to inject requirement";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
