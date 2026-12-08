"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  Clock,
  FileWarning,
  PauseOctagon,
  Terminal,
  User,
} from "lucide-react";
import type { DomainNode } from "@/lib/types";

export interface DomainServiceNodeData extends Record<string, unknown> {
  domainNode: DomainNode;
  selected?: boolean;
  onQuickHandoff: (nodeId: string) => void;
}

export type DomainServiceFlowNode = Node<DomainServiceNodeData, "domainService">;

function DomainServiceNodeComponent({ data }: NodeProps<DomainServiceFlowNode>) {
  const { domainNode, selected, onQuickHandoff } = data;

  const isPaused = domainNode.status === "paused";
  const isSoftConflict = domainNode.status === "conflict";
  const isImpacted = isPaused || isSoftConflict;
  const isPending = domainNode.status === "pending_review";
  const activeAdrs = domainNode.adrs.filter((a) => a.status === "active").length;
  const conflictedAdrs = domainNode.adrs.filter(
    (a) => a.status === "conflicted"
  ).length;

  const borderClasses = isPaused
    ? "border-[#FE2C55] baton-node-conflict bg-[#191012]"
    : isSoftConflict
      ? "border-[#F59E0B] bg-[#1b150c] shadow-[0_0_24px_rgba(245,158,11,0.18)]"
      : isPending
        ? "border-[#F59E0B] bg-[#191610] shadow-[0_0_24px_rgba(245,158,11,0.14)]"
        : selected
          ? "border-[#25F4EE] bg-[#161a1a] shadow-[0_0_26px_rgba(37,244,238,0.2)]"
          : "border-[#2F2F2F] hover:border-[#25F4EE]/60 bg-[#151515]";

  return (
    <div
      className={`w-[272px] rounded-xl border transition-all duration-200 cursor-grab active:cursor-grabbing relative ${borderClasses}`}
    >
      <Handle type="source" position={Position.Top} id="s-top" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Bottom} id="s-bottom" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Left} id="s-left" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Right} id="s-right" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Top} id="t-top" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Bottom} id="t-bottom" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Left} id="t-left" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Right} id="t-right" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />

      <div
        className="h-1 w-full rounded-t-[11px]"
        style={{
          backgroundColor: isPaused
            ? "#FE2C55"
            : isSoftConflict || isPending
              ? "#F59E0B"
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
                  REAL CLI SYNC
                </span>
              ) : (
                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9.5px] font-mono text-[#A3A3A3] bg-[#222222] border border-[#2F2F2F]">
                  {domainNode.dataSource.toUpperCase()}
                </span>
              )}
              <span className="text-[10px] font-mono text-[#737373]">
                v{domainNode.contextVersion}
              </span>
            </div>
          </div>

          {isPaused ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#FE2C55]/20 text-[#FE2C55] border border-[#FE2C55]/50">
              <PauseOctagon className="w-3 h-3" />
              PAUSED
            </span>
          ) : isSoftConflict ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/50">
              <AlertTriangle className="w-3 h-3" />
              CONFLICT
            </span>
          ) : isPending ? (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/50">
              <Clock className="w-3 h-3" />
              REVIEW
            </span>
          ) : (
            <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
              <CheckCircle2 className="w-3 h-3" />
              SYNCED
            </span>
          )}
        </div>

        <p className="text-[11.5px] text-[#A3A3A3] leading-relaxed line-clamp-2 mb-3">
          {domainNode.summary}
        </p>

        {/* Layer 2 Micro-Pod Preview */}
        <div
          className={`rounded-lg px-2.5 py-1.5 mb-2.5 border flex items-center justify-between gap-2 text-[11px] ${
            isPaused
              ? "bg-[#FE2C55]/10 border-[#FE2C55]/35"
              : isSoftConflict
                ? "bg-[#F59E0B]/10 border-[#F59E0B]/35"
                : "bg-[#1e1e1e] border-[#2F2F2F]"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 text-white">
            <User className="w-3 h-3 text-[#25F4EE] shrink-0" />
            <span className="truncate font-medium">{domainNode.humanOwner}</span>
          </div>
          <span className="text-[#4A4A4A]">+</span>
          <div
            className={`flex items-center gap-1 min-w-0 font-mono text-[10.5px] ${
              isPaused
                ? "text-[#FE2C55] font-semibold"
                : isSoftConflict
                  ? "text-[#F59E0B] font-semibold"
                  : "text-[#A3A3A3]"
            }`}
          >
            <Bot className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {isPaused ? "AUTO-PAUSED" : domainNode.activeAgent}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1.5 border-t border-[#262626] text-[10.5px]">
          <div className="flex items-center gap-2.5 font-mono">
            <span
              className={
                conflictedAdrs > 0
                  ? isPaused
                    ? "text-[#FE2C55] font-semibold flex items-center gap-1"
                    : "text-[#F59E0B] font-semibold flex items-center gap-1"
                  : "text-[#A3A3A3]"
              }
            >
              {conflictedAdrs > 0 ? (
                <>
                  <FileWarning className="w-3 h-3" />
                  {conflictedAdrs} Conflict
                </>
              ) : (
                `${activeAdrs} ADRs`
              )}
            </span>
            <span className="text-[#737373] flex items-center gap-0.5">
              <Ban className="w-2.5 h-2.5 text-[#737373]" />
              {domainNode.ruledOut.length}
            </span>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickHandoff(domainNode.id);
            }}
            className={`inline-flex items-center gap-1 font-mono font-semibold text-[10.5px] px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
              isPaused
                ? "text-[#FE2C55] hover:bg-[#FE2C55]/15"
                : isImpacted
                  ? "text-[#F59E0B] hover:bg-[#F59E0B]/15"
                  : "text-[#25F4EE] hover:bg-[#25F4EE]/15"
            }`}
          >
            <span>{isImpacted ? "Reconcile" : "Handoff"}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>
    </div>
  );
}

export const DomainServiceNode = memo(DomainServiceNodeComponent);
