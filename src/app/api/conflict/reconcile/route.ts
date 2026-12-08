import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";
import { generateMermaidDiagram } from "@/lib/mermaid";
import type { ADR, DomainNode } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    let body: {
      nodeId?: unknown;
      adrId?: unknown;
      approve?: unknown;
      customResolution?: unknown;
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
      typeof body.adrId !== "string" ||
      !body.adrId.trim()
    ) {
      return NextResponse.json(
        { error: "nodeId and adrId (strings) are required." },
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

    if (targetAdr.status !== "conflicted") {
      return NextResponse.json(
        {
          error: `ADR '${targetAdr.title}' is currently '${targetAdr.status}' and does not require reconciliation.`,
        },
        { status: 400 }
      );
    }

    const globalContext = getGlobalContext();
    const now = new Date().toISOString();
    const approve = body.approve !== false;
    const customResolution =
      typeof body.customResolution === "string"
        ? body.customResolution.trim()
        : "";
    const eventId = `evt-${crypto.randomBytes(4).toString("hex")}`;

    if (approve) {
      const nextVersion = targetAdr.version + 1;
      const cleanTitle = targetAdr.title.replace(/\s*\(Re-aligned\)$/i, "");
      const promotedAdr: ADR = {
        id: `${targetAdr.id.replace(/-v\d+$/, "")}-v${nextVersion}-${crypto
          .randomBytes(2)
          .toString("hex")}`,
        title: `${cleanTitle} (Re-aligned)`,
        decision:
          customResolution || targetAdr.proposedResolution || targetAdr.decision,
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

      const updatedAdrs: ADR[] = node.adrs.flatMap((adr) => {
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
      const nextStatus: DomainNode["status"] =
        remainingConflicts.length === 0 ? "synced" : node.status;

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

      runInTransaction(() => {
        upsertDomainNode(updatedNode);
        addActivityEvent({
          id: eventId,
          type: "reconciled",
          title: `Approved re-alignment on ${node.name} (${cleanTitle} → v${nextVersion})`,
          detail:
            nextStatus === "synced"
              ? `Superseded conflicted ADR v${targetAdr.version}${customResolution ? " with custom human resolution" : ""}, cleared blast radius, and resumed ${node.activeAgent}.`
              : `Superseded conflicted ADR v${targetAdr.version}. ${remainingConflicts.length} conflict(s) still pending approval.`,
          nodeIds: [node.id],
          actor: `${node.humanOwner} (Human Approval)`,
          executionMode: "live",
          replayed: false,
          createdAt: now,
        });
      });

      const allNodes = listDomainNodes();
      const mermaidDiagram = generateMermaidDiagram(globalContext, allNodes);
      return NextResponse.json({
        updatedNode,
        mermaidDiagram,
        eventId,
      });
    }

    // Hold / Reject automated proposal: record note cleanly WITHOUT polluting proposedResolution
    const updatedAdrs = node.adrs.map((adr) =>
      adr.id === targetAdr.id
        ? {
            ...adr,
            rejectedNote: `Automated proposal held by ${node.humanOwner} at ${new Date(
              now
            ).toLocaleTimeString()} — edit custom resolution before approving.`,
            updatedAt: now,
          }
        : adr
    );

    const updatedNode: DomainNode = {
      ...node,
      status: node.status === "conflict" ? "conflict" : "paused",
      adrs: updatedAdrs,
      updatedAt: now,
    };

    runInTransaction(() => {
      upsertDomainNode(updatedNode);
      addActivityEvent({
        id: eventId,
        type: "reconciled",
        title: `Proposal held on ${node.name} — ${
          updatedNode.status === "paused"
            ? "agent remains PAUSED"
            : "conflict remains flagged"
        }`,
        detail: `Human reviewer held proposed resolution for "${targetAdr.title}" pending custom architectural edit.`,
        nodeIds: [node.id],
        actor: `${node.humanOwner} (Human Review)`,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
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
