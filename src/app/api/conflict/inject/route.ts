import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  saveGlobalContext,
  upsertDomainNode,
} from "@/lib/db";
import { analyzeBlastRadius } from "@/lib/llm";
import type { DomainNode, ExecutionMode, GlobalConstraint } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    let body: { rule?: unknown; severity?: unknown; mode?: unknown };
    try {
      body = (await req.json()) as {
        rule?: unknown;
        severity?: unknown;
        mode?: unknown;
      };
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!body || typeof body.rule !== "string" || !body.rule.trim()) {
      return NextResponse.json(
        { error: "Requirement rule text (non-empty string) is required." },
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
      rule: body.rule.trim().slice(0, 600),
      severity,
      createdAt: now,
    };

    // Analyze blast radius BEFORE persisting so live-mode failures remain atomic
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

    const affectedMap = new Map(affected.map((item) => [item.nodeId, item]));
    const updatedNodes: DomainNode[] = [];
    const newlyPausedNodes: DomainNode[] = [];
    const affectedNodeIds: string[] = [];

    const eventId = `evt-${crypto.randomBytes(4).toString("hex")}`;

    runInTransaction(() => {
      saveGlobalContext(updatedGlobalContext);

      for (const node of nodes) {
        const impact = affectedMap.get(node.id);
        if (!impact) continue;

        const impactedAdrSet = new Set(impact.affectedAdrIds);
        const updatedAdrs = node.adrs.map((adr) => {
          if (adr.status !== "active" || !impactedAdrSet.has(adr.id)) return adr;
          return {
            ...adr,
            status: "conflicted" as const,
            conflictReason: impact.conflictReason,
            proposedResolution: impact.proposedResolution,
            rejectedNote: undefined,
            conflictTraceLabel: traceLabel,
            conflictReplayed: replayed,
            updatedAt: now,
          };
        });

        const newlyFlagged = updatedAdrs.some(
          (a) => a.status === "conflicted" && a.updatedAt === now
        );

        // Fallback: if LLM returned an unknown ADR id, flag the first ACTIVE ADR (never a superseded one!)
        let finalAdrs = updatedAdrs;
        if (!newlyFlagged) {
          const firstActiveIdx = updatedAdrs.findIndex(
            (a) => a.status === "active"
          );
          if (firstActiveIdx !== -1) {
            finalAdrs = updatedAdrs.map((adr, idx) =>
              idx === firstActiveIdx
                ? {
                    ...adr,
                    status: "conflicted" as const,
                    conflictReason: impact.conflictReason,
                    proposedResolution: impact.proposedResolution,
                    rejectedNote: undefined,
                    conflictTraceLabel: traceLabel,
                    conflictReplayed: replayed,
                    updatedAt: now,
                  }
                : adr
            );
          }
        }

        // Only hard constraints auto-pause agents; soft constraints flag as advisory "conflict"
        const shouldPause = severity === "hard" && impact.shouldPauseAgent;
        const nextStatus: DomainNode["status"] = shouldPause
          ? "paused"
          : node.status === "paused"
            ? "paused"
            : "conflict";

        const updatedNode: DomainNode = {
          ...node,
          status: nextStatus,
          adrs: finalAdrs,
          updatedAt: now,
        };

        upsertDomainNode(updatedNode);
        updatedNodes.push(updatedNode);
        affectedNodeIds.push(updatedNode.id);
        if (shouldPause) {
          newlyPausedNodes.push(updatedNode);
        }
      }

      addActivityEvent({
        id: eventId,
        type: "conflict_injected",
        title: `Requirement injected (v${updatedGlobalContext.contextVersion}): ${affectedNodeIds.length} of ${nodes.length} services impacted`,
        detail: `[${severity.toUpperCase()}] "${newConstraint.rule}" — ${
          newlyPausedNodes.length > 0
            ? `Auto-paused ${newlyPausedNodes.length} agent(s).`
            : affectedNodeIds.length > 0
              ? `Flagged ${affectedNodeIds.length} service(s) for advisory review (no new agents paused).`
              : "Zero active ADR conflicts detected."
        } (${traceLabel})`,
        nodeIds: affectedNodeIds,
        actor: "Orchestrator Brain",
        executionMode: mode,
        replayed,
        createdAt: now,
      });

      if (newlyPausedNodes.length > 0) {
        addActivityEvent({
          id: `evt-${crypto.randomBytes(4).toString("hex")}`,
          type: "agent_paused",
          title: `Auto-paused agents on ${newlyPausedNodes
            .map((n) => n.name)
            .join(", ")}`,
          detail: `Agents halted from emitting PRs against invalidated ADRs pending human reconciliation.`,
          nodeIds: newlyPausedNodes.map((n) => n.id),
          actor: "Blast-Radius Guard",
          executionMode: mode,
          replayed,
          createdAt: new Date(Date.now() + 10).toISOString(),
        });
      }
    });

    return NextResponse.json({
      affectedNodeIds,
      updatedNodes,
      pausedCount: newlyPausedNodes.length,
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
