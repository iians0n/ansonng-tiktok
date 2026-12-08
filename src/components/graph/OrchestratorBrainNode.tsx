"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  AlertTriangle,
  Brain,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { GlobalContext } from "@/lib/types";

export interface OrchestratorBrainData extends Record<string, unknown> {
  globalContext: GlobalContext;
  totalNodes: number;
  syncedCount: number;
  pausedCount: number;
  softConflictCount: number;
  pendingCount: number;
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
    pausedCount,
    softConflictCount,
    pendingCount,
    selected,
  } = data;

  const hasPaused = pausedCount > 0;
  const hasSoftConflict = softConflictCount > 0;
  const hardConstraints = globalContext.constraints.filter(
    (c) => c.severity === "hard"
  ).length;

  return (
    <div
      className={`relative w-[300px] rounded-2xl p-[1.5px] transition-all duration-300 cursor-grab active:cursor-grabbing ${
        hasPaused ? "baton-node-conflict" : "baton-brain-healthy"
      }`}
      style={{
        background: hasPaused
          ? "linear-gradient(135deg, #FE2C55 0%, #8a152e 50%, #FE2C55 100%)"
          : hasSoftConflict
            ? "linear-gradient(135deg, #F59E0B 0%, #784805 50%, #F59E0B 100%)"
            : selected
              ? "linear-gradient(135deg, #25F4EE 0%, #FFFFFF 50%, #25F4EE 100%)"
              : "linear-gradient(135deg, #25F4EE 0%, #2F2F2F 55%, #FE2C55 100%)",
      }}
    >
      <Handle type="target" position={Position.Top} id="t-top" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Bottom} id="t-bottom" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Left} id="t-left" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="target" position={Position.Right} id="t-right" className="!w-2 !h-2 !bg-[#25F4EE] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Top} id="s-top" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Bottom} id="s-bottom" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Left} id="s-left" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />
      <Handle type="source" position={Position.Right} id="s-right" className="!w-2 !h-2 !bg-[#FE2C55] !border-[#010101] !opacity-0" />

      <div className="rounded-[14.5px] bg-[#101010] px-4 py-3.5 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage: "radial-gradient(#25F4EE 0.8px, transparent 0.8px)",
            backgroundSize: "14px 14px",
          }}
        />

        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-6 h-6 rounded-lg flex items-center justify-center border ${
                  hasPaused
                    ? "bg-[#FE2C55]/15 border-[#FE2C55]/45 text-[#FE2C55]"
                    : hasSoftConflict
                      ? "bg-[#F59E0B]/15 border-[#F59E0B]/45 text-[#F59E0B]"
                      : "bg-[#25F4EE]/15 border-[#25F4EE]/45 text-[#25F4EE]"
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
              </span>
              <span className="text-[10px] font-mono font-bold uppercase tracking-[0.14em] text-[#A3A3A3]">
                Orchestrator Brain
              </span>
            </div>

            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#222222] text-[#25F4EE] border border-[#2F2F2F]">
              CTX v{globalContext.contextVersion}
            </span>
          </div>

          <div className="text-[15px] font-bold text-white leading-tight mb-1">
            {globalContext.projectName}
          </div>
          <p className="text-[11px] text-[#A3A3A3] leading-relaxed line-clamp-2 mb-3">
            {globalContext.globalGoal}
          </p>

          <div className="grid grid-cols-2 gap-1.5 mb-2.5">
            <div className="rounded-lg bg-[#191919] border border-[#2F2F2F] px-2.5 py-1.5">
              <div className="text-[10px] font-mono text-[#A3A3A3]">
                CONSTRAINTS
              </div>
              <div className="text-xs font-semibold text-white flex items-center gap-1 mt-0.5">
                <Sparkles className="w-3 h-3 text-[#25F4EE]" />
                <span>{globalContext.constraints.length} Active</span>
                <span className="text-[10px] text-[#A3A3A3] font-normal">
                  ({hardConstraints} hard)
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-[#191919] border border-[#2F2F2F] px-2.5 py-1.5">
              <div className="text-[10px] font-mono text-[#A3A3A3]">
                GOVERNANCE
              </div>
              {hasPaused ? (
                <div className="text-xs font-semibold text-[#FE2C55] flex items-center gap-1 mt-0.5">
                  <ShieldAlert className="w-3 h-3" />
                  <span>{pausedCount} Paused</span>
                </div>
              ) : hasSoftConflict ? (
                <div className="text-xs font-semibold text-[#F59E0B] flex items-center gap-1 mt-0.5">
                  <AlertTriangle className="w-3 h-3" />
                  <span>{softConflictCount} Flagged</span>
                </div>
              ) : pendingCount > 0 ? (
                <div className="text-xs font-semibold text-[#F59E0B] flex items-center gap-1 mt-0.5">
                  <Clock className="w-3 h-3" />
                  <span>{pendingCount} Review</span>
                </div>
              ) : (
                <div className="text-xs font-semibold text-[#25F4EE] flex items-center gap-1 mt-0.5">
                  <ShieldCheck className="w-3 h-3" />
                  <span>
                    {syncedCount}/{totalNodes} Synced
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono text-[#A3A3A3] pt-1 border-t border-[#262626]">
            <span>
              {hasPaused
                ? "BLAST RADIUS ACTIVE"
                : hasSoftConflict
                  ? "ADVISORY CONFLICTS"
                  : "ALL CONTRACTS ALIGNED"}
            </span>
            <span className="text-[#25F4EE]">Inspect Brain →</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export const OrchestratorBrainNode = memo(OrchestratorBrainNodeComponent);
