/**
 * ============================================================================
 * FILE: src/app/api/admin/rules/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   PM / Admin Global Rules mutation and broadcast endpoint in the Baton
 *   Orchestrator Brain. Supports adding, updating, or deleting global
 *   constraints as well as updating the workspace `globalGoal`. Every mutation
 *   monotonically increments `GlobalContext.contextVersion`, transitions all
 *   connected pods to `status: "rule_update"`, posts a `rule_broadcast` peer
 *   message, mirrors the announcement into both `#space-core` and
 *   `#space-brain`, and logs a `rule_updated` activity event in one atomic
 *   SQLite transaction.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `POST /api/admin/rules`:
 *     - Request JSON:
 *       `{ action?: "add" | "update" | "delete" | "update_goal", ruleId?: string,
 *          rule?: string, severity?: "hard" | "soft", adminName?: string,
 *          globalGoal?: string }` (unrecognized/omitted `action` defaults to `"add"`).
 *     - Response `200`: `{ globalContext, nodes, broadcastMessage }`.
 *     - Response `400`: invalid JSON or missing required fields for the action.
 *     - Response `404`: `ruleId` not found during `"update"` or `"delete"`.
 *     - Response `500`: unexpected DB failure.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding new PM/Admin governance actions (e.g., rule reordering, bulk rule
 *     imports) or changing broadcast targets/copy when rules change.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Pod-side automatic rule acknowledgement (`ackedContextVersion`) — that
 *     happens in `POST /api/mcp/sync` (`src/app/api/mcp/sync/route.ts`) and
 *     `POST /api/spaces/agent-respond`.
 *   - Critical invariants: EVERY rule/goal change MUST increment
 *     `contextVersion` and mark all pods `status: "rule_update"` inside the
 *     same SQLite transaction, because downstream handoff caching and MCP
 *     auto-ACK detection rely on `node.ackedContextVersion < contextVersion`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/BatonApp.tsx` (PM Rules Manager modal) and
 *     `tests/baton.test.mjs`.
 *   - Depends on `src/lib/db.ts` (`getGlobalContext`, `listDomainNodes`,
 *     `runInTransaction`, `saveGlobalContext`, `upsertDomainNode`,
 *     `savePeerMessage`, `saveChatMessage`, `addActivityEvent`).
 * ============================================================================
 */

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

// Rule updates must always execute dynamically against live SQLite state.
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
    // 1. Parse JSON request payload.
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

    // 2. Normalize action discriminator (defaults to `"add"`) and admin attribution label.
    if (!body || (body.action !== undefined && !["add","update","delete","update_goal"].includes(String(body.action)))) {
      return NextResponse.json({error:"Unknown rule action."}, {status:400});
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
        : "Anson Ng (PM / Admin)";

    const currentCtx = getGlobalContext();
    const now = new Date().toISOString();
    let nextConstraints: GlobalConstraint[] = [...currentCtx.constraints];
    let nextGoal = currentCtx.globalGoal;
    let summaryHeadline = "";
    let summaryDetail = "";

    // 3. Validate action-specific parameters and compute the next constraints / goal state.
    if (action === "add") {
      if (typeof body.rule !== "string" || !body.rule.trim()) {
        return NextResponse.json(
          { error: "rule (non-empty string) is required to add a PM rule." },
          { status: 400 }
        );
      }
      const ruleText = body.rule.trim().slice(0, 500);
      // Default newly added PM rules to `"hard"` unless explicitly marked `"soft"`.
      const severity: "hard" | "soft" =
        body.severity === "soft" ? "soft" : "hard";
      const created: GlobalConstraint = {
        id: `c-${crypto.randomBytes(4).toString("hex")}`,
        rule: ruleText,
        severity,
        updatedBy: adminName,
        createdAt: now,
      };
      // Prepend newest rule so it surfaces immediately at the top of rule lists and prompts.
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
      // Preserve prior severity when the update payload omits `severity`.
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

    // 4. Bump monotonic `contextVersion` so every pod's `ackedContextVersion` becomes stale
    //    and cached handoffs automatically invalidate.
    const nextVersion = currentCtx.contextVersion + 1;
    const updatedCtx: GlobalContext = {
      ...currentCtx,
      globalGoal: nextGoal,
      contextVersion: nextVersion,
      constraints: nextConstraints,
      updatedAt: now,
    };

    // Flag every connected pod with `rule_update` (visual amber alert in UI + outward pulse edges).
    const existingNodes = listDomainNodes();
    const updatedNodes: DomainNode[] = existingNodes.map((node) => ({
      ...node,
      status: "rule_update",
      updatedAt: now,
    }));

    // Compose the broadcast PeerMessage surfaced by `baton_sync_context` and the Agent Relay.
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

    // 5. Atomically persist context, flip all pod statuses, record peer broadcast,
    //    mirror highlighted rule notices into both `#space-core` and `#space-brain`,
    //    and log the `rule_updated` activity event.
    runInTransaction(() => {
      saveGlobalContext(updatedCtx);
      for (const node of updatedNodes) {
        upsertDomainNode(node);
      }
      savePeerMessage(broadcastMessage);
      saveChatMessage({
        id: `cmsg-${crypto.randomBytes(4).toString("hex")}`,
        spaceId: "space-core",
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
