"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { ArrowRight, Ban, CheckCircle2, MessageSquare, Radio } from "lucide-react";
import type { DomainNode } from "@/lib/types";
import { AgentAvatar, inferAgentKind } from "../chat/AgentAvatar";

export interface DomainServiceNodeData extends Record<string, unknown> {
  domainNode: DomainNode;
  latestRuleVersion: number;
  openPeerCount: number;
  selected?: boolean;
  onQuickAction: (nodeId: string, tab: "overview" | "comms" | "handoff") => void;
}

export type DomainServiceFlowNode = Node<DomainServiceNodeData, "domainService">;

function DomainServiceNodeComponent({ data }: NodeProps<DomainServiceFlowNode>) {
  const { domainNode, latestRuleVersion, openPeerCount, selected, onQuickAction } =
    data;

  const needsRuleSync =
    domainNode.status === "rule_update" ||
    domainNode.ackedContextVersion < latestRuleVersion;
  const isNeedsInput =
    !needsRuleSync && (domainNode.status === "needs_input" || openPeerCount > 0);
  const shortAgent = domainNode.activeAgent.replace(/\s*\(MCP\)$/i, "");
  const activeAdrs = domainNode.adrs.filter((a) => a.status === "active").length;

  return (
    <div
      className={`w-[278px] rounded-2xl border bg-white p-3.5 transition-all duration-200 cursor-grab active:cursor-grabbing ${
        needsRuleSync
          ? "border-[#F59E0B] shadow-[0_6px_22px_rgba(217,119,6,0.12)]"
          : isNeedsInput
            ? "border-[#7C3AED] shadow-[0_6px_22px_rgba(124,58,237,0.12)]"
            : selected
              ? "border-[#2563EB] shadow-[0_6px_22px_rgba(37,99,235,0.14)]"
              : "border-black/[0.1] hover:border-black/[0.2] shadow-[0_2px_12px_rgba(0,0,0,0.05)]"
      }`}
    >
      <Handle type="source" position={Position.Top} id="s-top" className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} id="s-bottom" className="!opacity-0" />
      <Handle type="source" position={Position.Left} id="s-left" className="!opacity-0" />
      <Handle type="source" position={Position.Right} id="s-right" className="!opacity-0" />
      <Handle type="target" position={Position.Top} id="t-top" className="!opacity-0" />
      <Handle type="target" position={Position.Bottom} id="t-bottom" className="!opacity-0" />
      <Handle type="target" position={Position.Left} id="t-left" className="!opacity-0" />
      <Handle type="target" position={Position.Right} id="t-right" className="!opacity-0" />

      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold text-[#111114] truncate">
            {domainNode.name}
          </h3>
          <span className="text-[10.5px] font-mono text-[#6E6E77]">
            ACK v{domainNode.ackedContextVersion}
          </span>
        </div>

        {needsRuleSync ? (
          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#FEF3C7] text-[#B45309]">
            <Radio className="w-3 h-3" />
            Rule v{latestRuleVersion}
          </span>
        ) : isNeedsInput ? (
          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#F3E8FF] text-[#7C3AED]">
            <MessageSquare className="w-3 h-3" />
            Peer Q&amp;A
          </span>
        ) : (
          <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#ECFDF5] text-[#047857]">
            <CheckCircle2 className="w-3 h-3" />
            Synced
          </span>
        )}
      </div>

      <p className="text-[11.5px] text-[#52525B] leading-snug line-clamp-2 mb-2.5 min-h-[30px]">
        {domainNode.currentTask || domainNode.summary}
      </p>

      <div className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] px-2.5 py-1.5 mb-2.5 flex items-center justify-between gap-2 text-[11.5px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <AgentAvatar name={domainNode.humanOwner} type="human" size="xs" />
          <span className="truncate font-medium text-[#111114]">
            {domainNode.humanOwner}
          </span>
        </div>
        <span className="text-[#A1A1AA]">+</span>
        <div className="flex items-center gap-1.5 min-w-0">
          <AgentAvatar
            name={shortAgent}
            type="agent"
            agentKind={inferAgentKind(shortAgent)}
            size="xs"
          />
          <span className="truncate text-[#52525B] font-medium">{shortAgent}</span>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1.5 border-t border-[#F0F0F3] text-[10.5px]">
        <div className="flex items-center gap-2 font-mono text-[#6E6E77]">
          <span>{domainNode.exposedContracts.length} Contracts</span>
          <span>·</span>
          <span>{activeAdrs} ADRs</span>
          <span className="inline-flex items-center gap-0.5">
            <Ban className="w-2.5 h-2.5" />
            {domainNode.ruledOut.length}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickAction(domainNode.id, "handoff");
          }}
          className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:underline cursor-pointer"
        >
          <span>Handoff</span>
          <ArrowRight className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}

export const DomainServiceNode = memo(DomainServiceNodeComponent);
