/**
 * ============================================================================
 * FILE: src/app/api/tasks/[id]/update/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Updates a delegated `AgentTask`'s status (`in_progress` | `completed` |
 *   `blocked`), records the assignee agent's `resultSummary` & `artifacts`,
 *   merges any newly exposed contract onto the assignee's `DomainNode`, and
 *   posts a live completion/progress card back to the Space channel.
 * ============================================================================
 */

import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getAgentTask,
  getDomainNode,
  getGlobalContext,
  runInTransaction,
  saveAgentTask,
  saveChatMessage,
  upsertDomainNode,
} from "@/lib/db";
import type { AgentTask, AgentTaskStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<AgentTaskStatus>([
  "pending",
  "in_progress",
  "completed",
  "blocked",
]);

function detectAgentKind(
  label: string
): "claude" | "cursor" | "codex" | "antigravity" | "brain" | undefined {
  const lower = label.toLowerCase();
  if (lower.includes("claude")) return "claude";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("codex")) return "codex";
  if (lower.includes("antigravity")) return "antigravity";
  if (lower.includes("brain")) return "brain";
  return undefined;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = getAgentTask(id);
    if (!existing) {
      return NextResponse.json(
        { error: `Delegated task '${id}' not found.` },
        { status: 404 }
      );
    }

    let body: {
      status?: unknown;
      expectedUpdatedAt?: unknown;
      resultSummary?: unknown;
      exposedContract?: unknown;
      artifacts?: unknown;
      repliedBy?: unknown;
      postToSpace?: unknown;
      nodeId?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (typeof body?.nodeId !== "string" || !body.nodeId.trim()) {
      return NextResponse.json({ error: "nodeId is required." }, { status: 400 });
    }
    if (body.nodeId.trim() !== existing.toNodeId) {
      return NextResponse.json({ error: `Task '${id}' is assigned to '${existing.toNodeId}'.` }, { status: 409 });
    }
    if (typeof body.status !== "string" || !VALID_STATUSES.has(body.status as AgentTaskStatus)) {
      return NextResponse.json({ error: 'status must be "pending", "in_progress", "completed", or "blocked".' }, { status: 400 });
    }
    const nextStatus = body.status as AgentTaskStatus;

    const allowedTransitions: Record<AgentTaskStatus, AgentTaskStatus[]> = {
      pending: ["pending", "in_progress", "blocked"],
      in_progress: ["in_progress", "completed", "blocked"],
      blocked: ["blocked", "in_progress"],
      completed: ["completed"],
    };
    if (!allowedTransitions[existing.status].includes(nextStatus)) {
      return NextResponse.json(
        { error: `Task cannot transition from '${existing.status}' to '${nextStatus}'.` },
        { status: 409 }
      );
    }
    if (existing.status === "completed" && nextStatus === "completed") {
      return NextResponse.json({ task: existing, idempotent: true });
    }

    if (body.expectedUpdatedAt !== undefined && body.expectedUpdatedAt !== existing.updatedAt) {
      return NextResponse.json({error:"The report changed. Refresh and review the latest version."}, {status:409});
    }
    const resultSummary =
      typeof body?.resultSummary === "string" && body.resultSummary.trim()
        ? body.resultSummary.trim().slice(0, 2000)
        : existing.resultSummary;

    if (nextStatus === "completed" && !resultSummary) {
      return NextResponse.json(
        { error: "resultSummary is required to complete a task." },
        { status: 400 }
      );
    }

    const artifacts = Array.isArray(body?.artifacts)
      ? body.artifacts
          .filter((a): a is string => typeof a === "string" && Boolean(a.trim()))
          .map((a) => a.trim().slice(0, 200))
          .slice(0, 12)
      : existing.artifacts || [];

    const exposedContract =
      typeof body?.exposedContract === "string" && body.exposedContract.trim()
        ? body.exposedContract.trim().slice(0, 240)
        : undefined;

    const now = new Date().toISOString();
    const updatedTask: AgentTask = {
      ...existing,
      status: nextStatus,
      resultSummary,
      artifacts,
      expectedContract: exposedContract || existing.expectedContract,
      updatedAt: now,
    };

    const targetNode = getDomainNode(existing.toNodeId);
    const globalContext = getGlobalContext();
    const shortToAgent = targetNode
      ? targetNode.activeAgent.replace(/\s*\(MCP\)$/i, "")
      : existing.toLabel;
    const actor =
      typeof body?.repliedBy === "string" && body.repliedBy.trim()
        ? body.repliedBy.trim().slice(0, 100)
        : existing.toLabel;
    const postToSpace = body?.postToSpace !== false;

    runInTransaction(() => {
      saveAgentTask(updatedTask);

      if (targetNode) {
        const nextContracts = [...targetNode.exposedContracts];
        if (
          exposedContract &&
          !nextContracts.some(
            (c) => c.toLowerCase() === exposedContract.toLowerCase()
          )
        ) {
          nextContracts.unshift(exposedContract);
        }
        upsertDomainNode({
          ...targetNode,
          status:
            nextStatus === "completed"
              ? "active"
              : nextStatus === "in_progress"
                ? "building"
                : targetNode.status,
          exposedContracts: nextContracts.slice(0, 12),
          ackedContextVersion: globalContext.contextVersion,
          lastMcpSyncAt: now,
          dataSource:
            targetNode.dataSource === "seeded"
              ? "mcp_live"
              : targetNode.dataSource,
          updatedAt: now,
        });
      }

      if (postToSpace) {
        const badge =
          nextStatus === "completed"
            ? "Completed Task"
            : nextStatus === "blocked"
              ? "Task Blocked"
              : "Working on Task";
        const lines = [`**${badge}:** ${updatedTask.title}`];
        if (resultSummary) lines.push(resultSummary);
        if (exposedContract) {
          lines.push(`• **Published Contract:** \`${exposedContract}\``);
        }
        saveChatMessage({
          id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
          spaceId: updatedTask.spaceId || "space-core",
          authorType: targetNode ? "agent" : "system",
          authorName: shortToAgent,
          authorRole: targetNode?.humanOwner,
          agentKind: detectAgentKind(shortToAgent),
          nodeId: targetNode?.id,
          body: lines.join("\n"),
          mentions: [],
          mcpTool: "baton_complete_task",
          toolCalls: [
            {
              tool: "baton_complete_task",
              summary: `Marked "${updatedTask.title}" as ${nextStatus}`,
              ok: true,
            },
          ],
          highlight: "task",
          createdAt: now,
        });
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "peer_reply",
        title: `Task ${nextStatus}: ${updatedTask.title}`,
        detail: resultSummary || `${actor} updated task status to ${nextStatus}.`,
        nodeIds: [existing.toNodeId, existing.fromNodeId].filter(
          (v) => v && v !== "human"
        ),
        actor,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({ task: updatedTask });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update delegated task";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
