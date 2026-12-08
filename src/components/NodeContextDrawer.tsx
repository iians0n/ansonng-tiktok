"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Ban,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  FileCode2,
  FileText,
  GitBranch,
  GitCommit,
  Layers,
  Loader2,
  PauseOctagon,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  User,
  X,
  Zap,
} from "lucide-react";
import type {
  ADR,
  DomainNode,
  ExecutionMode,
  GlobalContext,
  HandoffPackage,
} from "@/lib/types";

export type DrawerTab = "overview" | "handoff" | "snapshot";

export interface HandoffSlot {
  status: "idle" | "loading" | "ready" | "error";
  pkg?: HandoffPackage;
  error?: string;
}

function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.2 rounded bg-[#0c0c0c] border border-[#2F2F2F] font-mono text-[11px] text-[#25F4EE]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

interface NodeContextDrawerProps {
  selectedId: string | null;
  activeTab: DrawerTab;
  onChangeTab: (tab: DrawerTab) => void;
  onClose: () => void;
  globalContext: GlobalContext;
  allNodes: DomainNode[];
  executionMode: ExecutionMode;
  onSwitchToReplay: () => void;
  onSelectNode: (nodeId: string, tab?: DrawerTab) => void;
  onOpenInjectModal: () => void;
  onReconcileAdr: (
    nodeId: string,
    adrId: string,
    approve: boolean,
    customResolution?: string
  ) => Promise<void>;
  onApprovePendingNode: (nodeId: string) => Promise<void>;
  onAddRuledOut: (
    nodeId: string,
    approach: string,
    reasonRejected: string
  ) => Promise<void>;
  onCompileHandoff: (
    nodeId: string,
    force?: boolean
  ) => Promise<HandoffPackage | null>;
  handoffSlots: Record<string, HandoffSlot>;
}

export function NodeContextDrawer({
  selectedId,
  activeTab,
  onChangeTab,
  onClose,
  globalContext,
  allNodes,
  executionMode,
  onSwitchToReplay,
  onSelectNode,
  onOpenInjectModal,
  onReconcileAdr,
  onApprovePendingNode,
  onAddRuledOut,
  onCompileHandoff,
  handoffSlots,
}: NodeContextDrawerProps) {
  const [handoffSubTab, setHandoffSubTab] = useState<"human" | "agent">("human");
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [reconcilingAdrId, setReconcilingAdrId] = useState<string | null>(null);
  const [editingAdrId, setEditingAdrId] = useState<string | null>(null);
  const [customResolutionDraft, setCustomResolutionDraft] = useState("");
  const [approvingNode, setApprovingNode] = useState(false);
  const [showAddDeadEnd, setShowAddDeadEnd] = useState(false);
  const [deadEndApproach, setDeadEndApproach] = useState("");
  const [deadEndReason, setDeadEndReason] = useState("");
  const [savingDeadEnd, setSavingDeadEnd] = useState(false);
  const [expandedManifest, setExpandedManifest] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const selectedNode =
    selectedId && selectedId !== "orchestrator-brain"
      ? allNodes.find((n) => n.id === selectedId) || null
      : null;

  const handoffSlot: HandoffSlot = selectedNode
    ? handoffSlots[selectedNode.id] || { status: "idle" }
    : { status: "idle" };
  const currentHandoff = handoffSlot.pkg || null;

  // Auto-compile ONLY when slot status is strictly "idle" — prevents infinite retry storms on errors!
  useEffect(() => {
    if (
      selectedNode &&
      activeTab === "handoff" &&
      handoffSlot.status === "idle"
    ) {
      void onCompileHandoff(selectedNode.id, false);
    }
  }, [selectedNode, activeTab, handoffSlot.status, onCompileHandoff]);

  // Reset inline UI state when switching nodes
  useEffect(() => {
    setShowAddDeadEnd(false);
    setDeadEndApproach("");
    setDeadEndReason("");
    setExpandedManifest(null);
    setEditingAdrId(null);
    setCustomResolutionDraft("");
  }, [selectedId]);

  if (!selectedId) return null;

  // Orchestrator Brain Drawer Mode
  if (selectedId === "orchestrator-brain") {
    const pausedNodes = allNodes.filter((n) => n.status === "paused");
    const softConflictNodes = allNodes.filter((n) => n.status === "conflict");
    const impactedNodes = [...pausedNodes, ...softConflictNodes];

    return (
      <aside className="fixed top-14 right-0 bottom-0 w-[480px] max-w-[100vw] bg-[#121212] border-l border-[#2F2F2F] z-30 flex flex-col shadow-[-16px_0_48px_rgba(0,0,0,0.75)]">
        <div className="px-5 py-4 border-b border-[#2F2F2F] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
                <Brain className="w-3 h-3" />
                ORCHESTRATOR BRAIN
              </span>
              <span className="text-[11px] font-mono text-[#A3A3A3]">
                Context v{globalContext.contextVersion}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white truncate">
              {globalContext.projectName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#222222] transition-colors cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <section className="rounded-xl bg-[#1A1A1A] border border-[#2F2F2F] p-4">
            <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#25F4EE] mb-1.5">
              Global Architectural Goal
            </div>
            <p className="text-xs text-white leading-relaxed">
              {globalContext.globalGoal}
            </p>
          </section>

          <button
            type="button"
            onClick={onOpenInjectModal}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#FE2C55] hover:bg-[#ff3e64] text-white text-xs font-semibold shadow-[0_0_20px_rgba(254,44,85,0.3)] transition-all cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5 fill-current" />
            <span>Inject Requirement Change & Compute Blast Radius</span>
          </button>

          {impactedNodes.length > 0 && (
            <section
              className={`rounded-xl border p-4 space-y-2.5 ${
                pausedNodes.length > 0
                  ? "bg-[#1f0d11] border-[#FE2C55]/50"
                  : "bg-[#1f1709] border-[#F59E0B]/50"
              }`}
            >
              <div
                className={`flex items-center gap-2 text-xs font-bold ${
                  pausedNodes.length > 0 ? "text-[#FE2C55]" : "text-[#F59E0B]"
                }`}
              >
                {pausedNodes.length > 0 ? (
                  <AlertOctagon className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                <span>
                  {pausedNodes.length > 0
                    ? `${pausedNodes.length} Service(s) Auto-Paused`
                    : `${softConflictNodes.length} Service(s) Flagged (Advisory)`}
                </span>
              </div>
              <div className="space-y-1.5">
                {impactedNodes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNode(n.id, "overview")}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      n.status === "paused"
                        ? "bg-[#2a1218] hover:bg-[#381720] border-[#FE2C55]/30"
                        : "bg-[#29200e] hover:bg-[#362a13] border-[#F59E0B]/30"
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {n.name}
                      </div>
                      <div className="text-[11px] text-[#A3A3A3]">
                        Owner: {n.humanOwner} •{" "}
                        {n.status === "paused"
                          ? "Agent auto-paused"
                          : "Advisory conflict (agent running)"}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-mono ${
                        n.status === "paused" ? "text-[#FE2C55]" : "text-[#F59E0B]"
                      }`}
                    >
                      Resolve →
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3] font-mono">
              Global Constraints ({globalContext.constraints.length})
            </h3>
            <div className="space-y-2">
              {globalContext.constraints.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-[#1B1B1B] border border-[#2F2F2F] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                        c.severity === "hard"
                          ? "bg-[#FE2C55]/15 text-[#FE2C55] border border-[#FE2C55]/40"
                          : "bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35"
                      }`}
                    >
                      {c.severity.toUpperCase()} CONSTRAINT
                    </span>
                    <span className="text-[10px] font-mono text-[#737373]">
                      {new Date(c.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs text-white leading-relaxed">{c.rule}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </aside>
    );
  }

  if (!selectedNode) return null;

  const isPaused = selectedNode.status === "paused";
  const isSoftConflict = selectedNode.status === "conflict";
  const isPending = selectedNode.status === "pending_review";

  const sortedAdrs = [...selectedNode.adrs].sort((a, b) => {
    const rank = { conflicted: 0, active: 1, superseded: 2 };
    return rank[a.status] - rank[b.status];
  });

  const handleCopyAgentPayload = () => {
    if (!currentHandoff) return;
    navigator.clipboard
      ?.writeText(currentHandoff.agentPayload.systemPromptMarkdown)
      .then(() => {
        setCopiedPayload(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedPayload(false), 1800);
      })
      .catch(() => {
        // clipboard unavailable
      });
  };

  const handleDownloadAgentPayload = () => {
    if (!currentHandoff) return;
    const blob = new Blob([currentHandoff.agentPayload.systemPromptMarkdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `baton-handoff-${selectedNode.id}-v${currentHandoff.contextVersion}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReconcile = async (
    adr: ADR,
    approve: boolean,
    customResolution?: string
  ) => {
    setReconcilingAdrId(adr.id);
    try {
      await onReconcileAdr(selectedNode.id, adr.id, approve, customResolution);
      if (approve) {
        setEditingAdrId(null);
        setCustomResolutionDraft("");
      }
    } finally {
      setReconcilingAdrId(null);
    }
  };

  const handleApproveNode = async () => {
    setApprovingNode(true);
    try {
      await onApprovePendingNode(selectedNode.id);
    } finally {
      setApprovingNode(false);
    }
  };

  const handleCreateDeadEnd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deadEndApproach.trim() || !deadEndReason.trim()) return;
    setSavingDeadEnd(true);
    try {
      await onAddRuledOut(selectedNode.id, deadEndApproach, deadEndReason);
      setDeadEndApproach("");
      setDeadEndReason("");
      setShowAddDeadEnd(false);
    } finally {
      setSavingDeadEnd(false);
    }
  };

  return (
    <aside className="fixed top-14 right-0 bottom-0 w-[480px] max-w-[100vw] bg-[#121212] border-l border-[#2F2F2F] z-30 flex flex-col shadow-[-16px_0_48px_rgba(0,0,0,0.75)]">
      {/* Drawer Header */}
      <div className="px-5 pt-4 pb-3 border-b border-[#2F2F2F] shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
              {isPaused ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#FE2C55]/20 text-[#FE2C55] border border-[#FE2C55]/50">
                  <PauseOctagon className="w-3 h-3" />
                  AGENT AUTO-PAUSED
                </span>
              ) : isSoftConflict ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/50">
                  <AlertTriangle className="w-3 h-3" />
                  SOFT CONFLICT • AGENT RUNNING
                </span>
              ) : isPending ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/50">
                  <Clock className="w-3 h-3" />
                  PENDING REVIEW
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
                  <CheckCircle2 className="w-3 h-3" />
                  SYNCED
                </span>
              )}

              {selectedNode.dataSource === "real_cli" ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#25F4EE]/10 text-[#25F4EE] border border-[#25F4EE]/30">
                  <Terminal className="w-2.5 h-2.5" />
                  REAL CLI SYNC
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono text-[#A3A3A3] bg-[#222222] border border-[#2F2F2F]">
                  {selectedNode.dataSource.toUpperCase()}
                </span>
              )}

              <span className="text-[10.5px] font-mono text-[#737373]">
                ctx v{selectedNode.contextVersion}
              </span>
            </div>

            <h2 className="text-[17px] font-bold text-white leading-tight truncate">
              {selectedNode.name}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#222222] transition-colors cursor-pointer"
            aria-label="Close context drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Pending Review Approval Strip */}
        {isPending && (
          <div className="mt-3 rounded-lg bg-[#241b09] border border-[#F59E0B]/50 px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#fbbf24]">
              Newly onboarded via CLI — approve to sync contracts.
            </span>
            <button
              type="button"
              disabled={approvingNode}
              onClick={handleApproveNode}
              className="shrink-0 px-2.5 py-1 rounded-md bg-[#F59E0B] hover:bg-[#fbbf24] text-black text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              {approvingNode ? "Approving..." : "Approve Node"}
            </button>
          </div>
        )}

        {/* Drawer Navigation Tabs (PRD Section 3.2) */}
        <div className="mt-3.5 grid grid-cols-3 gap-1 bg-[#0A0A0A] border border-[#2F2F2F] rounded-lg p-0.5">
          {(
            [
              { id: "overview", label: "Overview & ADRs" },
              { id: "handoff", label: "Handoff Compiler" },
              { id: "snapshot", label: "Raw Intent Snapshot" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`py-1.5 px-2 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? "bg-[#222222] text-white shadow-sm"
                  : "text-[#A3A3A3] hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {/* TAB 1: OVERVIEW & ADRS */}
        {activeTab === "overview" && (
          <>
            <p className="text-xs text-[#d4d4d4] leading-relaxed">
              {selectedNode.summary}
            </p>

            {/* Layer 2: Active Human + Agent Pod Card */}
            <section
              className={`rounded-xl border p-3.5 ${
                isPaused
                  ? "bg-[#1d0e11] border-[#FE2C55]/50"
                  : isSoftConflict
                    ? "bg-[#1e170a] border-[#F59E0B]/50"
                    : "bg-[#1A1A1A] border-[#2F2F2F]"
              }`}
            >
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                  Layer 2 • Active Human + Agent Pod
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChangeTab("handoff");
                    void onCompileHandoff(selectedNode.id, false);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#25F4EE]/15 hover:bg-[#25F4EE]/25 text-[#25F4EE] border border-[#25F4EE]/40 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Compile Handoff</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg bg-[#121212] border border-[#2F2F2F] p-2.5">
                  <div className="text-[10px] font-mono text-[#737373] mb-1">
                    HUMAN OWNER
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <User className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span className="truncate">{selectedNode.humanOwner}</span>
                  </div>
                </div>
                <div
                  className={`rounded-lg border p-2.5 ${
                    isPaused
                      ? "bg-[#2b1016] border-[#FE2C55]/50"
                      : isSoftConflict
                        ? "bg-[#291e0b] border-[#F59E0B]/45"
                        : "bg-[#121212] border-[#2F2F2F]"
                  }`}
                >
                  <div className="text-[10px] font-mono text-[#737373] mb-1">
                    CODING AGENT
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Bot
                      className={`w-3.5 h-3.5 ${
                        isPaused
                          ? "text-[#FE2C55]"
                          : isSoftConflict
                            ? "text-[#F59E0B]"
                            : "text-[#25F4EE]"
                      }`}
                    />
                    <span className="truncate">{selectedNode.activeAgent}</span>
                  </div>
                  {isPaused && (
                    <div className="mt-1 text-[10px] font-mono font-bold text-[#FE2C55]">
                      ⏸ HALTED UNTIL APPROVED
                    </div>
                  )}
                  {isSoftConflict && (
                    <div className="mt-1 text-[10px] font-mono font-bold text-[#F59E0B]">
                      ⚠ RUNNING (SOFT FLAG)
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Living ADRs Section */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#25F4EE]" />
                  <span>Living ADRs ({selectedNode.adrs.length})</span>
                </h3>
              </div>

              <div className="space-y-2.5">
                {sortedAdrs.map((adr) => {
                  const adrConflicted = adr.status === "conflicted";
                  const adrSuperseded = adr.status === "superseded";
                  const isBusy = reconcilingAdrId === adr.id;
                  const isEditing = editingAdrId === adr.id;

                  return (
                    <div
                      key={adr.id}
                      className={`rounded-xl border p-3.5 transition-all ${
                        adrConflicted
                          ? isPaused
                            ? "bg-[#220e13] border-[#FE2C55]"
                            : "bg-[#22190c] border-[#F59E0B]"
                          : adrSuperseded
                            ? "bg-[#151515] border-[#262626] opacity-65"
                            : "bg-[#1C1C1C] border-[#2F2F2F]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <h4
                          className={`text-xs font-bold leading-snug ${
                            adrSuperseded
                              ? "line-through text-[#A3A3A3]"
                              : "text-white"
                          }`}
                        >
                          {adr.title}
                        </h4>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#0D0D0D] border border-[#2F2F2F] text-[#A3A3A3]">
                            v{adr.version}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                              adrConflicted
                                ? isPaused
                                  ? "bg-[#FE2C55]/25 text-[#FE2C55]"
                                  : "bg-[#F59E0B]/25 text-[#F59E0B]"
                                : adrSuperseded
                                  ? "bg-[#2A2A2A] text-[#A3A3A3]"
                                  : "bg-[#25F4EE]/15 text-[#25F4EE]"
                            }`}
                          >
                            {adr.status.toUpperCase()}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11.5px] text-[#e5e5e5] leading-relaxed mb-1.5">
                        {renderInlineCode(adr.decision)}
                      </p>
                      <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                        <span className="text-[#737373] font-mono">Why: </span>
                        {adr.rationale}
                      </p>

                      {adr.constraints.length > 0 && !adrSuperseded && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {adr.constraints.map((c, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded bg-[#121212] border border-[#2F2F2F] text-[10px] text-[#A3A3A3]"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Conflict Diff & Human Approval Gate */}
                      {adrConflicted && (
                        <div className="mt-3 pt-3 border-t border-[#FE2C55]/35 space-y-2.5">
                          {/* Persistent provenance badge for conflict detection */}
                          {adr.conflictTraceLabel && (
                            <div className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#121212] border border-[#2F2F2F] text-[#F59E0B]">
                              {adr.conflictTraceLabel}
                            </div>
                          )}

                          <div className="rounded-lg bg-[#14070a] border border-[#FE2C55]/40 p-2.5">
                            <div className="text-[10px] font-mono font-bold text-[#FE2C55] uppercase mb-1 flex items-center gap-1">
                              <ShieldAlert className="w-3 h-3" />
                              <span>Conflict Reason</span>
                            </div>
                            <p className="text-[11.5px] text-[#fecdd3] leading-relaxed">
                              {adr.conflictReason}
                            </p>
                          </div>

                          {adr.rejectedNote && (
                            <div className="rounded-lg bg-[#241b09] border border-[#F59E0B]/50 p-2.5 text-[11px] text-[#fde68a]">
                              {adr.rejectedNote}
                            </div>
                          )}

                          {adr.proposedResolution && (
                            <div className="rounded-lg bg-[#0d1919] border border-[#25F4EE]/35 p-2.5 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="text-[10px] font-mono font-bold text-[#25F4EE] uppercase flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3" />
                                  <span>
                                    {isEditing
                                      ? "Custom Human Resolution"
                                      : "Orchestrator Proposed Re-Alignment"}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingAdrId(null);
                                      setCustomResolutionDraft("");
                                    } else {
                                      setEditingAdrId(adr.id);
                                      setCustomResolutionDraft(
                                        adr.proposedResolution || ""
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#25F4EE] hover:underline cursor-pointer"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>{isEditing ? "Cancel Edit" : "Edit"}</span>
                                </button>
                              </div>

                              {isEditing ? (
                                <textarea
                                  rows={3}
                                  value={customResolutionDraft}
                                  onChange={(e) =>
                                    setCustomResolutionDraft(e.target.value)
                                  }
                                  className="w-full rounded-lg bg-[#080f0f] border border-[#25F4EE]/45 focus:border-[#25F4EE] outline-none p-2 text-[11.5px] text-white leading-relaxed resize-y"
                                />
                              ) : (
                                <p className="text-[11.5px] text-[#e0fdfa] leading-relaxed">
                                  {adr.proposedResolution}
                                </p>
                              )}
                            </div>
                          )}

                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleReconcile(
                                  adr,
                                  true,
                                  isEditing ? customResolutionDraft : undefined
                                )
                              }
                              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#25F4EE] hover:bg-[#52f8f3] text-[#010101] text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {isEditing
                                  ? "Approve Custom Resolution"
                                  : isPaused
                                    ? "Approve Re-alignment & Resume Agent"
                                    : "Approve Re-alignment"}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                void handleReconcile(adr, false);
                                setEditingAdrId(adr.id);
                                setCustomResolutionDraft(
                                  adr.proposedResolution || ""
                                );
                              }}
                              className="px-3 py-2 rounded-lg bg-[#222222] hover:bg-[#2c2c2c] border border-[#2F2F2F] text-[#A3A3A3] hover:text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Hold
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Ruled-Out Dead-End Memory */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5 text-[#FE2C55]" />
                  <span>
                    Ruled-Out Dead-End Memory ({selectedNode.ruledOut.length})
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddDeadEnd((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#25F4EE] hover:underline cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Dead End</span>
                </button>
              </div>

              {showAddDeadEnd && (
                <form
                  onSubmit={handleCreateDeadEnd}
                  className="rounded-xl bg-[#191919] border border-[#2F2F2F] p-3 space-y-2"
                >
                  <input
                    type="text"
                    value={deadEndApproach}
                    onChange={(e) => setDeadEndApproach(e.target.value)}
                    placeholder="Rejected approach (e.g., DynamoDB Global Tables)"
                    className="w-full rounded-lg bg-[#0d0d0d] border border-[#2F2F2F] focus:border-[#25F4EE] outline-none px-2.5 py-1.5 text-xs text-white placeholder:text-[#666]"
                  />
                  <textarea
                    rows={2}
                    value={deadEndReason}
                    onChange={(e) => setDeadEndReason(e.target.value)}
                    placeholder="Why it failed or violated constraints..."
                    className="w-full rounded-lg bg-[#0d0d0d] border border-[#2F2F2F] focus:border-[#25F4EE] outline-none px-2.5 py-1.5 text-xs text-white placeholder:text-[#666] resize-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddDeadEnd(false)}
                      className="px-2.5 py-1 text-[11px] text-[#A3A3A3] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingDeadEnd}
                      className="px-3 py-1 rounded-md bg-[#FE2C55] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {savingDeadEnd ? "Saving..." : "Record Dead End"}
                    </button>
                  </div>
                </form>
              )}

              {selectedNode.ruledOut.length === 0 ? (
                <div className="rounded-xl bg-[#181818] border border-dashed border-[#2F2F2F] p-3 text-xs text-[#737373]">
                  No ruled-out approaches recorded yet. Annotate source code with{" "}
                  <code className="text-[#25F4EE]">@ruled-out:</code> or log one
                  above so incoming agents never repeat dead ends.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedNode.ruledOut.map((ro) => (
                    <div
                      key={ro.id}
                      className="rounded-xl bg-[#1A1415] border border-[#3a2227] p-3"
                    >
                      <div className="text-xs font-semibold text-white mb-1 flex items-start gap-1.5">
                        <span className="text-[#FE2C55] font-mono shrink-0">
                          ✕
                        </span>
                        <span>{ro.approach}</span>
                      </div>
                      <p className="text-[11px] text-[#b8b8b8] leading-relaxed pl-4">
                        {ro.reasonRejected}
                      </p>
                      <div className="text-[10px] font-mono text-[#737373] mt-1.5 pl-4">
                        Ruled out by {ro.author}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Owned Files & Connected Dependencies */}
            <section className="grid grid-cols-1 gap-3 pt-1">
              <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5">
                <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#A3A3A3] mb-2">
                  Owned File Boundaries
                </div>
                <div className="space-y-1">
                  {selectedNode.ownedFiles.map((f, idx) => (
                    <div
                      key={idx}
                      className="font-mono text-[11px] text-[#25F4EE] bg-[#0e0e0e] border border-[#242424] rounded px-2 py-1 truncate"
                    >
                      {f}
                    </div>
                  ))}
                </div>
              </div>

              {selectedNode.dependencies.length > 0 && (
                <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#A3A3A3] mb-2">
                    Upstream / Contract Dependencies
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedNode.dependencies.map((depId) => {
                      const depNode = allNodes.find((n) => n.id === depId);
                      return (
                        <button
                          key={depId}
                          type="button"
                          disabled={!depNode}
                          onClick={() => {
                            if (depNode) onSelectNode(depId, "overview");
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#222222] hover:bg-[#2a2a2a] border border-[#2F2F2F] text-xs text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full"
                            style={{
                              backgroundColor:
                                depNode?.status === "paused"
                                  ? "#FE2C55"
                                  : depNode?.status === "conflict" ||
                                      depNode?.status === "pending_review"
                                    ? "#F59E0B"
                                    : "#25F4EE",
                            }}
                          />
                          <span>{depNode?.name || depId}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {/* TAB 2: DUAL-MODE HANDOFF COMPILER */}
        {activeTab === "handoff" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center bg-[#0A0A0A] border border-[#2F2F2F] rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setHandoffSubTab("human")}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    handoffSubTab === "human"
                      ? "bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35"
                      : "text-[#A3A3A3] hover:text-white border border-transparent"
                  }`}
                >
                  Human Brief (&lt;30s)
                </button>
                <button
                  type="button"
                  onClick={() => setHandoffSubTab("agent")}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    handoffSubTab === "agent"
                      ? "bg-[#222222] text-white border border-[#2F2F2F]"
                      : "text-[#A3A3A3] hover:text-white border border-transparent"
                  }`}
                >
                  Agent Payload
                </button>
              </div>

              <button
                type="button"
                disabled={handoffSlot.status === "loading"}
                onClick={() => void onCompileHandoff(selectedNode.id, true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#222222] hover:bg-[#2c2c2c] border border-[#2F2F2F] text-[11px] font-mono text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 text-[#25F4EE] ${
                    handoffSlot.status === "loading" ? "animate-spin" : ""
                  }`}
                />
                <span>Recompile</span>
              </button>
            </div>

            {currentHandoff && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#181818] border border-[#2F2F2F] text-[10.5px] font-mono">
                <span
                  className={
                    currentHandoff.replayed
                      ? "text-[#F59E0B] font-semibold"
                      : "text-[#25F4EE] font-semibold"
                  }
                >
                  {currentHandoff.traceLabel ||
                    (currentHandoff.replayed
                      ? "[REPLAYED REAL RUN]"
                      : "[LIVE API]")}
                </span>
                <span className="text-[#737373]">
                  v{currentHandoff.contextVersion}
                </span>
              </div>
            )}

            {handoffSlot.status === "error" ? (
              <div className="rounded-xl bg-[#220e13] border border-[#FE2C55]/60 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#FE2C55]">
                  <AlertOctagon className="w-4 h-4 shrink-0" />
                  <span>Handoff Compilation Error</span>
                </div>
                <p className="text-xs text-[#fecdd3] leading-relaxed">
                  {handoffSlot.error || "Unable to compile handoff package."}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onCompileHandoff(selectedNode.id, true)}
                    className="px-3 py-1.5 rounded-lg bg-[#222222] hover:bg-[#2d2d2d] border border-[#2F2F2F] text-xs font-semibold text-white cursor-pointer"
                  >
                    Retry Compile
                  </button>
                  {executionMode === "live" && (
                    <button
                      type="button"
                      onClick={onSwitchToReplay}
                      className="px-3 py-1.5 rounded-lg bg-[#F59E0B] text-black text-xs font-bold cursor-pointer"
                    >
                      Switch to Recorded Real Run
                    </button>
                  )}
                </div>
              </div>
            ) : handoffSlot.status === "loading" && !currentHandoff ? (
              <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-8 flex flex-col items-center justify-center gap-2.5 text-center">
                <Loader2 className="w-6 h-6 text-[#25F4EE] animate-spin" />
                <div className="text-xs font-semibold text-white">
                  Compiling Dual-Mode Handoff...
                </div>
                <div className="text-[11px] text-[#A3A3A3] font-mono">
                  Mode:{" "}
                  {executionMode === "live"
                    ? "LIVE API"
                    : "RECORDED REAL RUN (replaying trace)"}
                </div>
              </div>
            ) : currentHandoff && handoffSubTab === "human" ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-[#101c1c] border-l-2 border-l-[#25F4EE] border border-[#25F4EE]/30 p-3.5">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#25F4EE] mb-1">
                    Current Goal
                  </div>
                  <p className="text-xs font-medium text-white leading-relaxed">
                    {renderInlineCode(currentHandoff.humanBrief.currentGoal)}
                  </p>
                </div>

                {currentHandoff.humanBrief.activeBlockers.length > 0 && (
                  <div className="rounded-xl bg-[#220e13] border border-[#FE2C55]/60 p-3.5">
                    <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#FE2C55] mb-1.5 flex items-center gap-1.5">
                      <AlertOctagon className="w-3.5 h-3.5" />
                      <span>Active Blockers</span>
                    </div>
                    <ul className="space-y-1.5">
                      {currentHandoff.humanBrief.activeBlockers.map((b, i) => (
                        <li
                          key={i}
                          className="text-xs text-[#fecdd3] leading-relaxed"
                        >
                          • {renderInlineCode(b)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] mb-2">
                    Locked Contracts & Decisions
                  </div>
                  <ul className="space-y-1.5">
                    {currentHandoff.humanBrief.whatIsLocked.map((item, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-xs text-[#e5e5e5] leading-relaxed"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#25F4EE] shrink-0 mt-0.5" />
                        <span>{renderInlineCode(item)}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl bg-[#1a1214] border border-[#3f2228] p-3.5">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#FE2C55] mb-2">
                    Do Not Repeat (Dead Ends)
                  </div>
                  <ul className="space-y-1.5">
                    {currentHandoff.humanBrief.doNotRepeat.map((item, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-xs text-[#f5d0d6] leading-relaxed"
                      >
                        <span className="text-[#FE2C55] font-mono font-bold shrink-0">
                          ✕
                        </span>
                        <span>{renderInlineCode(item)}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl bg-[#161e1e] border border-[#25F4EE]/45 p-3.5">
                  <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#25F4EE] mb-1">
                    Immediate Next Step
                  </div>
                  <p className="text-xs text-white leading-relaxed font-medium">
                    {renderInlineCode(currentHandoff.humanBrief.immediateNextStep)}
                  </p>
                </div>
              </div>
            ) : currentHandoff && handoffSubTab === "agent" ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyAgentPayload}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#25F4EE] hover:bg-[#52f8f3] text-[#010101] text-xs font-bold transition-colors cursor-pointer"
                  >
                    {copiedPayload ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied Agent Context Payload!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Prompt (Ready for Cursor / Claude Code)</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadAgentPayload}
                    className="px-3 py-2 rounded-lg bg-[#222222] hover:bg-[#2c2c2c] border border-[#2F2F2F] text-white text-xs transition-colors cursor-pointer"
                    title="Download Markdown Payload"
                    aria-label="Download Markdown Payload"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[#181818] border border-[#2F2F2F] py-2 px-2">
                    <div className="text-sm font-mono font-bold text-[#25F4EE]">
                      {currentHandoff.agentPayload.ownedFileGlobs.length}
                    </div>
                    <div className="text-[10px] font-mono text-[#A3A3A3]">
                      FILE GLOBS
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#181818] border border-[#2F2F2F] py-2 px-2">
                    <div className="text-sm font-mono font-bold text-white">
                      {currentHandoff.agentPayload.activeConstraints.length}
                    </div>
                    <div className="text-[10px] font-mono text-[#A3A3A3]">
                      CONSTRAINTS
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#181818] border border-[#2F2F2F] py-2 px-2">
                    <div className="text-sm font-mono font-bold text-[#FE2C55]">
                      {currentHandoff.agentPayload.forbiddenApproaches.length}
                    </div>
                    <div className="text-[10px] font-mono text-[#A3A3A3]">
                      DO NOT REPEAT
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#0A0A0A] border border-[#2F2F2F] overflow-hidden">
                  <div className="px-3 py-2 border-b border-[#242424] flex items-center justify-between text-[10.5px] font-mono text-[#A3A3A3]">
                    <span>systemPromptMarkdown</span>
                    <span className="text-[#25F4EE]">STRICT CONTEXT BLOCK</span>
                  </div>
                  <pre className="p-3.5 text-[11px] font-mono text-[#e5e5e5] whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto">
                    {currentHandoff.agentPayload.systemPromptMarkdown}
                  </pre>
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* TAB 3: RAW INTENT SNAPSHOT */}
        {activeTab === "snapshot" && (
          <div className="space-y-4">
            {!selectedNode.latestSnapshot ? (
              <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-6 text-center text-xs text-[#A3A3A3]">
                No IntentSnapshot recorded for this node yet. Run{" "}
                <code className="text-[#25F4EE]">npm run join -- ./path</code> to
                capture one.
              </div>
            ) : (
              <>
                <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold text-white flex items-center gap-1.5">
                      <Terminal className="w-3.5 h-3.5 text-[#25F4EE]" />
                      {selectedNode.latestSnapshot.repoName}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#222222] border border-[#2F2F2F] text-[10.5px] font-mono text-[#25F4EE]">
                      <GitBranch className="w-3 h-3" />
                      {selectedNode.latestSnapshot.branch}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#A3A3A3]">
                    <span>Git Owner: {selectedNode.latestSnapshot.owner}</span>
                    <span className="font-mono text-[10px]">
                      {new Date(
                        selectedNode.latestSnapshot.capturedAt
                      ).toLocaleString()}
                    </span>
                  </div>
                </div>

                <section className="space-y-2">
                  <h4 className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3]">
                    Structured Intent Comments (
                    {selectedNode.latestSnapshot.intentComments.length})
                  </h4>
                  {selectedNode.latestSnapshot.intentComments.length === 0 ? (
                    <div className="text-[11.5px] text-[#737373] bg-[#161616] border border-[#262626] rounded-lg p-3">
                      No <code className="text-[#25F4EE]">@intent</code>,{" "}
                      <code className="text-[#25F4EE]">@constraint</code>,{" "}
                      <code className="text-[#25F4EE]">@contract</code>, or{" "}
                      <code className="text-[#FE2C55]">@ruled-out</code> comments
                      found in scanned files.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedNode.latestSnapshot.intentComments.map(
                        (c, idx) => (
                          <div
                            key={idx}
                            className="rounded-lg bg-[#181818] border border-[#2F2F2F] p-2.5 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold ${
                                  c.tag.includes("ruled-out")
                                    ? "bg-[#FE2C55]/20 text-[#FE2C55]"
                                    : "bg-[#25F4EE]/15 text-[#25F4EE]"
                                }`}
                              >
                                {c.tag}
                              </span>
                              <span className="font-mono text-[10px] text-[#737373] truncate">
                                {c.file}:{c.line}
                              </span>
                            </div>
                            <div className="text-[11.5px] text-[#e5e5e5]">
                              {c.text}
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </section>

                <section className="space-y-2">
                  <h4 className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                    <GitCommit className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span>
                      Git Momentum (
                      {selectedNode.latestSnapshot.recentCommits.length})
                    </span>
                  </h4>
                  {selectedNode.latestSnapshot.recentCommits.length === 0 ? (
                    <div className="text-[11.5px] text-[#737373]">
                      No git commits available.
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#161616] border border-[#2F2F2F] divide-y divide-[#242424]">
                      {selectedNode.latestSnapshot.recentCommits.map((c) => (
                        <div key={c.hash} className="px-3 py-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10.5px] text-[#25F4EE]">
                              {c.hash}
                            </span>
                            <span className="text-[#e5e5e5] truncate">
                              {c.message}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-[#737373] mt-0.5">
                            {c.date}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="space-y-2">
                  <h4 className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span>
                      Harvested Manifests & Docs (
                      {Object.keys(selectedNode.latestSnapshot.manifests).length +
                        selectedNode.latestSnapshot.docs.length}
                      )
                    </span>
                  </h4>
                  <div className="space-y-1.5">
                    {[
                      ...Object.entries(selectedNode.latestSnapshot.manifests).map(
                        ([name, content]) => ({ name, content, kind: "MANIFEST" })
                      ),
                      ...selectedNode.latestSnapshot.docs.map((d) => ({
                        name: d.filename,
                        content: d.content,
                        kind: "DOC",
                      })),
                    ].map((item) => {
                      const open = expandedManifest === item.name;
                      return (
                        <div
                          key={`${item.kind}-${item.name}`}
                          className="rounded-lg bg-[#161616] border border-[#2F2F2F] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedManifest(open ? null : item.name)
                            }
                            className="w-full px-3 py-2 flex items-center justify-between text-xs hover:bg-[#1f1f1f] cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 font-mono text-white">
                              {open ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#25F4EE]" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-[#737373]" />
                              )}
                              {item.name}
                            </span>
                            <span className="text-[10px] font-mono text-[#737373]">
                              {item.kind}
                            </span>
                          </button>
                          {open && (
                            <pre className="px-3 py-2.5 border-t border-[#242424] bg-[#0a0a0a] text-[10.5px] font-mono text-[#d4d4d4] whitespace-pre-wrap max-h-56 overflow-y-auto">
                              {item.content}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="space-y-2">
                  <h4 className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span>
                      Directory Skeleton (
                      {selectedNode.latestSnapshot.directoryTree.length} paths)
                    </span>
                  </h4>
                  <pre className="rounded-xl bg-[#0a0a0a] border border-[#2F2F2F] p-3 text-[11px] font-mono text-[#a3a3a3] max-h-52 overflow-y-auto leading-relaxed">
                    {selectedNode.latestSnapshot.directoryTree.join("\n")}
                  </pre>
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
