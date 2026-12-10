"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  User,
  X,
} from "lucide-react";
import type {
  DomainNode,
  ExecutionMode,
  GlobalContext,
  HandoffPackage,
  PeerMessage,
} from "@/lib/types";

export type DrawerTab = "overview" | "comms" | "handoff";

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
  messages: PeerMessage[];
  executionMode: ExecutionMode;
  onSwitchToReplay: () => void;
  onSelectNode: (nodeId: string, tab?: DrawerTab) => void;
  onOpenPmRulesModal: () => void;
  onSimulateMcpSync: (nodeId: string) => Promise<void>;
  onAskPeer: (
    fromNodeId: string,
    toNodeId: string,
    subject: string,
    body: string
  ) => Promise<void>;
  onReplyPeer: (
    messageId: string,
    reply: string,
    repliedBy?: string,
    exposedContract?: string
  ) => Promise<void>;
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
  messages,
  executionMode,
  onSwitchToReplay,
  onSelectNode,
  onOpenPmRulesModal,
  onSimulateMcpSync,
  onAskPeer,
  onReplyPeer,
  onAddRuledOut,
  onCompileHandoff,
  handoffSlots,
}: NodeContextDrawerProps) {
  const [handoffSubTab, setHandoffSubTab] = useState<"human" | "agent">("human");
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [syncingNodeId, setSyncingNodeId] = useState<string | null>(null);
  const [showAddDeadEnd, setShowAddDeadEnd] = useState(false);
  const [deadEndApproach, setDeadEndApproach] = useState("");
  const [deadEndReason, setDeadEndReason] = useState("");
  const [savingDeadEnd, setSavingDeadEnd] = useState(false);

  // Peer Comms inline state
  const [askTargetId, setAskTargetId] = useState("");
  const [askSubject, setAskSubject] = useState("");
  const [askBody, setAskBody] = useState("");
  const [sendingAsk, setSendingAsk] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);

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

  // Auto-compile ONLY when slot status is strictly "idle" — prevents infinite retry storms on errors
  useEffect(() => {
    if (
      selectedNode &&
      activeTab === "handoff" &&
      handoffSlot.status === "idle"
    ) {
      void onCompileHandoff(selectedNode.id, false);
    }
  }, [selectedNode, activeTab, handoffSlot.status, onCompileHandoff]);

  useEffect(() => {
    setShowAddDeadEnd(false);
    setDeadEndApproach("");
    setDeadEndReason("");
    setAskSubject("");
    setAskBody("");
    if (selectedId && selectedId !== "orchestrator-brain") {
      const peer = allNodes.find((n) => n.id !== selectedId);
      setAskTargetId(peer?.id || "all");
    }
  }, [selectedId, allNodes]);

  if (!selectedId) return null;

  const triggerMcpSync = async (nodeId: string) => {
    setSyncingNodeId(nodeId);
    try {
      await onSimulateMcpSync(nodeId);
    } finally {
      setSyncingNodeId(null);
    }
  };

  // =========================================================================
  // ORCHESTRATOR BRAIN DRAWER MODE
  // =========================================================================
  if (selectedId === "orchestrator-brain") {
    const syncedPods = allNodes.filter(
      (n) =>
        n.status !== "rule_update" &&
        n.ackedContextVersion >= globalContext.contextVersion
    );
    const pendingPods = allNodes.filter(
      (n) =>
        n.status === "rule_update" ||
        n.ackedContextVersion < globalContext.contextVersion
    );

    return (
      <aside className="fixed top-14 right-0 bottom-0 w-[490px] max-w-[100vw] bg-[#121212] border-l border-[#2F2F2F] z-30 flex flex-col shadow-[-16px_0_48px_rgba(0,0,0,0.75)]">
        <div className="px-5 py-4 border-b border-[#2F2F2F] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
                <Brain className="w-3 h-3" />
                MCP ORCHESTRATOR BRAIN
              </span>
              <span className="text-[11px] font-mono text-[#A3A3A3]">
                Rules v{globalContext.contextVersion}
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
              Global Project Goal
            </div>
            <p className="text-xs text-white leading-relaxed">
              {globalContext.globalGoal}
            </p>
          </section>

          <button
            type="button"
            onClick={onOpenPmRulesModal}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#F59E0B] hover:bg-[#fbbf24] text-black text-xs font-bold shadow-[0_0_20px_rgba(245,158,11,0.28)] transition-all cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Manage PM Global Rules (Admin Broadcast)</span>
          </button>

          {/* Live MCP Sync Status per Pod */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3] font-mono">
                Parallel Pod MCP Rule Sync ({syncedPods.length}/{allNodes.length}{" "}
                ACKed v{globalContext.contextVersion})
              </h3>
            </div>
            <div className="space-y-1.5">
              {allNodes.map((n) => {
                const behind =
                  n.status === "rule_update" ||
                  n.ackedContextVersion < globalContext.contextVersion;
                const isSyncing = syncingNodeId === n.id;
                return (
                  <div
                    key={n.id}
                    className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 ${
                      behind
                        ? "bg-[#1e170b] border-[#F59E0B]/45"
                        : "bg-[#181818] border-[#2A2A2A]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNode(n.id, "overview")}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-white truncate">
                        {n.name}
                      </div>
                      <div className="text-[11px] text-[#A3A3A3] truncate">
                        {n.humanOwner} + {n.activeAgent}
                      </div>
                    </button>

                    {behind ? (
                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => void triggerMcpSync(n.id)}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F59E0B] hover:bg-[#fbbf24] text-black text-[10.5px] font-mono font-bold cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${isSyncing ? "animate-spin" : ""}`}
                        />
                        <span>Sync v{globalContext.contextVersion}</span>
                      </button>
                    ) : (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
                        <CheckCircle2 className="w-3 h-3" />
                        ACK v{n.ackedContextVersion}
                      </span>
                    )}
                  </div>
                );
              })}
              {pendingPods.length === 0 && allNodes.length > 0 && (
                <div className="text-[11px] text-[#25F4EE] font-mono">
                  ✓ Every active coding agent pod is synced to PM Rules v
                  {globalContext.contextVersion}.
                </div>
              )}
            </div>
          </section>

          {/* Active PM Global Rules */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A3A3A3] font-mono">
              Active PM Global Rules ({globalContext.constraints.length})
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
                          ? "bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/40"
                          : "bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35"
                      }`}
                    >
                      {c.severity.toUpperCase()} RULE
                    </span>
                    <span className="text-[10px] font-mono text-[#737373]">
                      {c.updatedBy || "PM / Admin"}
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

  const needsRuleSync =
    selectedNode.status === "rule_update" ||
    selectedNode.ackedContextVersion < globalContext.contextVersion;

  const relatedMessages = messages.filter(
    (m) =>
      m.fromNodeId === selectedNode.id ||
      m.toNodeId === selectedNode.id ||
      m.toNodeId === "all"
  );
  const openMessagesCount = relatedMessages.filter(
    (m) => m.status === "open"
  ).length;

  const sortedAdrs = [...selectedNode.adrs].sort((a, b) =>
    a.status === b.status ? b.version - a.version : a.status === "active" ? -1 : 1
  );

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

  const handleInlineAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!askTargetId || !askSubject.trim() || !askBody.trim()) return;
    setSendingAsk(true);
    try {
      await onAskPeer(
        selectedNode.id,
        askTargetId,
        askSubject.trim(),
        askBody.trim()
      );
      setAskSubject("");
      setAskBody("");
    } finally {
      setSendingAsk(false);
    }
  };

  const handleInlineReply = async (msg: PeerMessage) => {
    const text = (replyDrafts[msg.id] || "").trim();
    if (!text) return;
    setReplyingId(msg.id);
    try {
      await onReplyPeer(
        msg.id,
        text,
        `${selectedNode.activeAgent} • ${selectedNode.name}`
      );
      setReplyDrafts((prev) => ({ ...prev, [msg.id]: "" }));
    } finally {
      setReplyingId(null);
    }
  };

  return (
    <aside className="fixed top-14 right-0 bottom-0 w-[490px] max-w-[100vw] bg-[#121212] border-l border-[#2F2F2F] z-30 flex flex-col shadow-[-16px_0_48px_rgba(0,0,0,0.75)]">
      {/* Drawer Header */}
      <div className="px-5 pt-4 pb-3 border-b border-[#2F2F2F] shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
              {needsRuleSync ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/50">
                  <Radio className="w-3 h-3" />
                  RULE v{globalContext.contextVersion} PENDING
                </span>
              ) : openMessagesCount > 0 ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#A855F7]/20 text-[#D8B4FE] border border-[#A855F7]/50">
                  <MessageSquare className="w-3 h-3" />
                  {openMessagesCount} OPEN PEER Q&A
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
                  <CheckCircle2 className="w-3 h-3" />
                  MCP v{selectedNode.ackedContextVersion} SYNCED
                </span>
              )}

              {selectedNode.dataSource === "real_cli" ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#25F4EE]/10 text-[#25F4EE] border border-[#25F4EE]/30">
                  <Terminal className="w-2.5 h-2.5" />
                  BATON INIT
                </span>
              ) : selectedNode.dataSource === "mcp_live" ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#25F4EE]/10 text-[#25F4EE] border border-[#25F4EE]/30">
                  <Cpu className="w-2.5 h-2.5" />
                  MCP LIVE
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono text-[#A3A3A3] bg-[#222222] border border-[#2F2F2F]">
                  MCP POD
                </span>
              )}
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

        {/* PM Rule Pending Banner inside Drawer */}
        {needsRuleSync && (
          <div className="mt-3 rounded-lg bg-[#241b09] border border-[#F59E0B]/50 px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#fde68a]">
              PM Rules updated to v{globalContext.contextVersion} (pod ACKed v
              {selectedNode.ackedContextVersion}).
            </span>
            <button
              type="button"
              disabled={syncingNodeId === selectedNode.id}
              onClick={() => void triggerMcpSync(selectedNode.id)}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F59E0B] hover:bg-[#fbbf24] text-black text-[11px] font-bold cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3 h-3 ${syncingNodeId === selectedNode.id ? "animate-spin" : ""}`}
              />
              <span>MCP Sync ACK</span>
            </button>
          </div>
        )}

        {/* Drawer Tabs */}
        <div className="mt-3.5 grid grid-cols-3 gap-1 bg-[#0A0A0A] border border-[#2F2F2F] rounded-lg p-0.5">
          {(
            [
              { id: "overview", label: "Pod & Contracts" },
              {
                id: "comms",
                label:
                  openMessagesCount > 0
                    ? `Peer Comms (${openMessagesCount})`
                    : "Peer Comms",
              },
              { id: "handoff", label: "Handoff Compiler" },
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
        {/* TAB 1: POD & CONTRACTS */}
        {activeTab === "overview" && (
          <>
            <p className="text-xs text-[#d4d4d4] leading-relaxed">
              {selectedNode.summary}
            </p>

            {/* Human + Autonomous Agent Pod Card */}
            <section className="rounded-xl bg-[#1A1A1A] border border-[#2F2F2F] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                  Active Parallel Human + Agent Pod
                </span>
                <button
                  type="button"
                  disabled={syncingNodeId === selectedNode.id}
                  onClick={() => void triggerMcpSync(selectedNode.id)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#25F4EE]/15 hover:bg-[#25F4EE]/25 text-[#25F4EE] border border-[#25F4EE]/40 text-[10.5px] font-mono font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${syncingNodeId === selectedNode.id ? "animate-spin" : ""}`}
                  />
                  <span>Simulate MCP Sync</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg bg-[#121212] border border-[#2F2F2F] p-2.5">
                  <div className="text-[10px] font-mono text-[#737373] mb-1">
                    HUMAN ENGINEER
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <User className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span className="truncate">{selectedNode.humanOwner}</span>
                  </div>
                </div>
                <div className="rounded-lg bg-[#121212] border border-[#2F2F2F] p-2.5">
                  <div className="text-[10px] font-mono text-[#737373] mb-1">
                    AUTONOMOUS AGENT
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Bot className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span className="truncate">{selectedNode.activeAgent}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-[#111111] border border-[#262626] px-3 py-2 text-[11.5px] text-[#E5E5E5]">
                <span className="font-mono text-[10px] text-[#25F4EE] uppercase mr-1.5">
                  Working On:
                </span>
                {selectedNode.currentTask || "Active development"}
              </div>
            </section>

            {/* Exposed Contracts */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>
                  Exposed Contracts ({selectedNode.exposedContracts.length})
                </span>
              </h3>
              {selectedNode.exposedContracts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#2F2F2F] p-3 text-xs text-[#737373]">
                  No exposed contracts published yet. Agents publish contracts live
                  via <code className="font-mono text-[#25F4EE]">baton_publish_update</code>.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {selectedNode.exposedContracts.map((contract, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-[#0d1919] border border-[#25F4EE]/30 px-3 py-2 text-[11.5px] font-mono text-[#d6ffff]"
                    >
                      {renderInlineCode(contract)}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Living ADRs */}
            <section className="space-y-2.5">
              <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>Living ADRs ({selectedNode.adrs.length})</span>
              </h3>
              <div className="space-y-2">
                {sortedAdrs.map((adr) => (
                  <div
                    key={adr.id}
                    className={`rounded-xl border p-3.5 ${
                      adr.status === "superseded"
                        ? "bg-[#151515] border-[#262626] opacity-65"
                        : "bg-[#1C1C1C] border-[#2F2F2F]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h4
                        className={`text-xs font-bold leading-snug ${
                          adr.status === "superseded"
                            ? "line-through text-[#A3A3A3]"
                            : "text-white"
                        }`}
                      >
                        {adr.title}
                      </h4>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#0D0D0D] border border-[#2F2F2F] text-[#25F4EE] shrink-0">
                        v{adr.version}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#e5e5e5] leading-relaxed mb-1">
                      {renderInlineCode(adr.decision)}
                    </p>
                    <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                      <span className="text-[#737373] font-mono">Why: </span>
                      {adr.rationale}
                    </p>
                  </div>
                ))}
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
                  className="rounded-xl bg-[#181818] border border-[#25F4EE]/40 p-3 space-y-2"
                >
                  <input
                    type="text"
                    required
                    value={deadEndApproach}
                    onChange={(e) => setDeadEndApproach(e.target.value)}
                    placeholder="Rejected approach (e.g. Synchronous analytics HTTP call)"
                    className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#25F4EE]"
                  />
                  <textarea
                    rows={2}
                    required
                    value={deadEndReason}
                    onChange={(e) => setDeadEndReason(e.target.value)}
                    placeholder="Why it failed / evidence..."
                    className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] p-2 text-xs text-white focus:outline-none focus:border-[#25F4EE] resize-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddDeadEnd(false)}
                      className="px-2.5 py-1 rounded text-xs text-[#A3A3A3] hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingDeadEnd}
                      className="px-3 py-1 rounded-md bg-[#25F4EE] text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {savingDeadEnd ? "Saving..." : "Save Guardrail"}
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {selectedNode.ruledOut.map((ro) => (
                  <div
                    key={ro.id}
                    className="rounded-xl bg-[#191113] border border-[#FE2C55]/30 p-3"
                  >
                    <div className="text-xs font-semibold text-[#fecdd3] mb-0.5">
                      ✕ {ro.approach}
                    </div>
                    <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                      {ro.reasonRejected}{" "}
                      <span className="font-mono text-[#737373]">
                        — {ro.author}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        {/* TAB 2: PEER COMMS */}
        {activeTab === "comms" && (
          <div className="space-y-4">
            {/* Quick Ask Peer Form */}
            <form
              onSubmit={handleInlineAsk}
              className="rounded-xl bg-[#16101e] border border-[#A855F7]/40 p-3.5 space-y-2.5"
            >
              <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#D8B4FE] flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-[#A855F7]" />
                <span>Ask Another Parallel Pod (baton_ask_peer)</span>
              </div>
              <select
                value={askTargetId}
                onChange={(e) => setAskTargetId(e.target.value)}
                className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#A855F7]"
              >
                {allNodes
                  .filter((n) => n.id !== selectedNode.id)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      To: {n.name} ({n.humanOwner} + {n.activeAgent})
                    </option>
                  ))}
                <option value="all">Broadcast to All Parallel Pods</option>
              </select>
              <input
                type="text"
                value={askSubject}
                onChange={(e) => setAskSubject(e.target.value)}
                placeholder="Question subject..."
                className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#A855F7]"
              />
              <textarea
                rows={2}
                value={askBody}
                onChange={(e) => setAskBody(e.target.value)}
                placeholder="Ask for exact field names, endpoint behavior, or schema..."
                className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] p-2 text-xs text-white focus:outline-none focus:border-[#A855F7] resize-none"
              />
              <button
                type="submit"
                disabled={sendingAsk || !askSubject.trim() || !askBody.trim()}
                className="w-full py-1.5 rounded-lg bg-[#A855F7] hover:bg-[#b770fa] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
              >
                {sendingAsk ? "Sending..." : "Send Peer Question"}
              </button>
            </form>

            {/* Related Threads */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                Live Threads for {selectedNode.name} ({relatedMessages.length})
              </div>
              {relatedMessages.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#2F2F2F] p-5 text-center text-xs text-[#737373]">
                  No cross-pod messages involving this pod yet.
                </div>
              ) : (
                relatedMessages.map((msg) => {
                  const isOpenForMe =
                    msg.status === "open" && msg.toNodeId === selectedNode.id;
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        msg.status === "open"
                          ? "bg-[#181121] border-[#A855F7]/50"
                          : msg.kind === "rule_broadcast"
                            ? "bg-[#1a150b] border-[#F59E0B]/40"
                            : "bg-[#181818] border-[#2A2A2A]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                        <span
                          className={
                            msg.status === "open"
                              ? "text-[#D8B4FE] font-bold"
                              : msg.kind === "rule_broadcast"
                                ? "text-[#F59E0B] font-bold"
                                : "text-[#25F4EE] font-bold"
                          }
                        >
                          {msg.fromNodeId} <ArrowRight className="w-2.5 h-2.5 inline" />{" "}
                          {msg.toNodeId}
                        </span>
                        <span className="uppercase text-[#A3A3A3]">
                          {msg.status}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-white">
                        {msg.subject}
                      </div>
                      <p className="text-[11.5px] text-[#C7C7C7] leading-relaxed">
                        {msg.body}
                      </p>

                      {msg.reply && (
                        <div className="rounded-lg bg-[#0d1a1a] border border-[#25F4EE]/35 p-2.5 text-[11.5px] text-[#e0ffff]">
                          <div className="text-[10px] font-mono text-[#25F4EE] mb-0.5">
                            {msg.repliedBy || "Peer Agent (MCP)"}
                          </div>
                          {msg.reply}
                        </div>
                      )}

                      {isOpenForMe && (
                        <div className="pt-2 border-t border-[#A855F7]/25 space-y-1.5">
                          <textarea
                            rows={2}
                            value={replyDrafts[msg.id] || ""}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [msg.id]: e.target.value,
                              }))
                            }
                            placeholder={`Reply from ${selectedNode.name}...`}
                            className="w-full rounded-lg bg-[#0A0A0A] border border-[#333333] p-2 text-xs text-white focus:outline-none focus:border-[#25F4EE] resize-none"
                          />
                          <button
                            type="button"
                            disabled={
                              replyingId === msg.id ||
                              !(replyDrafts[msg.id] || "").trim()
                            }
                            onClick={() => void handleInlineReply(msg)}
                            className="px-3 py-1 rounded-md bg-[#25F4EE] text-black text-[11px] font-bold cursor-pointer disabled:opacity-45"
                          >
                            {replyingId === msg.id ? "Sending..." : "Reply & Unblock"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: DUAL-MODE HANDOFF COMPILER */}
        {activeTab === "handoff" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center bg-[#0A0A0A] border border-[#2F2F2F] rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setHandoffSubTab("human")}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    handoffSubTab === "human"
                      ? "bg-[#222222] text-white"
                      : "text-[#A3A3A3] hover:text-white"
                  }`}
                >
                  Human Brief (&lt;30s)
                </button>
                <button
                  type="button"
                  onClick={() => setHandoffSubTab("agent")}
                  className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                    handoffSubTab === "agent"
                      ? "bg-[#222222] text-white"
                      : "text-[#A3A3A3] hover:text-white"
                  }`}
                >
                  Agent Payload
                </button>
              </div>

              <button
                type="button"
                disabled={handoffSlot.status === "loading"}
                onClick={() => void onCompileHandoff(selectedNode.id, true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1c1c1c] hover:bg-[#262626] border border-[#2F2F2F] text-[11px] font-mono text-[#25F4EE] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${handoffSlot.status === "loading" ? "animate-spin" : ""}`}
                />
                <span>Recompile</span>
              </button>
            </div>

            {handoffSlot.status === "loading" && !currentHandoff && (
              <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-8 flex flex-col items-center gap-2 text-xs text-[#A3A3A3]">
                <Loader2 className="w-5 h-5 text-[#25F4EE] animate-spin" />
                <span>Compiling live Dual-Mode Handoff...</span>
              </div>
            )}

            {handoffSlot.status === "error" && (
              <div className="rounded-xl bg-[#220e13] border border-[#FE2C55]/60 p-4 space-y-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[#FE2C55]">
                  <AlertTriangle className="w-4 h-4" />
                  <span>Handoff Compilation Blocked</span>
                </div>
                <p className="text-[#fecdd3] leading-relaxed">
                  {handoffSlot.error}
                </p>
                {executionMode === "live" && (
                  <button
                    type="button"
                    onClick={onSwitchToReplay}
                    className="px-3 py-1.5 rounded-lg bg-[#F59E0B] text-black font-bold text-xs cursor-pointer"
                  >
                    Switch to Recorded Run & Compile
                  </button>
                )}
              </div>
            )}

            {currentHandoff && handoffSubTab === "human" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[10.5px] font-mono text-[#A3A3A3]">
                  <span className="px-2 py-0.5 rounded bg-[#181818] border border-[#2F2F2F] text-[#25F4EE]">
                    {currentHandoff.traceLabel || currentHandoff.executionMode}
                  </span>
                  <span>PM Rules v{currentHandoff.contextVersion}</span>
                </div>

                <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5">
                  <div className="text-[10px] font-mono uppercase text-[#25F4EE] mb-1">
                    1. Current Goal
                  </div>
                  <p className="text-xs text-white leading-relaxed">
                    {currentHandoff.humanBrief.currentGoal}
                  </p>
                </div>

                <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5">
                  <div className="text-[10px] font-mono uppercase text-[#25F4EE] mb-1.5">
                    2. Locked Contracts & Decisions
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#E5E5E5]">
                    {currentHandoff.humanBrief.whatIsLocked.map((item, i) => (
                      <li key={i} className="leading-relaxed">
                        • {renderInlineCode(item)}
                      </li>
                    ))}
                  </ul>
                </div>

                {currentHandoff.humanBrief.activeBlockers.length > 0 && (
                  <div className="rounded-xl bg-[#1b1124] border border-[#A855F7]/45 p-3.5">
                    <div className="text-[10px] font-mono uppercase text-[#D8B4FE] mb-1.5">
                      3. Open Peer Q&As / Rule Sync Items
                    </div>
                    <ul className="space-y-1.5 text-xs text-[#F3E8FF]">
                      {currentHandoff.humanBrief.activeBlockers.map((b, i) => (
                        <li key={i} className="leading-relaxed">
                          • {renderInlineCode(b)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-xl bg-[#1a1012] border border-[#FE2C55]/40 p-3.5">
                  <div className="text-[10px] font-mono uppercase text-[#FE2C55] mb-1.5">
                    DO NOT REPEAT (Ruled-Out Dead Ends)
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#fecdd3]">
                    {currentHandoff.humanBrief.doNotRepeat.map((d, i) => (
                      <li key={i} className="leading-relaxed">
                        ✕ {d}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl bg-[#0e1b1b] border border-[#25F4EE]/45 p-3.5">
                  <div className="text-[10px] font-mono uppercase text-[#25F4EE] mb-1 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    <span>Immediate Next Step</span>
                  </div>
                  <p className="text-xs text-white font-medium leading-relaxed">
                    {renderInlineCode(currentHandoff.humanBrief.immediateNextStep)}
                  </p>
                </div>
              </div>
            )}

            {currentHandoff && handoffSubTab === "agent" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-[#A3A3A3] flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-[#25F4EE]" />
                    <span>Autonomous Agent Takeover Prompt</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyAgentPayload}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#25F4EE] text-black text-[11px] font-bold cursor-pointer"
                    >
                      {copiedPayload ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Payload</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadAgentPayload}
                      title="Download Markdown"
                      aria-label="Download handoff markdown"
                      className="p-1.5 rounded-md bg-[#1e1e1e] hover:bg-[#2a2a2a] border border-[#2F2F2F] text-[#A3A3A3] hover:text-white cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <pre className="rounded-xl bg-[#090909] border border-[#2F2F2F] p-3.5 text-[11px] font-mono text-[#d8f3f3] whitespace-pre-wrap leading-relaxed overflow-x-auto max-h-[52vh]">
                  {currentHandoff.agentPayload.systemPromptMarkdown}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
