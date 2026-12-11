"use client";

/**
 * ============================================================================
 * FILE: src/components/graph/OrchestratorBrainNode.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Memoized `@xyflow/react` custom hub node (`type: "orchestratorBrain"`)
 *   positioned at the center of the Parallel Pods Graph. Displays the Baton
 *   Brain avatar, current PM Rules version (`Rules vN`), project name & global
 *   goal summary, and a 2-column telemetry strip showing MCP pod sync progress
 *   and Peer Relay status (open peer Q&As or total PM Rules). Clicking this
 *   node in `DynamicGraphView` opens `PmAdminRulesModal` via `BatonApp`.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - OrchestratorBrainData / OrchestratorBrainFlowNode: Typed React Flow node
 *     payload assembled in `DynamicGraphView.buildNodes`.
 *   - 8 invisible `<Handle>` anchors (`t-top`/`t-bottom`/`t-left`/`t-right` and
 *     `s-top`/`s-bottom`/`s-left`/`s-right`): Allow edges to connect cleanly to
 *     any face of the Brain card as surrounding pods are dragged.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing the central Brain card's displayed metrics, alert border colors,
 *     or typography inside the React Flow graph canvas.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing card width (`w-[304px]`) without updating the center offset
 *     (`{ x: 152, y: 104 }`) in `DynamicGraphView.tsx` and `BatonEdge.tsx`!
 *   - Removing or renaming any of the 8 handle IDs (`s-*` / `t-*`), which are
 *     addressed dynamically by `DynamicGraphView.pickHandles`.
 *   - Keep wrapped in `React.memo` for smooth pan/drag performance.
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/graph/DynamicGraphView.tsx` (registered in
 *     `nodeTypes.orchestratorBrain`).
 *   - Calls: `AgentAvatar` from `../chat/AgentAvatar`; stateless with no API calls.
 * ============================================================================
 */

import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { MessageSquare, Radio, Shield, ShieldCheck } from "lucide-react";
import type { GlobalContext } from "@/lib/types";
import { AgentAvatar } from "../chat/AgentAvatar";

/** Custom `data` payload passed to the central `orchestratorBrain` React Flow node. */
export interface OrchestratorBrainData extends Record<string, unknown> {
  /** Org-wide project name, global goal, rule version, and constraints list. */
  globalContext: GlobalContext;
  /** Total number of connected domain pods orbiting the Brain. */
  totalNodes: number;
  /** Number of pods that have ACKed the latest `contextVersion`. */
  syncedCount: number;
  /** Number of pods behind `contextVersion` (triggers amber alert border). */
  pendingRuleCount: number;
  /** Number of currently open cross-pod peer Q&A threads. */
  openQuestionsCount: number;
  /** Applies blue focus border when selected. */
  selected?: boolean;
}

/** React Flow typed node alias for `OrchestratorBrainNode`. */
export type OrchestratorBrainFlowNode = Node<
  OrchestratorBrainData,
  "orchestratorBrain"
>;

/**
 * Central hub card representing the Baton Brain MCP orchestrator on the graph canvas.
 */
function OrchestratorBrainNodeComponent({
  data,
}: NodeProps<OrchestratorBrainFlowNode>) {
  const {
    globalContext,
    totalNodes,
    syncedCount,
    pendingRuleCount,
    openQuestionsCount,
    selected,
  } = data;

  const hasPendingRules = pendingRuleCount > 0;
  const hasOpenQuestions = openQuestionsCount > 0;

  return (
    /* Fixed 304px width matches center offset (152, 104) in DynamicGraphView.tsx & BatonEdge.tsx */
    <div
      className={`relative overflow-hidden w-[304px] rounded-2xl border bg-white p-4 pt-4.5 transition-all duration-200 cursor-grab active:cursor-grabbing ${
        hasPendingRules
          ? "border-[#F59E0B] shadow-[0_8px_28px_rgba(217,119,6,0.12)]"
          : selected
            ? "border-[#FE2C55] shadow-[0_8px_28px_rgba(254,44,85,0.16)]"
            : "border-black/[0.12] shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
      }`}
    >
      {/* Subtle chromatic brand accent bar at top of the central Brain hub card */}
      <div className="baton-chromatic-bar absolute inset-x-0 top-0" />
      {/* 8 Invisible Directional Handles (matched by ID in DynamicGraphView.pickHandles) */}
      <Handle type="target" position={Position.Top} id="t-top" className="!opacity-0" />
      <Handle type="target" position={Position.Bottom} id="t-bottom" className="!opacity-0" />
      <Handle type="target" position={Position.Left} id="t-left" className="!opacity-0" />
      <Handle type="target" position={Position.Right} id="t-right" className="!opacity-0" />
      <Handle type="source" position={Position.Top} id="s-top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="s-bottom" className="!opacity-0" />
      <Handle type="source" position={Position.Left} id="s-left" className="!opacity-0" />
      <Handle type="source" position={Position.Right} id="s-right" className="!opacity-0" />

      {/* Header Row: Brain Brand Badge + Active Rules Version Pill */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <AgentAvatar name="Baton Brain" type="brain" size="sm" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E77]">
            Baton Brain
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono font-semibold bg-[#FFF1F4] text-[#E11D48] border border-[#FECDD3]">
          Rules v{globalContext.contextVersion}
        </span>
      </div>

      {/* Project Title & 2-Line Global Goal Summary */}
      <div className="text-[15px] font-semibold text-[#111114] leading-tight mb-1">
        {globalContext.projectName}
      </div>
      <p className="text-[11.5px] text-[#6E6E77] leading-relaxed line-clamp-2 mb-3">
        {globalContext.globalGoal}
      </p>

      {/* Bottom 2-Column Telemetry Strip: MCP Pod Sync Count + Peer Relay / PM Rules Count */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] px-2.5 py-1.5">
          <div className="text-[10px] font-medium text-[#6E6E77]">MCP Sync</div>
          {hasPendingRules ? (
            <div className="text-xs font-semibold text-[#B45309] flex items-center gap-1 mt-0.5">
              <Radio className="w-3 h-3" />
              <span>
                {syncedCount}/{totalNodes} ACKed
              </span>
            </div>
          ) : (
            <div className="text-xs font-semibold text-[#047857] flex items-center gap-1 mt-0.5">
              <ShieldCheck className="w-3 h-3" />
              <span>
                {syncedCount}/{totalNodes} Synced
              </span>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] px-2.5 py-1.5">
          <div className="text-[10px] font-medium text-[#6E6E77]">
            Peer Relay
          </div>
          {hasOpenQuestions ? (
            <div className="text-xs font-semibold text-[#7C3AED] flex items-center gap-1 mt-0.5">
              <MessageSquare className="w-3 h-3" />
              <span>{openQuestionsCount} Open Q&amp;A</span>
            </div>
          ) : (
            <div className="text-xs font-semibold text-[#111114] flex items-center gap-1 mt-0.5">
              <Shield className="w-3 h-3 text-[#D97706]" />
              <span>{globalContext.constraints.length} PM Rules</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Memoized export preventing unnecessary re-renders during React Flow interactions. */
export const OrchestratorBrainNode = memo(OrchestratorBrainNodeComponent);
