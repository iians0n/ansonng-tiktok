import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  addActivityEvent,
  getGlobalContext,
  listDomainNodes,
  runInTransaction,
  saveChatMessage,
  saveGlobalContext,
  savePeerMessage,
  upsertDomainNode,
} from "@/lib/db";
import type {
  DomainNode,
  GlobalConstraint,
  GlobalContext,
  PeerMessage,
} from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/rules
 * Explicit PM / Admin Global Rule management in the Orchestrator Brain.
 * Adding, updating, or removing a rule bumps `contextVersion`, marks all connected
 * agent pods as `rule_update` (until they auto-ACK on next MCP sync), and broadcasts
 * a `rule_broadcast` notice to the Agent Relay.
 */
export async function POST(req: NextRequest) {
  try {
    let body: {
      action?: unknown;
      ruleId?: unknown;
      rule?: unknown;
      severity?: unknown;
      adminName?: unknown;
      globalGoal?: unknown;
    };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const action =
      body?.action === "update" ||
      body?.action === "delete" ||
      body?.action === "update_goal"
        ? body.action
        : "add";

    const adminName =
      typeof body?.adminName === "string" && body.adminName.trim()
        ? body.adminName.trim().slice(0, 80)
        : "Alex (PM / Admin)";

    const currentCtx = getGlobalContext();
    const now = new Date().toISOString();
    let nextConstraints: GlobalConstraint[] = [...currentCtx.constraints];
    let nextGoal = currentCtx.globalGoal;
    let summaryHeadline = "";
    let summaryDetail = "";

    if (action === "add") {
      if (typeof body.rule !== "string" || !body.rule.trim()) {
        return NextResponse.json(
          { error: "rule (non-empty string) is required to add a PM rule." },
          { status: 400 }
        );
      }
      const ruleText = body.rule.trim().slice(0, 500);
      const severity: "hard" | "soft" =
        body.severity === "soft" ? "soft" : "hard";
      const created: GlobalConstraint = {
        id: `c-${crypto.randomBytes(4).toString("hex")}`,
        rule: ruleText,
        severity,
        updatedBy: adminName,
        createdAt: now,
      };
      nextConstraints = [created, ...nextConstraints];
      summaryHeadline = `PM Rule Added (${severity.toUpperCase()})`;
      summaryDetail = ruleText;
    } else if (action === "update") {
      if (
        typeof body.ruleId !== "string" ||
        !body.ruleId.trim() ||
        typeof body.rule !== "string" ||
        !body.rule.trim()
      ) {
        return NextResponse.json(
          { error: "ruleId and rule (non-empty strings) are required for update." },
          { status: 400 }
        );
      }
      const idx = nextConstraints.findIndex((c) => c.id === body.ruleId);
      if (idx === -1) {
        return NextResponse.json(
          { error: `Rule '${body.ruleId}' not found.` },
          { status: 404 }
        );
      }
      const ruleText = body.rule.trim().slice(0, 500);
      const severity: "hard" | "soft" =
        body.severity === "soft"
          ? "soft"
          : body.severity === "hard"
            ? "hard"
            : nextConstraints[idx].severity;
      nextConstraints[idx] = {
        ...nextConstraints[idx],
        rule: ruleText,
        severity,
        updatedBy: adminName,
      };
      summaryHeadline = `PM Rule Updated (${severity.toUpperCase()})`;
      summaryDetail = ruleText;
    } else if (action === "delete") {
      if (typeof body.ruleId !== "string" || !body.ruleId.trim()) {
        return NextResponse.json(
          { error: "ruleId (non-empty string) is required for delete." },
          { status: 400 }
        );
      }
      const existingRule = nextConstraints.find((c) => c.id === body.ruleId);
      if (!existingRule) {
        return NextResponse.json(
          { error: `Rule '${body.ruleId}' not found.` },
          { status: 404 }
        );
      }
      nextConstraints = nextConstraints.filter((c) => c.id !== body.ruleId);
      summaryHeadline = "PM Rule Retired";
      summaryDetail = `Retired rule: "${existingRule.rule}"`;
    } else if (action === "update_goal") {
      if (typeof body.globalGoal !== "string" || !body.globalGoal.trim()) {
        return NextResponse.json(
          { error: "globalGoal (non-empty string) is required." },
          { status: 400 }
        );
      }
      nextGoal = body.globalGoal.trim().slice(0, 400);
      summaryHeadline = "Global Mission Updated";
      summaryDetail = nextGoal;
    }

    const nextVersion = currentCtx.contextVersion + 1;
    const updatedCtx: GlobalContext = {
      ...currentCtx,
      globalGoal: nextGoal,
      contextVersion: nextVersion,
      constraints: nextConstraints,
      updatedAt: now,
    };

    const existingNodes = listDomainNodes();
    const updatedNodes: DomainNode[] = existingNodes.map((node) => ({
      ...node,
      status: "rule_update",
      updatedAt: now,
    }));

    const broadcastMessage: PeerMessage = {
      id: `msg-${crypto.randomBytes(4).toString("hex")}`,
      fromNodeId: "orchestrator-brain",
      fromPodLabel: `${adminName} • Orchestrator Brain`,
      toNodeId: "all",
      toPodLabel: `All ${updatedNodes.length} Active Agent Pods`,
      kind: "rule_broadcast",
      subject: `PM Rules v${nextVersion}: ${summaryHeadline}`,
      body: `${summaryDetail} — Every connected coding agent will automatically pull & ACK Rules v${nextVersion} on its next MCP sync.`,
      status: "broadcast",
      createdAt: now,
    };

    runInTransaction(() => {
      saveGlobalContext(updatedCtx);
      for (const node of updatedNodes) {
        upsertDomainNode(node);
      }
      savePeerMessage(broadcastMessage);
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-checkout",
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: `**PM Rules v${nextVersion} Broadcast (${adminName}):** ${summaryDetail} — Every connected agent pod will auto-ACK v${nextVersion} on its next MCP sync.`,
        mentions: [],
        mcpTool: "pm_rule_broadcast",
        highlight: "rule",
        createdAt: now,
      });
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-brain",
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: `**PM Rules v${nextVersion} Broadcast (${adminName}):** ${summaryDetail}`,
        mentions: [],
        mcpTool: "pm_rule_broadcast",
        highlight: "rule",
        createdAt: now,
      });
      addActivityEvent({
        id: `evt-${crypto.randomBytes(4).toString("hex")}`,
        type: "rule_updated",
        title: `${summaryHeadline} → Broadcast v${nextVersion} to ${updatedNodes.length} pod(s)`,
        detail: `${adminName}: "${summaryDetail}" — All connected agent pods queued for automatic MCP sync.`,
        nodeIds: updatedNodes.map((n) => n.id),
        actor: adminName,
        executionMode: "live",
        replayed: false,
        createdAt: now,
      });
    });

    return NextResponse.json({
      globalContext: updatedCtx,
      nodes: updatedNodes,
      broadcastMessage,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to update PM rules";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
