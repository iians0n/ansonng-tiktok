"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import type {
  ExecutionMode,
  HandoffPackage,
  WorkspaceStateResponse,
} from "@/lib/types";
import { TopCommandBar, type ActiveView } from "./TopCommandBar";
import { DynamicGraphView } from "./graph/DynamicGraphView";
import {
  NodeContextDrawer,
  type DrawerTab,
  type HandoffSlot,
} from "./NodeContextDrawer";
import { AgentRelayView } from "./AgentRelayView";
import { MermaidView } from "./MermaidView";
import { ActivityLedgerView } from "./ActivityLedgerView";
import { PmAdminRulesModal } from "./PmAdminRulesModal";
import { CliQuickstartModal } from "./CliQuickstartModal";

interface ToastMessage {
  id: number;
  tone: "cyan" | "purple" | "amber" | "red";
  title: string;
  detail?: string;
}

export function BatonApp() {
  const [state, setState] = useState<WorkspaceStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState<ActiveView>("graph");
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("replay");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("overview");
  const [pmRulesModalOpen, setPmRulesModalOpen] = useState(false);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [handoffSlots, setHandoffSlots] = useState<Record<string, HandoffSlot>>(
    {}
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const knownNodeIdsRef = useRef<Set<string>>(new Set());
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const lastStateFingerprintRef = useRef<string>("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffReqIdRef = useRef<Record<string, number>>({});

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pmRulesModalOpen) {
        setPmRulesModalOpen(false);
      } else if (mcpModalOpen) {
        setMcpModalOpen(false);
      } else if (selectedNodeId) {
        setSelectedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pmRulesModalOpen, mcpModalOpen, selectedNodeId]);

  const showToast = useCallback(
    (tone: ToastMessage["tone"], title: string, detail?: string) => {
      const id = Date.now();
      setToast({ id, tone, title, detail });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev));
      }, 5500);
    },
    []
  );

  const fetchState = useCallback(
    async (detectLiveChanges = false) => {
      if (detectLiveChanges && pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        if (!res.ok) return;
        const rawText = await res.text();
        if (
          initializedRef.current &&
          rawText === lastStateFingerprintRef.current
        ) {
          return;
        }
        lastStateFingerprintRef.current = rawText;
        const data = JSON.parse(rawText) as WorkspaceStateResponse;

        if (!initializedRef.current) {
          initializedRef.current = true;
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
          knownMessageIdsRef.current = new Set(data.messages.map((m) => m.id));
          setExecutionMode(data.llmStatus.configured ? "live" : "replay");

          if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            const deepNode = params.get("node");
            if (deepNode && data.nodes.some((n) => n.id === deepNode)) {
              setSelectedNodeId(deepNode);
              setDrawerTab("overview");
            }
          }
        } else if (detectLiveChanges) {
          const newPods = data.nodes.filter(
            (n) => !knownNodeIdsRef.current.has(n.id)
          );
          const newQuestions = data.messages.filter(
            (m) => m.status === "open" && !knownMessageIdsRef.current.has(m.id)
          );
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
          knownMessageIdsRef.current = new Set(data.messages.map((m) => m.id));

          if (newPods.length > 0) {
            showToast(
              "cyan",
              `New MCP Pod Connected: ${newPods[0].name}`,
              `${newPods[0].humanOwner} + ${newPods[0].activeAgent} wired autonomously via baton init.`
            );
          } else if (newQuestions.length > 0) {
            showToast(
              "purple",
              `Live Peer Question: ${newQuestions[0].subject}`,
              `${newQuestions[0].fromPodLabel} → ${newQuestions[0].toPodLabel}`
            );
          }
        } else {
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
          knownMessageIdsRef.current = new Set(data.messages.map((m) => m.id));
        }

        setState(data);
      } catch {
        // silent retry on next poll
      } finally {
        pollInFlightRef.current = false;
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void fetchState(false);

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchState(true);
    }, 2000);

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void fetchState(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [fetchState]);

  const handleSelectNode = useCallback(
    (nodeId: string, initialTab: DrawerTab = "overview") => {
      setSelectedNodeId(nodeId);
      setDrawerTab(initialTab);
    },
    []
  );

  const handleInspectFromSubView = useCallback((nodeId: string) => {
    setActiveView("graph");
    setSelectedNodeId(nodeId);
    setDrawerTab("overview");
  }, []);

  const invalidateHandoffSlots = useCallback((nodeId?: string) => {
    if (nodeId) {
      handoffReqIdRef.current[nodeId] =
        (handoffReqIdRef.current[nodeId] || 0) + 1;
      setHandoffSlots((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });
    } else {
      for (const k of Object.keys(handoffReqIdRef.current)) {
        handoffReqIdRef.current[k] = (handoffReqIdRef.current[k] || 0) + 1;
      }
      setHandoffSlots({});
    }
  }, []);

  const handleChangeMode = useCallback(
    (mode: ExecutionMode) => {
      setExecutionMode(mode);
      invalidateHandoffSlots();
      if (mode === "live" && state && !state.llmStatus.configured) {
        showToast(
          "amber",
          "Live API Mode Selected (No Key Detected)",
          "Set OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in .env.local, or switch back to Recorded Run."
        );
      } else {
        showToast(
          "cyan",
          mode === "live"
            ? `Switched to LIVE API (${state?.llmStatus.provider}/${state?.llmStatus.model})`
            : "Switched to RECORDED RUN Mode",
          mode === "replay"
            ? "Compiles handoffs deterministically offline with explicit provenance labels."
            : "Calls configured LLM provider in real time with strict JSON schemas."
        );
      }
    },
    [invalidateHandoffSlots, state, showToast]
  );

  // PM / Admin Rules Mutations
  const mutatePmRules = useCallback(
    async (payload: Record<string, unknown>, successTitle: string) => {
      const res = await fetch("/api/admin/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update PM rules.");
      }
      invalidateHandoffSlots();
      lastStateFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "amber",
        `${successTitle} → Broadcast Rules v${data.globalContext.contextVersion}`,
        `All ${data.nodes.length} parallel pod(s) will auto-ACK v${data.globalContext.contextVersion} on their next MCP sync.`
      );
    },
    [fetchState, invalidateHandoffSlots, showToast]
  );

  const handleAddPmRule = useCallback(
    async (rule: string, severity: "hard" | "soft", adminName: string) => {
      await mutatePmRules(
        { action: "add", rule, severity, adminName },
        "PM Rule Added"
      );
    },
    [mutatePmRules]
  );

  const handleUpdatePmRule = useCallback(
    async (
      ruleId: string,
      rule: string,
      severity: "hard" | "soft",
      adminName: string
    ) => {
      await mutatePmRules(
        { action: "update", ruleId, rule, severity, adminName },
        "PM Rule Updated"
      );
    },
    [mutatePmRules]
  );

  const handleDeletePmRule = useCallback(
    async (ruleId: string, adminName: string) => {
      await mutatePmRules(
        { action: "delete", ruleId, adminName },
        "PM Rule Retired"
      );
    },
    [mutatePmRules]
  );

  // Autonomous MCP Sync Simulation (triggers the exact same /api/mcp/sync route MCP agents call)
  const handleSimulateMcpSync = useCallback(
    async (nodeId: string) => {
      const res = await fetch("/api/mcp/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "MCP Sync Failed", data.error);
        return;
      }
      invalidateHandoffSlots(nodeId);
      lastStateFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "cyan",
        `${data.node.name} Synced via MCP (ACK v${data.syncedRuleVersion})`,
        `Pulled latest PM Rules & ${data.inboxMessages.length} open peer inbox question(s).`
      );
    },
    [fetchState, invalidateHandoffSlots, showToast]
  );

  const handleSyncAllPodsViaMcp = useCallback(async () => {
    if (!state) return;
    const pending = state.nodes.filter(
      (n) =>
        n.status === "rule_update" ||
        n.ackedContextVersion < state.globalContext.contextVersion
    );
    for (const pod of pending) {
      await fetch("/api/mcp/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: pod.id }),
      });
    }
    invalidateHandoffSlots();
    lastStateFingerprintRef.current = "";
    await fetchState(false);
    showToast(
      "cyan",
      `All ${pending.length} Pod(s) Auto-ACKed PM Rules v${state.globalContext.contextVersion}`,
      "Every connected coding agent is now operating on the updated Brain rules."
    );
  }, [fetchState, invalidateHandoffSlots, showToast, state]);

  // Peer Agent Comms (same endpoints MCP baton_ask_peer & baton_reply_peer call)
  const handleAskPeer = useCallback(
    async (
      fromNodeId: string,
      toNodeId: string,
      subject: string,
      body: string
    ) => {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromNodeId, toNodeId, subject, body }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Failed to send peer question", data.error);
        return;
      }
      lastStateFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "purple",
        `Peer Question Sent: ${data.message.subject}`,
        `${data.message.fromPodLabel} → ${data.message.toPodLabel}`
      );
    },
    [fetchState, showToast]
  );

  const handleReplyPeer = useCallback(
    async (
      messageId: string,
      reply: string,
      repliedBy?: string,
      exposedContract?: string
    ) => {
      const res = await fetch(
        `/api/messages/${encodeURIComponent(messageId)}/reply`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reply, repliedBy, exposedContract }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Reply failed", data.error);
        return;
      }
      invalidateHandoffSlots();
      lastStateFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "cyan",
        "Peer Question Answered Live",
        `Asking pod (${data.message.fromNodeId}) will pull this verified answer on its next MCP sync.`
      );
    },
    [fetchState, invalidateHandoffSlots, showToast]
  );

  const handleAddRuledOut = useCallback(
    async (nodeId: string, approach: string, reasonRejected: string) => {
      const res = await fetch("/api/node/ruled-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId, approach, reasonRejected }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Failed to save dead end", data.error);
        return;
      }
      invalidateHandoffSlots(nodeId);
      lastStateFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "cyan",
        "Dead End Recorded",
        "Will automatically appear in DO NOT REPEAT guardrails for all MCP agents & handoffs."
      );
    },
    [fetchState, invalidateHandoffSlots, showToast]
  );

  const handleCompileHandoff = useCallback(
    async (nodeId: string, force = false): Promise<HandoffPackage | null> => {
      const reqId = (handoffReqIdRef.current[nodeId] || 0) + 1;
      handoffReqIdRef.current[nodeId] = reqId;

      setHandoffSlots((prev) => ({
        ...prev,
        [nodeId]: { status: "loading", pkg: prev[nodeId]?.pkg },
      }));

      try {
        const res = await fetch("/api/handoff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nodeId, mode: executionMode, force }),
        });
        const data = await res.json();

        if (handoffReqIdRef.current[nodeId] !== reqId) return null;

        if (!res.ok) {
          const errMsg = data.error || "Check execution mode.";
          setHandoffSlots((prev) => ({
            ...prev,
            [nodeId]: { status: "error", error: errMsg },
          }));
          showToast("red", "Handoff Compilation Failed", errMsg);
          return null;
        }

        const pkg = data as HandoffPackage;
        setHandoffSlots((prev) => ({
          ...prev,
          [nodeId]: { status: "ready", pkg },
        }));
        await fetchState(false);
        return pkg;
      } catch (err) {
        if (handoffReqIdRef.current[nodeId] !== reqId) return null;
        const errMsg =
          err instanceof Error ? err.message : "Network error compiling handoff.";
        setHandoffSlots((prev) => ({
          ...prev,
          [nodeId]: { status: "error", error: errMsg },
        }));
        showToast("red", "Handoff Compilation Failed", errMsg);
        return null;
      }
    },
    [executionMode, fetchState, showToast]
  );

  const handleResetWorkspace = useCallback(
    async (profile: "real_repos" | "empty") => {
      setIsResetting(true);
      try {
        const res = await fetch("/api/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seedProfile: profile }),
        });
        if (!res.ok) return;
        setSelectedNodeId(null);
        invalidateHandoffSlots();
        lastStateFingerprintRef.current = "";
        await fetchState(false);
        showToast(
          "cyan",
          profile === "empty"
            ? "Reset to Clean Slate"
            : "Reset to 5-Pod Parallel Baseline",
          profile === "empty"
            ? "Run `baton init .` in any repo to wire autonomous MCP."
            : "Restored 5 parallel Human+Agent pods, PM Rules v4, and live peer Q&A relay."
        );
      } finally {
        setIsResetting(false);
      }
    },
    [fetchState, invalidateHandoffSlots, showToast]
  );

  if (loading || !state) {
    return (
      <div className="h-screen w-screen bg-[#010101] flex flex-col items-center justify-center gap-3 text-white">
        <Loader2 className="w-7 h-7 text-[#25F4EE] animate-spin" />
        <div className="text-xs font-mono tracking-wider text-[#A3A3A3]">
          INITIALIZING BATON MCP ORCHESTRATOR BRAIN...
        </div>
      </div>
    );
  }

  const openQuestionCount = state.messages.filter(
    (m) => m.status === "open"
  ).length;
  const pendingRuleCount = state.nodes.filter(
    (n) =>
      n.status === "rule_update" ||
      n.ackedContextVersion < state.globalContext.contextVersion
  ).length;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#010101] text-white overflow-hidden">
      <TopCommandBar
        globalContext={state.globalContext}
        activeView={activeView}
        onChangeView={setActiveView}
        executionMode={executionMode}
        onChangeMode={handleChangeMode}
        llmStatus={state.llmStatus}
        openQuestionCount={openQuestionCount}
        pendingRuleCount={pendingRuleCount}
        eventCount={state.recentEvents.length}
        onOpenPmRulesModal={() => setPmRulesModalOpen(true)}
        onOpenMcpModal={() => setMcpModalOpen(true)}
        onResetWorkspace={handleResetWorkspace}
        isResetting={isResetting}
      />

      {executionMode === "live" && !state.llmStatus.configured && (
        <div className="bg-[#241b09] border-b border-[#F59E0B]/40 px-4 py-1.5 flex items-center justify-between gap-3 text-[11.5px] z-20 shrink-0">
          <div className="flex items-center gap-2 text-[#fde68a]">
            <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
            <span>
              <strong>LIVE API mode requires an API key:</strong> set{" "}
              <code className="font-mono">OPENAI_API_KEY</code>,{" "}
              <code className="font-mono">GEMINI_API_KEY</code>, or{" "}
              <code className="font-mono">ANTHROPIC_API_KEY</code> in{" "}
              <code className="font-mono">.env.local</code>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleChangeMode("replay")}
            className="px-2.5 py-0.5 rounded bg-[#F59E0B] text-black font-bold text-[11px] shrink-0 cursor-pointer"
          >
            Switch to Recorded Run
          </button>
        </div>
      )}

      <main className="flex-1 relative min-h-0 overflow-hidden">
        {activeView === "graph" && (
          <DynamicGraphView
            globalContext={state.globalContext}
            domainNodes={state.nodes}
            graphEdges={state.edges}
            messages={state.messages}
            selectedNodeId={selectedNodeId}
            onSelectNode={handleSelectNode}
            onOpenRelay={() => setActiveView("relay")}
            onSyncAllPodsViaMcp={handleSyncAllPodsViaMcp}
            onResetToSeeded={() => void handleResetWorkspace("real_repos")}
          />
        )}

        {activeView === "relay" && (
          <AgentRelayView
            nodes={state.nodes}
            messages={state.messages}
            onAskPeer={handleAskPeer}
            onReplyPeer={handleReplyPeer}
            onInspectNode={handleInspectFromSubView}
          />
        )}

        {activeView === "mermaid" && (
          <MermaidView
            diagram={state.mermaidDiagram}
            contextVersion={state.globalContext.contextVersion}
          />
        )}

        {activeView === "ledger" && (
          <ActivityLedgerView
            events={state.recentEvents}
            nodes={state.nodes}
            onInspectNode={handleInspectFromSubView}
          />
        )}

        <NodeContextDrawer
          selectedId={selectedNodeId}
          activeTab={drawerTab}
          onChangeTab={setDrawerTab}
          onClose={() => setSelectedNodeId(null)}
          globalContext={state.globalContext}
          allNodes={state.nodes}
          messages={state.messages}
          executionMode={executionMode}
          onSwitchToReplay={() => handleChangeMode("replay")}
          onSelectNode={handleSelectNode}
          onOpenPmRulesModal={() => setPmRulesModalOpen(true)}
          onSimulateMcpSync={handleSimulateMcpSync}
          onAskPeer={handleAskPeer}
          onReplyPeer={handleReplyPeer}
          onAddRuledOut={handleAddRuledOut}
          onCompileHandoff={handleCompileHandoff}
          handoffSlots={handoffSlots}
        />
      </main>

      <PmAdminRulesModal
        open={pmRulesModalOpen}
        onClose={() => setPmRulesModalOpen(false)}
        globalContext={state.globalContext}
        totalPods={state.nodes.length}
        onAddRule={handleAddPmRule}
        onUpdateRule={handleUpdatePmRule}
        onDeleteRule={handleDeletePmRule}
      />

      <CliQuickstartModal
        open={mcpModalOpen}
        onClose={() => setMcpModalOpen(false)}
      />

      {toast && (
        <div
          className={`fixed bottom-3 left-3 z-50 max-w-xs rounded-xl border px-3.5 py-2.5 shadow-2xl backdrop-blur-md flex items-start gap-2 ${
            toast.tone === "red"
              ? "bg-[#220e13]/95 border-[#FE2C55]/70 text-white"
              : toast.tone === "amber"
                ? "bg-[#221a09]/95 border-[#F59E0B]/70 text-white"
                : toast.tone === "purple"
                  ? "bg-[#1a1026]/95 border-[#A855F7]/70 text-white"
                  : "bg-[#101c1c]/95 border-[#25F4EE]/60 text-white"
          }`}
        >
          {toast.tone === "red" ? (
            <AlertTriangle className="w-4 h-4 text-[#FE2C55] shrink-0 mt-0.5" />
          ) : toast.tone === "amber" ? (
            <Info className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                toast.tone === "purple" ? "text-[#C084FC]" : "text-[#25F4EE]"
              }`}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold leading-snug">{toast.title}</div>
            {toast.detail && (
              <div className="text-[11px] text-[#d4d4d4] mt-0.5 leading-relaxed">
                {toast.detail}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-[#A3A3A3] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
