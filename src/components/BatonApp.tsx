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
import { MermaidView } from "./MermaidView";
import { ActivityLedgerView } from "./ActivityLedgerView";
import { InjectRequirementModal } from "./InjectRequirementModal";
import { CliQuickstartModal } from "./CliQuickstartModal";

interface ToastMessage {
  id: number;
  tone: "cyan" | "red" | "amber";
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
  const [injectModalOpen, setInjectModalOpen] = useState(false);
  const [cliModalOpen, setCliModalOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [handoffSlots, setHandoffSlots] = useState<Record<string, HandoffSlot>>(
    {}
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const knownNodeIdsRef = useRef<Set<string>>(new Set());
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

  // Global Escape key handler for modals and slide-over drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (injectModalOpen) {
        setInjectModalOpen(false);
      } else if (cliModalOpen) {
        setCliModalOpen(false);
      } else if (selectedNodeId) {
        setSelectedNodeId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [injectModalOpen, cliModalOpen, selectedNodeId]);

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
    async (detectNewCliNodes = false) => {
      if (detectNewCliNodes && pollInFlightRef.current) return;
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
          setExecutionMode(data.llmStatus.configured ? "live" : "replay");

          if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            const deepNode = params.get("node");
            if (deepNode && data.nodes.some((n) => n.id === deepNode)) {
              setSelectedNodeId(deepNode);
              setDrawerTab("overview");
            }
          }
        } else if (detectNewCliNodes) {
          const newlyAddedCli = data.nodes.filter(
            (n) =>
              n.dataSource === "real_cli" && !knownNodeIdsRef.current.has(n.id)
          );
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
          if (newlyAddedCli.length > 0) {
            const first = newlyAddedCli[0];
            showToast(
              first.status === "paused" ? "red" : "cyan",
              `CLI Onboarded: ${first.name}`,
              first.status === "paused"
                ? "Conflict detected against global constraints — agent auto-paused."
                : "Materialized on canvas & wrote .baton/CURRENT_CONTEXT.md."
            );
          }
        } else {
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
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

  const handleInspectFromLedger = useCallback((nodeId: string) => {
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
          "Set OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in .env.local, or switch back to Recorded Real Run."
        );
      } else {
        showToast(
          "cyan",
          mode === "live"
            ? `Switched to LIVE API (${state?.llmStatus.provider}/${state?.llmStatus.model})`
            : "Switched to RECORDED REAL RUN Mode",
          mode === "replay"
            ? "Replays pre-captured real traces from /data/recorded-run.json with explicit provenance badges."
            : "Calls configured LLM provider in real time with strict JSON schemas."
        );
      }
    },
    [invalidateHandoffSlots, state, showToast]
  );

  const handleInjectRequirement = useCallback(
    async (rule: string, severity: "hard" | "soft") => {
      const res = await fetch("/api/conflict/inject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rule, severity, mode: executionMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Blast-radius analysis failed.");
      }

      invalidateHandoffSlots();
      await fetchState(false);
      setActiveView("graph");

      const affectedCount = (data.affectedNodeIds || []).length;
      const pausedCount = Number(data.pausedCount || 0);

      if (affectedCount === 0) {
        showToast(
          "cyan",
          `Constraint added (v${data.contextVersion}) — 0 ADR conflicts`,
          "All active services already comply; no agents were paused."
        );
      } else if (pausedCount > 0) {
        showToast(
          "red",
          `Blast Radius: ${pausedCount} service(s) auto-paused`,
          `${data.traceLabel || ""} — Click any red node to review conflict & approve re-alignment.`.trim()
        );
      } else {
        showToast(
          "amber",
          `Soft Constraint: ${affectedCount} service(s) flagged`,
          `${data.traceLabel || ""} — Agents remain running; click any amber node to review advisory conflict.`.trim()
        );
      }
    },
    [executionMode, fetchState, invalidateHandoffSlots, showToast]
  );

  const handleReconcileAdr = useCallback(
    async (
      nodeId: string,
      adrId: string,
      approve: boolean,
      customResolution?: string
    ) => {
      const res = await fetch("/api/conflict/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId, adrId, approve, customResolution }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Reconciliation failed", data.error);
        return;
      }

      invalidateHandoffSlots(nodeId);
      await fetchState(false);

      showToast(
        approve ? "cyan" : "amber",
        approve
          ? `Re-alignment Approved — ${data.updatedNode.name} Resumed`
          : `Proposal Held — ${data.updatedNode.name} Awaiting Edit`,
        approve
          ? "Old ADR superseded, new version promoted, Mermaid architecture updated."
          : "Edit the proposed resolution directly inside the ADR card before approving."
      );
    },
    [fetchState, showToast]
  );

  const handleApprovePendingNode = useCallback(
    async (nodeId: string) => {
      const res = await fetch("/api/node/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Approval failed", data.error);
        return;
      }
      await fetchState(false);
      showToast(
        "cyan",
        `${data.updatedNode.name} Synced`,
        "Node promoted from Pending Review into live synced topology."
      );
    },
    [fetchState, showToast]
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
      await fetchState(false);
      showToast(
        "cyan",
        "Dead End Recorded",
        "Will automatically appear in DO NOT REPEAT guardrails for future handoffs."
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

        // Discard stale responses if a newer request or mode switch occurred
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
            : "Reset to Seeded Baseline",
          profile === "empty"
            ? "Run `npm run join -- ./path/to/repo` to populate with live repositories."
            : "Restored 5-service PulseCommerce Core architecture at Context v4."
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
          INITIALIZING BATON ORCHESTRATOR BRAIN...
        </div>
      </div>
    );
  }

  const conflictCount = state.nodes.filter(
    (n) => n.status === "paused" || n.status === "conflict"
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
        conflictCount={conflictCount}
        eventCount={state.recentEvents.length}
        onOpenInjectModal={() => setInjectModalOpen(true)}
        onOpenCliModal={() => setCliModalOpen(true)}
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
            Switch to Recorded Real Run
          </button>
        </div>
      )}

      <main className="flex-1 relative min-h-0 overflow-hidden">
        {activeView === "graph" && (
          <DynamicGraphView
            globalContext={state.globalContext}
            domainNodes={state.nodes}
            graphEdges={state.edges}
            selectedNodeId={selectedNodeId}
            onSelectNode={handleSelectNode}
            onResetToSeeded={() => void handleResetWorkspace("real_repos")}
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
            onInspectNode={handleInspectFromLedger}
          />
        )}

        <NodeContextDrawer
          selectedId={selectedNodeId}
          activeTab={drawerTab}
          onChangeTab={setDrawerTab}
          onClose={() => setSelectedNodeId(null)}
          globalContext={state.globalContext}
          allNodes={state.nodes}
          executionMode={executionMode}
          onSwitchToReplay={() => handleChangeMode("replay")}
          onSelectNode={handleSelectNode}
          onOpenInjectModal={() => setInjectModalOpen(true)}
          onReconcileAdr={handleReconcileAdr}
          onApprovePendingNode={handleApprovePendingNode}
          onAddRuledOut={handleAddRuledOut}
          onCompileHandoff={handleCompileHandoff}
          handoffSlots={handoffSlots}
        />
      </main>

      <InjectRequirementModal
        open={injectModalOpen}
        onClose={() => setInjectModalOpen(false)}
        executionMode={executionMode}
        llmStatus={state.llmStatus}
        onSwitchToReplay={() => handleChangeMode("replay")}
        onInject={handleInjectRequirement}
      />

      <CliQuickstartModal
        open={cliModalOpen}
        onClose={() => setCliModalOpen(false)}
      />

      {toast && (
        <div
          className={`fixed bottom-16 left-4 z-50 max-w-sm rounded-xl border px-4 py-3 shadow-2xl backdrop-blur-md flex items-start gap-2.5 ${
            toast.tone === "red"
              ? "bg-[#220e13]/95 border-[#FE2C55]/70 text-white"
              : toast.tone === "amber"
                ? "bg-[#221a09]/95 border-[#F59E0B]/70 text-white"
                : "bg-[#101c1c]/95 border-[#25F4EE]/60 text-white"
          }`}
        >
          {toast.tone === "red" ? (
            <AlertTriangle className="w-4 h-4 text-[#FE2C55] shrink-0 mt-0.5" />
          ) : toast.tone === "amber" ? (
            <Info className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-0.5" />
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
