"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  Cpu,
  MessageSquare,
  Radio,
  Terminal,
  User,
} from "lucide-react";
import type { DomainNode } from "@/lib/types";

export interface DomainServiceNodeData extends Record<string, unknown> {
  domainNode: DomainNode;
  latestRuleVersion: number;
  openPeerCount: number;
  selected?: boolean;
  onQuickAction: (nodeId: string, tab: "overview" | "comms" | "handoff") => void;
}

export type DomainServiceFlowNode = Node<DomainServiceNodeData, "domainService">;

function DomainServiceNodeComponent({ data }: NodeProps<DomainServiceFlowNode>) {
  const {
    domainNode,
    latestRuleVersion,
    openPeerCount,
    selected,
    onQuickAction,
  } = data;

  const needsRuleSync =
    domainNode.status === "rule_update" ||
    domainNode.ackedContextVersion < latestRuleVersion;
  const isNeedsInput = !needsRuleSync && (domainNode.status === "needs_input" || openPeerCount > 0);
  const isBuilding = !needsRuleSync && !isNeedsInput && domainNode.status === "building";
  const activeAdrs = domainNode.adrs.filter((a) => a.status === "active").length;

  const borderClasses = needsRuleSync
    ? "border-[#F59E0B] bg-[#1a150b] shadow-[0_0_24px_rgba(245,158,11,0.18)]"
    : isNeedsInput
      ? "border-[#A855F7] bg-[#160f1f] shadow-[0_0_24px_rgba(168,85,247,0.2)]"
      : selected
        ? "border-[#25F4EE] bg-[#131a1a] shadow-[0_0_26px_rgba(37,244,238,0.22)]"
        : "border-[#2F2F2F] hover:border-[#25F4EE]/60 bg-[#141414]";

  return (
    <div
      className={`w-[282px] rounded-xl border transition-all duration-200 cursor-grab active:cursor-grabbing relative ${borderClasses}`}
    >
      <Handle type="source" position={Position.Top} id="s-top" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Bottom} id="s-bottom" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Left} id="s-left" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Right} id="s-right" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Top} id="t-top" className="!w-2 !h-2 !bg-[#A855F7] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Bottom} id="t-bottom" className="!w-2 !h-2 !bg-[#A855F7] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Left} id="t-left" className="!w-2 !h-2 !bg-[#A855F7] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Right} id="t-right" className="!w-2 !h-2 !bg-[#A855F7] !border-[#010101] !opacity-0" />

      <div
        className="h-1 w-full rounded-t-[11px]"
        style={{
          backgroundColor: needsRuleSync
            ? "#F59E0B"
            : isNeedsInput
              ? "#A855F7"
              : "#25F4EE",
        }}
      />

      <div className="p-3.5">
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="min-w-0">
            <h3 className="text-[13.5px] font-semibold text-white truncate leading-snug">
              {domainNode.name}
            </h3>
            <div className="flex items-center gap-1.5 mt-0.5">
              {domainNode.dataSource === "real_cli" ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9.5px] font-mono font-semibold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35">
                  <Terminal className="w-2.5 h-2.5" />
                  BATON INIT
                </span>
              ) : domainNode.dataSource === "mcp_live" ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9.5px] font-mono font-semibold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35">
                  <Cpu className="w-2.5 h-2.5" />
                  MCP LIVE
                </span>
              ) : (
                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9.5px] font-mono text-[#A3A3A3] bg-[#222222] border border-[#2F2F2F]">
                  MCP POD
                </span>
              )}
              <span
                className={`text-[10px] font-mono ${
                  needsRuleSync ? "text-[#F59E0B] font-semibold" : "text-[#737373]"
                }`}
              >
                ACK v{domainNode.ackedContextVersion}
              </span>
            </div>
          </div>

          {needsRuleSync ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/50">
              <Radio className="w-3 h-3" />
              RULE v{latestRuleVersion}
            </span>
          ) : isNeedsInput ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-[#A855F7]/20 text-[#D8B4FE] border border-[#A855F7]/50">
              <MessageSquare className="w-3 h-3" />
              PEER Q&A
            </span>
          ) : isBuilding ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/45">
              <span className="w-1.5 h-1.5 rounded-full bg-[#25F4EE] animate-pulse" />
              BUILDING
            </span>
          ) : (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
              <CheckCircle2 className="w-3 h-3" />
              SYNCED
            </span>
          )}
        </div>

        {/* Live Current Task */}
        <p className="text-[11px] text-[#D4D4D4] leading-snug line-clamp-2 mb-2.5 min-h-[28px]">
          <span className="text-[#737373] font-mono text-[10px]">NOW: </span>
          {domainNode.currentTask || domainNode.summary}
        </p>

        {/* Human + Agent Parallel Pod Pill */}
        <div
          className={`rounded-lg px-2.5 py-1.5 mb-2.5 border flex items-center justify-between gap-2 text-[11px] ${
            needsRuleSync
              ? "bg-[#F59E0B]/10 border-[#F59E0B]/35"
              : isNeedsInput
                ? "bg-[#A855F7]/10 border-[#A855F7]/35"
                : "bg-[#1d1d1d] border-[#2F2F2F]"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 text-white">
            <User className="w-3 h-3 text-[#25F4EE] shrink-0" />
            <span className="truncate font-medium">{domainNode.humanOwner}</span>
          </div>
          <span className="text-[#4A4A4A]">+</span>
          <div className="flex items-center gap-1 min-w-0 font-mono text-[10.5px] text-[#A3A3A3]">
            <Bot className="w-3 h-3 shrink-0 text-[#25F4EE]" />
            <span className="truncate">{domainNode.activeAgent}</span>
          </div>
        </div>

        {/* Footer Telemetry + Quick Action */}
        <div className="flex items-center justify-between pt-1.5 border-t border-[#262626] text-[10.5px]">
          <div className="flex items-center gap-2 font-mono text-[#A3A3A3]">
            <span>{domainNode.exposedContracts.length} Contracts</span>
            <span className="text-[#404040]">·</span>
            <span>{activeAdrs} ADRs</span>
            <span className="text-[#737373] flex items-center gap-0.5">
              <Ban className="w-2.5 h-2.5" />
              {domainNode.ruledOut.length}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickAction(
                domainNode.id,
                isNeedsInput ? "comms" : needsRuleSync ? "overview" : "handoff"
              );
            }}
            className={`inline-flex items-center gap-1 font-mono font-semibold text-[10.5px] px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
              needsRuleSync
                ? "text-[#F59E0B] hover:bg-[#F59E0B]/15"
                : isNeedsInput
                  ? "text-[#D8B4FE] hover:bg-[#A855F7]/15"
                  : "text-[#25F4EE] hover:bg-[#25F4EE]/15"
            }`}
          >
            <span>
              {needsRuleSync
                ? "Sync v" + latestRuleVersion
                : isNeedsInput
                  ? "Peer Q&A"
                  : "Handoff"}
            </span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

export const DomainServiceNode = memo(DomainServiceNodeComponent);
