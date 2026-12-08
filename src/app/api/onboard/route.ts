import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown, synthesizeOnboardSnapshot } from "@/lib/llm";
import type { ADR, DomainNode, ExecutionMode, IntentSnapshot, RuledOutItem } from "@/lib/types";

export const dynamic = "force-dynamic";

function slugifyRepoName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `repo-${crypto.randomBytes(3).toString("hex")}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as IntentSnapshot & {
      mode?: ExecutionMode | "auto";
      activeAgent?: string;
    };

    if (!body || typeof body.repoName !== "string" || !body.repoName.trim()) {
      return NextResponse.json(
        { error: "Invalid IntentSnapshot: repoName is required." },
        { status: 400 }
      );
    }

    const llmStatus = detectLlmStatus();
    const requestedMode: ExecutionMode =
      body.mode === "live"
        ? "live"
        : body.mode === "replay"
          ? "replay"
          : llmStatus.configured
            ? "live"
            : "replay";

    const snapshot: IntentSnapshot = {
      repoName: body.repoName.trim(),
      owner: body.owner?.trim() || "Local Engineer",
      branch: body.branch?.trim() || "main",
      directoryTree: Array.isArray(body.directoryTree) ? body.directoryTree : [],
      manifests:
        body.manifests && typeof body.manifests === "object"
          ? body.manifests
          : {},
      docs: Array.isArray(body.docs) ? body.docs : [],
      intentComments: Array.isArray(body.intentComments)
        ? body.intentComments
        : [],
      recentCommits: Array.isArray(body.recentCommits) ? body.recentCommits : [],
      capturedAt: body.capturedAt || new Date().toISOString(),
      activeAgent: body.activeAgent?.trim() || "Claude Code (Local)",
    };

    const globalContext = getGlobalContext();
    const existingNodes = listDomainNodes();
    const nodeId = slugifyRepoName(snapshot.repoName);
    const existingSelf = getDomainNode(nodeId);
    const otherNodes = existingNodes.filter((n) => n.id !== nodeId);

    const { result, replayed, traceLabel } = await synthesizeOnboardSnapshot(
      snapshot,
      globalContext,
      otherNodes,
      requestedMode
    );

    const now = new Date().toISOString();
    const conflictByTitle = new Map(
      result.detectedConflicts.map((c) => [c.adrTitle.toLowerCase(), c])
    );

    const adrs: ADR[] = result.inferredADRs.map((a, idx) => {
      const conflictMatch = conflictByTitle.get(a.title.toLowerCase());
      return {
        id: `adr-${nodeId}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
        title: a.title,
        decision: a.decision,
        rationale: a.rationale,
        constraints: Array.isArray(a.constraints) ? a.constraints : [],
        status: conflictMatch ? "conflicted" : "active",
        version: a.version || 1,
        conflictReason: conflictMatch?.conflictReason,
        proposedResolution: conflictMatch?.proposedResolution,
        updatedAt: now,
      };
    });

    const conflicts = adrs.filter((a) => a.status === "conflicted");

    const ruledOut: RuledOutItem[] = [
      ...(existingSelf?.ruledOut || []),
      ...result.inferredRuledOut
        .filter(
          (item) =>
            !(existingSelf?.ruledOut || []).some(
              (prev) => prev.approach === item.approach
            )
        )
        .map((r, idx) => ({
          id: `ro-${nodeId}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
          approach: r.approach,
          reasonRejected: r.reasonRejected,
          author: r.author || snapshot.owner,
          createdAt: now,
        })),
    ];

    const status: DomainNode["status"] =
      conflicts.length > 0
        ? "paused"
        : existingSelf
          ? "synced"
          : "pending_review";

    const node: DomainNode = {
      id: nodeId,
      name: result.name,
      summary: result.summary,
      status,
      humanOwner: snapshot.owner,
      activeAgent: snapshot.activeAgent || "Claude Code (Local)",
      ownedFiles: result.ownedFiles,
      dependencies: result.dependencies,
      adrs,
      ruledOut,
      latestSnapshot: snapshot,
      dataSource: "real_cli",
      contextVersion: globalContext.contextVersion,
      updatedAt: now,
    };

    upsertDomainNode(node);

    const neighbors = otherNodes.filter(
      (n) =>
        node.dependencies.includes(n.id) || n.dependencies.includes(node.id)
    );
    const localContextMarkdown = buildLocalContextMarkdown(
      node,
      globalContext,
      neighbors
    );

    addActivityEvent({
      id: `evt-${crypto.randomBytes(4).toString("hex")}`,
      type: "onboard",
      title: `${node.name} onboarded via CLI (${status === "paused" ? "CONFLICT • PAUSED" : status === "pending_review" ? "PENDING REVIEW" : "SYNCED"})`,
      detail: `Captured ${snapshot.directoryTree.length} paths, ${Object.keys(snapshot.manifests).length} manifests, ${snapshot.intentComments.length} intent comments, ${snapshot.recentCommits.length} commits from branch '${snapshot.branch}'. ${traceLabel}`,
      nodeIds: [node.id, ...node.dependencies],
      actor: `${node.humanOwner} (CLI)`,
      executionMode: requestedMode,
      replayed,
      createdAt: now,
    });

    return NextResponse.json({
      node,
      conflicts,
      localContextMarkdown,
      executionMode: requestedMode,
      replayed,
      traceLabel,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onboard failed";
    const status = message.startsWith("LIVE_API_NOT_CONFIGURED") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
