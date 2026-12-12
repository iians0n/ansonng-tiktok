import { matchingPods } from "@/lib/pod-routing";
import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getDomainNode,
  listAgentTasks,
  listDomainNodes,
  runInTransaction,
  saveAgentTask,
  saveChatMessage,
  upsertDomainNode,
} from "@/lib/db";
import type { AgentTask, DomainNode } from "@/lib/types";

export const dynamic = "force-dynamic";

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

export async function GET(req: NextRequest) {
  const nodeId = req.nextUrl.searchParams.get("nodeId")?.trim();
  const status = req.nextUrl.searchParams.get("status")?.trim();
  return NextResponse.json({ tasks: listAgentTasks(100, {nodeId, status}) });
}

export async function POST(req: NextRequest) {
  try {
    let body: {
      fromNodeId?: unknown;
      fromLabel?: unknown;
      toNodeId?: unknown;
      title?: unknown;
      instructions?: unknown;
      expectedContract?: unknown;
      priority?: unknown;
      spaceId?: unknown;
      postToSpace?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const toQuery = typeof body?.toNodeId === "string" ? body.toNodeId.trim() : "";
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const instructions =
      typeof body?.instructions === "string" ? body.instructions.trim() : "";

    if (!toQuery || !title || !instructions) {
      return NextResponse.json(
        { error: "toNodeId, title, and instructions are required." },
        { status: 400 }
      );
    }

    const allNodes = listDomainNodes();
    const targets = matchingPods(toQuery, allNodes);
    if (targets.length > 1) return NextResponse.json({error: "Multiple assignees match. Use a pod ID."}, {status:409});
    const targetNode = targets[0];
    if (!targetNode) {
      return NextResponse.json(
        { error: `Target pod '${toQuery}' not found.` },
        { status: 404 }
      );
    }

    const fromNodeId =
      typeof body.fromNodeId === "string" && body.fromNodeId.trim()
        ? body.fromNodeId.trim()
        : "human";
    const fromNode = fromNodeId !== "human" ? getDomainNode(fromNodeId) : null;
    if (fromNodeId !== "human" && !fromNode) return NextResponse.json({error: "Unknown requesting pod."}, {status:404});
    const shortFromAgent = fromNode
      ? fromNode.activeAgent.replace(/\s*\(MCP\)$/i, "")
      : null;
    const fromLabel =
      typeof body.fromLabel === "string" && body.fromLabel.trim()
        ? body.fromLabel.trim().slice(0, 100)
        : fromNode
          ? `${shortFromAgent} • ${fromNode.name}`
          : "Anson Ng";

    const shortToAgent = targetNode.activeAgent.replace(/\s*\(MCP\)$/i, "");
    const toLabel = `${shortToAgent} • ${targetNode.name}`;
    const priority = body.priority === "high" ? "high" : "normal";
    const spaceId =
      typeof body.spaceId === "string" && body.spaceId.trim()
        ? body.spaceId.trim()
        : "space-core";
    const expectedContract =
      typeof body.expectedContract === "string" && body.expectedContract.trim()
        ? body.expectedContract.trim().slice(0, 240)
        : undefined;

    const now = new Date().toISOString();
    const task: AgentTask = {
      id: `task-${crypto.randomBytes(4).toString("hex")}`,
      fromNodeId: fromNode?.id || fromNodeId,
      fromLabel,
      toNodeId: targetNode.id,
      toLabel,
      title: title.slice(0, 160),
      instructions: instructions.slice(0, 2000),
      expectedContract,
      priority,
      status: "pending",
      artifacts: [],
      spaceId,
      createdAt: now,
      updatedAt: now,
    };

    const postToSpace = body.postToSpace !== false;

    runInTransaction(() => {
      saveAgentTask(task);
      upsertDomainNode({
        ...targetNode,
        status:
          targetNode.status === "rule_update" ? "rule_update" : "needs_input",
        updatedAt: now,
      });

      if (postToSpace) {
        const lines = [
          `**Delegated Task → @${shortToAgent} (\`${targetNode.name}\`):** ${task.title}`,
          task.instructions,
        ];
        if (task.expectedContract) {
          lines.push(`• **Expected Contract:** \`${task.expectedContract}\``);
        }
        saveChatMessage({
          id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
          spaceId,
          authorType: fromNode ? "agent" : "human",
          authorName: fromNode ? shortFromAgent! : fromLabel,
          authorRole: fromNode ? fromNode.humanOwner : "Delegation",
          agentKind: fromNode ? detectAgentKind(shortFromAgent!) : undefined,
          nodeId: fromNode?.id,
          body: lines.join("\n"),
          mentions: [shortToAgent, targetNode.name],
          mcpTool: "baton_delegate_task",
          toolCalls: [
            {
              tool: "baton_delegate_task",
              summary: `Assigned "${task.title}" → ${targetNode.name}`,
              ok: true,
            },
          ],
          highlight: "task",
          createdAt: now,
        });
      }

      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "peer_question",
        title: `Task delegated: ${task.title} → ${targetNode.name}`,
        detail: `${fromLabel} requested ${toLabel} via baton_delegate_task.`,
        nodeIds: fromNode ? [fromNode.id, targetNode.id] : [targetNode.id],
        actor: fromLabel,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({ task }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create delegated task";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
