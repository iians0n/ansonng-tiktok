"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { MessageSquare, Radio, Shield, ShieldCheck } from "lucide-react";
import type { GlobalContext } from "@/lib/types";
import { AgentAvatar } from "../chat/AgentAvatar";

export interface OrchestratorBrainData extends Record<string, unknown> {
  globalContext: GlobalContext;
  totalNodes: number;
  syncedCount: number;
  pendingRuleCount: number;
  openQuestionsCount: number;
  selected?: boolean;
}

export type OrchestratorBrainFlowNode = Node<
  OrchestratorBrainData,
  "orchestratorBrain"
>;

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
    <div
      className={`relative w-[304px] rounded-2xl border bg-white p-4 transition-all duration-200 cursor-grab active:cursor-grabbing ${
        hasPendingRules
          ? "border-[#F59E0B] shadow-[0_8px_28px_rgba(217,119,6,0.12)]"
          : selected
            ? "border-[#2563EB] shadow-[0_8px_28px_rgba(37,99,235,0.14)]"
            : "border-black/[0.12] shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
      }`}
    >
      <Handle type="target" position={Position.Top} id="t-top" className="!opacity-0" />
      <Handle type="target" position={Position.Bottom} id="t-bottom" className="!opacity-0" />
      <Handle type="target" position={Position.Left} id="t-left" className="!opacity-0" />
      <Handle type="target" position={Position.Right} id="t-right" className="!opacity-0" />
      <Handle type="source" position={Position.Top} id="s-top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="s-bottom" className="!opacity-0" />
      <Handle type="source" position={Position.Left} id="s-left" className="!opacity-0" />
      <Handle type="source" position={Position.Right} id="s-right" className="!opacity-0" />

      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <AgentAvatar name="Baton Brain" type="brain" size="sm" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E77]">
            Baton Brain
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono font-semibold bg-[#EFF6FF] text-[#1D4ED8] border border-[#DBEAFE]">
          Rules v{globalContext.contextVersion}
        </span>
      </div>

      <div className="text-[15px] font-semibold text-[#111114] leading-tight mb-1">
        {globalContext.projectName}
      </div>
      <p className="text-[11.5px] text-[#6E6E77] leading-relaxed line-clamp-2 mb-3">
        {globalContext.globalGoal}
      </p>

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

export const OrchestratorBrainNode = memo(OrchestratorBrainNodeComponent);
