import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  detectLlmStatus,
  getDomainNode,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  upsertDomainNode,
} from "@/lib/db";
import { buildLocalContextMarkdown, synthesizeOnboardSnapshot } from "@/lib/llm";
import type {
  ADR,
  DomainNode,
  ExecutionMode,
  IntentSnapshot,
  RuledOutItem,
} from "@/lib/types";

export const dynamic = "force-dynamic";

const MAX_ONBOARD_BODY_BYTES = 256 * 1024; // 256KB safety cap

function slugifyRepoName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `repo-${crypto.randomBytes(3).toString("hex")}`;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_ONBOARD_BODY_BYTES) {
      return NextResponse.json(
        { error: "IntentSnapshot payload exceeds 256KB limit." },
        { status: 413 }
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (!isPlainRecord(parsed) || typeof parsed.repoName !== "string" || !parsed.repoName.trim()) {
      return NextResponse.json(
        { error: "Invalid IntentSnapshot: repoName (non-empty string) is required." },
        { status: 400 }
      );
    }

    const llmStatus = detectLlmStatus();
    const requestedMode: ExecutionMode =
      parsed.mode === "live"
        ? "live"
        : parsed.mode === "replay"
          ? "replay"
          : llmStatus.configured
            ? "live"
            : "replay";

    const manifests: Record<string, string> = {};
    if (isPlainRecord(parsed.manifests)) {
      for (const [k, v] of Object.entries(parsed.manifests)) {
        if (typeof v === "string") manifests[k] = v;
      }
    }

    const docs = Array.isArray(parsed.docs)
      ? parsed.docs
          .filter(
            (d): d is { filename: string; content: string } =>
              isPlainRecord(d) &&
              typeof d.filename === "string" &&
              typeof d.content === "string"
          )
          .slice(0, 20)
      : [];

    const intentComments = Array.isArray(parsed.intentComments)
      ? parsed.intentComments
          .filter(
            (c): c is { file: string; line: number; tag: string; text: string } =>
              isPlainRecord(c) &&
              typeof c.file === "string" &&
              typeof c.line === "number" &&
              typeof c.tag === "string" &&
              typeof c.text === "string"
          )
          .slice(0, 50)
      : [];

    const recentCommits = Array.isArray(parsed.recentCommits)
      ? parsed.recentCommits
          .filter(
            (c): c is { hash: string; message: string; date: string } =>
              isPlainRecord(c) &&
              typeof c.hash === "string" &&
              typeof c.message === "string" &&
              typeof c.date === "string"
          )
          .slice(0, 20)
      : [];

    const directoryTree = Array.isArray(parsed.directoryTree)
      ? parsed.directoryTree
          .filter((p): p is string => typeof p === "string")
          .slice(0, 200)
      : [];

    const snapshot: IntentSnapshot = {
      repoName: parsed.repoName.trim().slice(0, 120),
      owner:
        typeof parsed.owner === "string" && parsed.owner.trim()
          ? parsed.owner.trim().slice(0, 80)
          : "Local Engineer",
      branch:
        typeof parsed.branch === "string" && parsed.branch.trim()
          ? parsed.branch.trim().slice(0, 80)
          : "main",
      directoryTree,
      manifests,
      docs,
      intentComments,
      recentCommits,
      capturedAt:
        typeof parsed.capturedAt === "string" && parsed.capturedAt
          ? parsed.capturedAt
          : new Date().toISOString(),
      activeAgent:
        typeof parsed.activeAgent === "string" && parsed.activeAgent.trim()
          ? parsed.activeAgent.trim().slice(0, 80)
          : "Claude Code (Local)",
    };

    const globalContext = getGlobalContext();
    const existingNodes = listDomainNodes();

    // Avoid clobbering a seeded baseline service if a local repo shares its slug
    let nodeId = slugifyRepoName(snapshot.repoName);
    let existingSelf = getDomainNode(nodeId);
    if (existingSelf && existingSelf.dataSource === "seeded") {
      nodeId = `${nodeId}-cli`;
      existingSelf = getDomainNode(nodeId);
    }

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

    // Merge ADRs non-destructively when re-onboarding: preserve reconciled (v>1),
    // superseded history, and active conflicts instead of wiping governance state!
    const preservedAdrs: ADR[] = existingSelf
      ? existingSelf.adrs.filter(
          (a) =>
            a.status === "conflicted" ||
            a.status === "superseded" ||
            a.version > 1
        )
      : [];

    const preservedTitleSet = new Set(
      preservedAdrs.map((a) =>
        a.title.replace(/\s*\(Re-aligned\)$/i, "").toLowerCase()
      )
    );

    const freshAdrs: ADR[] = result.inferredADRs
      .filter((a) => !preservedTitleSet.has(a.title.toLowerCase()))
      .map((a, idx) => {
        const conflictMatch = conflictByTitle.get(a.title.toLowerCase());
        const priorUnchanged = existingSelf?.adrs.find(
          (prev) =>
            prev.status === "active" &&
            prev.version === 1 &&
            prev.title.toLowerCase() === a.title.toLowerCase()
        );
        return {
          id:
            priorUnchanged?.id ||
            `adr-${nodeId}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
          title: a.title,
          decision: a.decision,
          rationale: a.rationale,
          constraints: Array.isArray(a.constraints) ? a.constraints : [],
          status: conflictMatch ? "conflicted" : "active",
          version: a.version || 1,
          conflictReason: conflictMatch?.conflictReason,
          proposedResolution: conflictMatch?.proposedResolution,
          conflictTraceLabel: conflictMatch ? traceLabel : undefined,
          conflictReplayed: conflictMatch ? replayed : undefined,
          updatedAt: now,
        };
      });

    const adrs: ADR[] = [...preservedAdrs, ...freshAdrs];
    const conflicts = adrs.filter((a) => a.status === "conflicted");

    const ruledOut: RuledOutItem[] = [
      ...(existingSelf?.ruledOut || []),
      ...result.inferredRuledOut
        .filter(
          (item) =>
            !(existingSelf?.ruledOut || []).some(
              (prev) =>
                prev.approach.toLowerCase() === item.approach.toLowerCase()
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

    // Preserve governance status on re-join: never auto-approve pending_review or clear active conflicts
    let status: DomainNode["status"];
    if (conflicts.length > 0) {
      status =
        existingSelf?.status === "conflict" && result.detectedConflicts.length === 0
          ? "conflict"
          : "paused";
    } else if (existingSelf) {
      status =
        existingSelf.status === "pending_review" ? "pending_review" : "synced";
    } else {
      status = "pending_review";
    }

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
      createdAt: existingSelf?.createdAt || now,
      updatedAt: now,
    };

    const neighbors = otherNodes.filter(
      (n) =>
        node.dependencies.includes(n.id) || n.dependencies.includes(node.id)
    );
    const localContextMarkdown = buildLocalContextMarkdown(
      node,
      globalContext,
      neighbors
    );

    runInTransaction(() => {
      upsertDomainNode(node);
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "onboard",
        title: `${node.name} ${existingSelf ? "re-synced" : "onboarded"} via CLI (${
          status === "paused"
            ? "CONFLICT • PAUSED"
            : status === "conflict"
              ? "SOFT CONFLICT"
              : status === "pending_review"
                ? "PENDING REVIEW"
                : "SYNCED"
        })`,
        detail: `Captured ${snapshot.directoryTree.length} paths, ${Object.keys(snapshot.manifests).length} manifests, ${snapshot.intentComments.length} intent comments, ${snapshot.recentCommits.length} commits from branch '${snapshot.branch}'. (${traceLabel})`,
        nodeIds: [node.id, ...node.dependencies],
        actor: `${node.humanOwner} (CLI)`,
        executionMode: requestedMode,
        replayed,
        createdAt: now,
      });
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
