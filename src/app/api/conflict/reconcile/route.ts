import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  upsertDomainNode,
} from "@/lib/db";
import { generateMermaidDiagram } from "@/lib/mermaid";
import type { ADR, DomainNode } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      nodeId?: string;
      adrId?: string;
      approve?: boolean;
      customResolution?: string;
    };

    if (!body?.nodeId || !body?.adrId) {
      return NextResponse.json(
        { error: "nodeId and adrId are required." },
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

    const targetAdr = node.adrs.find((a) => a.id === body.adrId);
    if (!targetAdr) {
      return NextResponse.json(
        { error: `ADR '${body.adrId}' not found on node '${body.nodeId}'.` },
        { status: 404 }
      );
    }

    const globalContext = getGlobalContext();
    const now = new Date().toISOString();
    const approve = body.approve !== false;
    const eventId = `evt-${crypto.randomBytes(4).toString("hex")}`;

    let updatedAdrs: ADR[];
    let nextStatus = node.status;

    if (approve) {
      const nextVersion = targetAdr.version + 1;
      const cleanTitle = targetAdr.title.replace(/\s*\(Re-aligned\)$/i, "");
      const promotedAdr: ADR = {
        id: `${targetAdr.id.replace(/-v\d+$/, "")}-v${nextVersion}`,
        title: `${cleanTitle} (Re-aligned)`,
        decision:
          body.customResolution?.trim() ||
          targetAdr.proposedResolution ||
          targetAdr.decision,
        rationale: `Human-approved re-alignment superseding v${targetAdr.version}. Resolved: ${
          targetAdr.conflictReason || "Global constraint update."
        }`,
        constraints: [
          `Aligned with Global Context v${globalContext.contextVersion}`,
          `Approved by ${node.humanOwner}`,
        ],
        status: "active",
        version: nextVersion,
        updatedAt: now,
      };

      updatedAdrs = node.adrs.flatMap((adr) => {
        if (adr.id !== targetAdr.id) return [adr];
        return [
          promotedAdr,
          {
            ...adr,
            status: "superseded" as const,
            updatedAt: now,
          },
        ];
      });

      const remainingConflicts = updatedAdrs.filter(
        (a) => a.status === "conflicted"
      );
      nextStatus = remainingConflicts.length === 0 ? "synced" : node.status;

      const updatedNode: DomainNode = {
        ...node,
        status: nextStatus,
        adrs: updatedAdrs,
        contextVersion:
          nextStatus === "synced"
            ? globalContext.contextVersion
            : node.contextVersion,
        updatedAt: now,
      };

      upsertDomainNode(updatedNode);

      addActivityEvent({
        id: eventId,
        type: "reconciled",
        title: `Approved re-alignment on ${node.name} (${targetAdr.title} → v${nextVersion})`,
        detail:
          nextStatus === "synced"
            ? `Superseded conflicted ADR v${targetAdr.version}, cleared blast radius, and resumed ${node.activeAgent}.`
            : `Superseded conflicted ADR v${targetAdr.version}. ${remainingConflicts.length} conflict(s) still pending approval.`,
        nodeIds: [node.id],
        actor: `${node.humanOwner} (Human Approval)`,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });

      const allNodes = listDomainNodes();
      const mermaidDiagram = generateMermaidDiagram(globalContext, allNodes);
      return NextResponse.json({
        updatedNode,
        mermaidDiagram,
        eventId,
      });
    }

    // Reject automated proposal -> keep paused & note human review required
    updatedAdrs = node.adrs.map((adr) =>
      adr.id === targetAdr.id
        ? {
            ...adr,
            proposedResolution: `${
              adr.proposedResolution || ""
            } [Proposal rejected by ${node.humanOwner} — awaiting custom manual architecture edit.]`.trim(),
            updatedAt: now,
          }
        : adr
    );

    const updatedNode: DomainNode = {
      ...node,
      status: "paused",
      adrs: updatedAdrs,
      updatedAt: now,
    };
    upsertDomainNode(updatedNode);

    addActivityEvent({
      id: eventId,
      type: "reconciled",
      title: `Proposal rejected on ${node.name} — agent remains PAUSED`,
      detail: `Human reviewer rejected proposed resolution for "${targetAdr.title}"; agent remains halted pending manual resolution.`,
      nodeIds: [node.id],
      actor: `${node.humanOwner} (Human Review)`,
      executionMode: "live",
      replayed: false,
      createdAt: now,
    });

    const allNodes = listDomainNodes();
    const mermaidDiagram = generateMermaidDiagram(globalContext, allNodes);
    return NextResponse.json({
      updatedNode,
      mermaidDiagram,
      eventId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Reconciliation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
