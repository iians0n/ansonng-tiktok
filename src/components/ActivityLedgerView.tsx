"use client";

import React, { useState } from "react";
import {
  Activity,
  Ban,
  CheckCircle2,
  PauseOctagon,
  RotateCcw,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import type { ActivityEvent, ActivityEventType, DomainNode } from "@/lib/types";

interface ActivityLedgerViewProps {
  events: ActivityEvent[];
  nodes: DomainNode[];
  onInspectNode: (nodeId: string) => void;
}

type FilterKey =
  | "all"
  | "onboard"
  | "conflicts"
  | "reconciled"
  | "handoff"
  | "dead_ends";

const EVENT_ICON: Record<ActivityEventType, React.ReactNode> = {
  onboard: <Terminal className="w-4 h-4 text-[#25F4EE]" />,
  conflict_injected: <Zap className="w-4 h-4 text-[#FE2C55]" />,
  agent_paused: <PauseOctagon className="w-4 h-4 text-[#FE2C55]" />,
  reconciled: <CheckCircle2 className="w-4 h-4 text-[#25F4EE]" />,
  handoff_compiled: <Sparkles className="w-4 h-4 text-[#25F4EE]" />,
  workspace_reset: <RotateCcw className="w-4 h-4 text-[#A3A3A3]" />,
  node_approved: <CheckCircle2 className="w-4 h-4 text-[#25F4EE]" />,
  ruled_out_added: <Ban className="w-4 h-4 text-[#F59E0B]" />,
};

export function ActivityLedgerView({
  events,
  nodes,
  onInspectNode,
}: ActivityLedgerViewProps) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const filteredEvents = events.filter((e) => {
    if (filter === "all") return true;
    if (filter === "onboard")
      return e.type === "onboard" || e.type === "node_approved";
    if (filter === "conflicts")
      return e.type === "conflict_injected" || e.type === "agent_paused";
    if (filter === "reconciled") return e.type === "reconciled";
    if (filter === "handoff") return e.type === "handoff_compiled";
    if (filter === "dead_ends") return e.type === "ruled_out_added";
    return true;
  });

  return (
    <div className="w-full h-full flex flex-col bg-[#010101]">
      <div className="px-6 py-4 border-b border-[#2F2F2F] bg-[#0B0B0B] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#25F4EE]" />
            <span>Governance & Decision Activity Ledger</span>
          </h2>
          <p className="text-[11.5px] text-[#A3A3A3] mt-0.5">
            Immutable audit trail of CLI onboards, blast-radius auto-pauses,
            human re-alignment approvals, dead ends, and compiled handoffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-[#121212] border border-[#2F2F2F] rounded-lg p-0.5">
          {(
            [
              { key: "all", label: "All" },
              { key: "onboard", label: "CLI Onboards" },
              { key: "conflicts", label: "Conflicts & Pauses" },
              { key: "reconciled", label: "Reconciliations" },
              { key: "handoff", label: "Handoffs" },
              { key: "dead_ends", label: "Dead Ends" },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                filter === f.key
                  ? "bg-[#222222] text-white"
                  : "text-[#A3A3A3] hover:text-white"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-3">
          {filteredEvents.length === 0 ? (
            <div className="rounded-xl bg-[#121212] border border-[#2F2F2F] p-10 text-center text-xs text-[#A3A3A3]">
              No events match this filter yet.
            </div>
          ) : (
            filteredEvents.map((evt) => {
              const isAlert =
                evt.type === "conflict_injected" || evt.type === "agent_paused";

              return (
                <div
                  key={evt.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    isAlert
                      ? "bg-[#1a0d10] border-[#FE2C55]/45"
                      : "bg-[#121212] border-[#2F2F2F]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center border ${
                        isAlert
                          ? "bg-[#FE2C55]/15 border-[#FE2C55]/40"
                          : "bg-[#1c1c1c] border-[#2F2F2F]"
                      }`}
                    >
                      {EVENT_ICON[evt.type]}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-3 mb-1">
                        <h3 className="text-[13px] font-semibold text-white leading-snug">
                          {evt.title}
                        </h3>
                        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                          {evt.replayed && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/40">
                              {evt.detail.includes("LOCAL DETERMINISTIC")
                                ? "[OFFLINE SYNTHESIS]"
                                : "[REPLAYED REAL RUN]"}
                            </span>
                          )}
                          <span className="text-[10.5px] font-mono text-[#737373]">
                            {new Date(evt.createdAt).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs text-[#b8b8b8] leading-relaxed mb-2.5">
                        {evt.replayed
                          ? evt.detail
                              .replace(/\[REPLAYED REAL RUN\]\s*•?\s*/g, "")
                              .trim()
                          : evt.detail}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-[#737373]">
                          Actor: <span className="text-[#d4d4d4]">{evt.actor}</span>
                        </span>

                        {evt.nodeIds.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {evt.nodeIds.map((nid) => {
                              const node = nodeMap.get(nid);
                              if (!node) return null;
                              return (
                                <button
                                  key={nid}
                                  type="button"
                                  onClick={() => onInspectNode(nid)}
                                  className="px-2 py-0.5 rounded-md bg-[#222222] hover:bg-[#2d2d2d] border border-[#2F2F2F] text-[11px] font-mono text-[#25F4EE] transition-colors cursor-pointer"
                                >
                                  {node.name} →
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
