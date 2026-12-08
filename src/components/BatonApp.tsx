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
import { NodeContextDrawer, type DrawerTab } from "./NodeContextDrawer";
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
  const [handoffByNode, setHandoffByNode] = useState<
    Record<string, HandoffPackage>
  >({});
  const [isCompilingHandoff, setIsCompilingHandoff] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const knownNodeIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  const showToast = useCallback(
    (tone: ToastMessage["tone"], title: string, detail?: string) => {
      const id = Date.now();
      setToast({ id, tone, title, detail });
      setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev));
      }, 5500);
    },
    []
  );

  const fetchState = useCallback(
    async (detectNewCliNodes = false) => {
      try {
        const res = await fetch("/api/state", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as WorkspaceStateResponse;

        if (!initializedRef.current) {
          initializedRef.current = true;
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
          if (data.llmStatus.configured) {
            setExecutionMode("live");
          } else {
            setExecutionMode("replay");
          }

          // Check URL ?node=<id> deep-link from CLI terminal output
          if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            const deepNode = params.get("node");
            if (deepNode && data.nodes.some((n) => n.id === deepNode)) {
              setSelectedNodeId(deepNode);
              setDrawerTab("overview");
            }
          }
        } else if (detectNewCliNodes) {
          const newlyAdded = data.nodes.filter(
            (n) => !knownNodeIdsRef.current.has(n.id)
          );
          if (newlyAdded.length > 0) {
            for (const n of newlyAdded) {
              knownNodeIdsRef.current.add(n.id);
            }
            const first = newlyAdded[0];
            showToast(
              first.status === "paused" ? "red" : "cyan",
              `CLI Onboarded: ${first.name}`,
              first.status === "paused"
                ? "Conflict detected against global constraints — agent auto-paused."
                : "Materialized on canvas & wrote .baton/CURRENT_CONTEXT.md."
            );
          } else {
            knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
          }
        } else {
          knownNodeIdsRef.current = new Set(data.nodes.map((n) => n.id));
        }

        setState(data);
      } catch {
        // silent retry on next poll
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void fetchState(false);
    const interval = setInterval(() => {
      void fetchState(true);
    }, 2000);
    return () => clearInterval(interval);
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

  const handleChangeMode = useCallback(
    (mode: ExecutionMode) => {
      setExecutionMode(mode);
      // Clear local compiled cache so next compile reflects newly chosen mode
      setHandoffByNode({});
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
            ? "Replays pre-captured real traces from /data/recorded-run.json with explicit [REPLAYED REAL RUN] badges."
            : "Calls configured LLM provider in real time with strict JSON schemas."
        );
      }
    },
    [state, showToast]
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

      setHandoffByNode({});
      await fetchState(false);
      setActiveView("graph");

      const affectedCount = (data.affectedNodeIds || []).length;
      showToast(
        affectedCount > 0 ? "red" : "cyan",
        affectedCount > 0
          ? `Blast Radius: ${affectedCount} service(s) impacted & auto-paused`
          : "Constraint added — zero active ADR conflicts",
        `${data.traceLabel || ""} — Click any red node to review conflict & approve re-alignment.`.trim()
      );
    },
    [executionMode, fetchState, showToast]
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

      setHandoffByNode((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });
      await fetchState(false);

      showToast(
        approve ? "cyan" : "amber",
        approve
          ? `Re-alignment Approved — ${data.updatedNode.name} Resumed`
          : `Proposal Held — ${data.updatedNode.name} Remains Paused`,
        approve
          ? "Old ADR superseded, new version promoted, Mermaid architecture updated."
          : "Agent remains paused pending manual revision."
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
      setHandoffByNode((prev) => {
        const next = { ...prev };
        delete next[nodeId];
        return next;
      });
      await fetchState(false);
      showToast(
        "cyan",
        "Dead End Recorded",
        "Will automatically appear in DO NOT REPEAT guardrails for future handoffs."
      );
    },
    [fetchState, showToast]
  );

  const handleCompileHandoff = useCallback(
    async (nodeId: string): Promise<HandoffPackage | null> => {
      setIsCompilingHandoff(true);
      try {
        const res = await fetch("/api/handoff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nodeId, mode: executionMode }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(
            "red",
            "Handoff Compilation Failed",
            data.error || "Check execution mode."
          );
          return null;
        }
        const pkg = data as HandoffPackage;
        setHandoffByNode((prev) => ({ ...prev, [nodeId]: pkg }));
        await fetchState(false);
        return pkg;
      } finally {
        setIsCompilingHandoff(false);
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
        setHandoffByNode({});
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
    [fetchState, showToast]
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

      {/* Explicit Replay / Missing-Key Transparency Banner */}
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

      {/* Main Content Area */}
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

        {/* Right Context Drawer (480px slide-over) */}
        <NodeContextDrawer
          selectedId={selectedNodeId}
          activeTab={drawerTab}
          onChangeTab={setDrawerTab}
          onClose={() => setSelectedNodeId(null)}
          globalContext={state.globalContext}
          allNodes={state.nodes}
          executionMode={executionMode}
          onSelectNode={handleSelectNode}
          onOpenInjectModal={() => setInjectModalOpen(true)}
          onReconcileAdr={handleReconcileAdr}
          onApprovePendingNode={handleApprovePendingNode}
          onAddRuledOut={handleAddRuledOut}
          onCompileHandoff={handleCompileHandoff}
          handoffByNode={handoffByNode}
          isCompilingHandoff={isCompilingHandoff}
        />
      </main>

      {/* Modals */}
      <InjectRequirementModal
        open={injectModalOpen}
        onClose={() => setInjectModalOpen(false)}
        executionMode={executionMode}
        llmStatus={state.llmStatus}
        onSwitchToReplay={() => setExecutionMode("replay")}
        onInject={handleInjectRequirement}
      />

      <CliQuickstartModal
        open={cliModalOpen}
        onClose={() => setCliModalOpen(false)}
      />

      {/* Toast Notification */}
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
            className="text-[#A3A3A3] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
