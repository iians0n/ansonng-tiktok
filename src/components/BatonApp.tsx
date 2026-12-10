"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Info,
  Loader2,
  RotateCcw,
  Shield,
  Users,
  X,
} from "lucide-react";
import type {
  DomainNode,
  ExecutionMode,
  HandoffPackage,
  WorkspaceStateResponse,
} from "@/lib/types";
import type { HandoffSlot } from "./NodeContextDrawer";
import { SpacesSidebar } from "./chat/SpacesSidebar";
import { SpaceChatView } from "./chat/SpaceChatView";
import { ThreadPane } from "./chat/ThreadPane";
import { MembersPane } from "./chat/MembersPane";
import { ContextHandoffTab } from "./chat/ContextHandoffTab";
import { DynamicGraphView } from "./graph/DynamicGraphView";
import { MermaidView } from "./MermaidView";
import { PmAdminRulesModal } from "./PmAdminRulesModal";
import { CliQuickstartModal } from "./CliQuickstartModal";

const PERSONAS = [
  { name: "Maya Lin", role: "Auth Lead · Claude Code" },
  { name: "Priya Nair", role: "Checkout Lead · Cursor" },
  { name: "Alex (PM)", role: "PM / Admin" },
  { name: "Marcus Alvarez", role: "Ledger Lead · Codex" },
  { name: "Sora Takahashi", role: "Telemetry Lead · Antigravity" },
];

interface ToastMessage {
  id: number;
  tone: "blue" | "amber" | "red";
  title: string;
  detail?: string;
}

export function BatonApp() {
  const [state, setState] = useState<WorkspaceStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [railMode, setRailMode] = useState<"spaces" | "graph" | "mermaid">(
    "spaces"
  );
  const [activeSpaceId, setActiveSpaceId] = useState<string>("space-checkout");
  const [centerTab, setCenterTab] = useState<"messages" | "context">("messages");
  const [activeThreadId, setActiveThreadId] = useState<string | null>("cmsg-2");
  const [membersOpen, setMembersOpen] = useState<boolean>(true);
  const [selectedPodId, setSelectedPodId] = useState<string>("checkout-engine");
  const [currentPersona, setCurrentPersona] = useState(PERSONAS[0]);
  const [draftAppendToken, setDraftAppendToken] = useState<{
    id: number;
    mention: string;
  } | null>(null);

  const [executionMode, setExecutionMode] = useState<ExecutionMode>("replay");
  const [autoReplyAgents, setAutoReplyAgents] = useState(true);
  const [useLocalCli, setUseLocalCli] = useState(false);
  const [autoRespondingPods, setAutoRespondingPods] = useState<string[]>([]);
  const [pmRulesModalOpen, setPmRulesModalOpen] = useState(false);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [resetMenuOpen, setResetMenuOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [handoffSlots, setHandoffSlots] = useState<Record<string, HandoffSlot>>(
    {}
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const initializedRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const lastFingerprintRef = useRef("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handoffReqIdRef = useRef<Record<string, number>>({});
  const resetMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        resetMenuRef.current &&
        !resetMenuRef.current.contains(e.target as Node)
      ) {
        setResetMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pmRulesModalOpen) setPmRulesModalOpen(false);
      else if (mcpModalOpen) setMcpModalOpen(false);
      else if (resetMenuOpen) setResetMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pmRulesModalOpen, mcpModalOpen, resetMenuOpen]);

  const showToast = useCallback(
    (tone: ToastMessage["tone"], title: string, detail?: string) => {
      const id = Date.now();
      setToast({ id, tone, title, detail });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev));
      }, 4800);
    },
    []
  );

  const fetchState = useCallback(async (isPoll = false) => {
    if (isPoll && pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) return;
      const rawText = await res.text();
      if (initializedRef.current && rawText === lastFingerprintRef.current) {
        return;
      }
      lastFingerprintRef.current = rawText;
      const data = JSON.parse(rawText) as WorkspaceStateResponse;

      if (!initializedRef.current) {
        initializedRef.current = true;
        setExecutionMode(data.llmStatus.configured ? "live" : "replay");
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          const deepNode = params.get("node");
          if (deepNode && data.nodes.some((n) => n.id === deepNode)) {
            setSelectedPodId(deepNode);
            setCenterTab("context");
          }
        }
      }

      setState(data);
    } catch {
      // retry next poll
    } finally {
      pollInFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchState(false);
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void fetchState(true);
    }, 2000);
    const onVis = () => {
      if (!document.hidden) void fetchState(true);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [fetchState]);

  const invalidateHandoffs = useCallback((nodeId?: string) => {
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

  const handleCreateSpace = useCallback(
    async (name: string) => {
      const res = await fetch("/api/spaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Failed to create Space", data.error);
        return;
      }
      lastFingerprintRef.current = "";
      await fetchState(false);
      setActiveSpaceId(data.space.id);
      setRailMode("spaces");
      setCenterTab("messages");
      setActiveThreadId(null);
    },
    [fetchState, showToast]
  );

  const handleSendMessage = useCallback(
    async (body: string) => {
      const res = await fetch("/api/spaces/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spaceId: activeSpaceId,
          authorType: "human",
          authorName: currentPersona.name,
          authorRole: currentPersona.role,
          body,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Message failed", data.error);
        return;
      }
      lastFingerprintRef.current = "";
      await fetchState(false);

      const mentionedIds: string[] = Array.isArray(data.mentionedNodeIds)
        ? data.mentionedNodeIds
        : [];
      const parentMessageId: string | undefined = data.message?.id;

      if (autoReplyAgents && parentMessageId && mentionedIds.length > 0 && state) {
        const matchedPods = mentionedIds
          .map((id) => state.nodes.find((n) => n.id === id))
          .filter((n): n is DomainNode => Boolean(n))
          .sort(
            (a, b) => Number(Boolean(b.repoPath)) - Number(Boolean(a.repoPath))
          );

        const bodyLower = body.toLowerCase();
        const explicitlyNamedPods = matchedPods.filter(
          (n) =>
            bodyLower.includes(`@${n.name.toLowerCase()}`) ||
            bodyLower.includes(`@${n.id.toLowerCase()}`)
        );
        const targetPods =
          explicitlyNamedPods.length > 0
            ? explicitlyNamedPods.slice(0, 2)
            : matchedPods.slice(0, 1);

        if (targetPods.length > 0) {
          setAutoRespondingPods(
            targetPods.map(
              (p) =>
                `${p.activeAgent.replace(/\s*\(MCP\)$/i, "")} (${p.name})`
            )
          );
          try {
            for (const pod of targetPods) {
              const agentRes = await fetch("/api/spaces/agent-respond", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  nodeId: pod.id,
                  parentMessageId,
                  mode: executionMode,
                  useLocalCli,
                }),
              });
              const agentData = await agentRes.json();
              if (agentRes.ok) {
                invalidateHandoffs(pod.id);
                lastFingerprintRef.current = "";
                await fetchState(false);
                setActiveThreadId(parentMessageId);
                showToast(
                  "blue",
                  `${pod.activeAgent.replace(/\s*\(MCP\)$/i, "")} responded from ${pod.name}`,
                  agentData.traceLabel
                );
              }
            }
          } finally {
            setAutoRespondingPods([]);
          }
        }
      }
    },
    [
      activeSpaceId,
      autoReplyAgents,
      currentPersona,
      executionMode,
      fetchState,
      invalidateHandoffs,
      showToast,
      state,
      useLocalCli,
    ]
  );

  const handleThreadReply = useCallback(
    async (parentMessageId: string, body: string) => {
      const res = await fetch(
        `/api/spaces/messages/${encodeURIComponent(parentMessageId)}/replies`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            authorType: "human",
            authorName: currentPersona.name,
            authorRole: currentPersona.role,
            body,
          }),
        }
      );
      if (!res.ok) return;
      lastFingerprintRef.current = "";
      await fetchState(false);
    },
    [currentPersona, fetchState]
  );

  const handleRunAgentResponse = useCallback(
    async (nodeId: string, parentMessageId: string) => {
      const res = await fetch("/api/spaces/agent-respond", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId,
          parentMessageId,
          mode: executionMode,
          useLocalCli,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Agent response failed", data.error);
        return;
      }
      invalidateHandoffs(nodeId);
      lastFingerprintRef.current = "";
      await fetchState(false);
      setActiveThreadId(parentMessageId);
      showToast(
        "blue",
        `${data.node.activeAgent.replace(/\s*\(MCP\)$/i, "")} responded from ${data.node.name}`,
        data.traceLabel
      );
    },
    [executionMode, fetchState, invalidateHandoffs, showToast, useLocalCli]
  );

  const handleReposConnected = useCallback(
    async (connectedNodes: DomainNode[], openInspectorForNodeId?: string) => {
      invalidateHandoffs();
      lastFingerprintRef.current = "";
      await fetchState(false);
      if (openInspectorForNodeId) {
        setSelectedPodId(openInspectorForNodeId);
        setRailMode("spaces");
        setCenterTab("context");
      } else if (connectedNodes.length > 0) {
        setSelectedPodId(connectedNodes[0].id);
        setRailMode("spaces");
        setActiveSpaceId("space-checkout");
        setCenterTab("messages");
        showToast(
          "blue",
          `Connected ${connectedNodes.length} real repo${connectedNodes.length === 1 ? "" : "s"} on disk`,
          `MCP + Skill files written. Mention @${connectedNodes[0].name} to query live local code.`
        );
      }
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  const handleRescanRepo = useCallback(
    async (node: DomainNode) => {
      if (!node.repoPath) return;
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoPath: node.repoPath,
          owner: node.humanOwner,
          activeAgent: node.activeAgent,
        }),
      });
      if (!res.ok) return;
      invalidateHandoffs(node.id);
      lastFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "blue",
        `Rescanned ${node.name} from disk`,
        "Updated manifests, @intent annotations, and local MCP skill files."
      );
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  const handleChangeExecutionMode = useCallback(
    (mode: ExecutionMode) => {
      setExecutionMode(mode);
      invalidateHandoffs();
      if (mode === "live" && state && !state.llmStatus.configured) {
        showToast(
          "amber",
          "Live API requires an API key",
          "Add OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY to .env.local, or use Local Synthesis."
        );
      }
    },
    [invalidateHandoffs, showToast, state]
  );

  const mutatePmRules = useCallback(
    async (payload: Record<string, unknown>, title: string) => {
      const res = await fetch("/api/admin/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Rule update failed.");
      invalidateHandoffs();
      lastFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "amber",
        `${title} → Rules v${data.globalContext.contextVersion}`,
        `Posted to Space and queued for all ${data.nodes.length} local agent pods via MCP.`
      );
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  const handleSyncPodViaMcp = useCallback(
    async (nodeId: string) => {
      const res = await fetch("/api/mcp/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId }),
      });
      const data = await res.json();
      if (!res.ok) return;
      invalidateHandoffs(nodeId);
      lastFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "blue",
        `${data.node.name} synced via MCP`,
        `Auto-ACKed PM Rules v${data.syncedRuleVersion}.`
      );
    },
    [fetchState, invalidateHandoffs, showToast]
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
    invalidateHandoffs();
    lastFingerprintRef.current = "";
    await fetchState(false);
    showToast(
      "blue",
      `All ${pending.length} pod(s) ACKed Rules v${state.globalContext.contextVersion}`,
      "Every local coding agent is now operating on the updated rules."
    );
  }, [fetchState, invalidateHandoffs, showToast, state]);

  const handleAddRuledOut = useCallback(
    async (nodeId: string, approach: string, reasonRejected: string) => {
      const res = await fetch("/api/node/ruled-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeId,
          approach,
          reasonRejected,
          author: currentPersona.name,
        }),
      });
      if (!res.ok) return;
      invalidateHandoffs(nodeId);
      lastFingerprintRef.current = "";
      await fetchState(false);
      showToast(
        "blue",
        "Dead end saved",
        "Added to permanent DO NOT REPEAT guardrails across MCP handoffs."
      );
    },
    [currentPersona.name, fetchState, invalidateHandoffs, showToast]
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
          setHandoffSlots((prev) => ({
            ...prev,
            [nodeId]: { status: "error", error: data.error || "Handoff failed." },
          }));
          return null;
        }
        const pkg = data as HandoffPackage;
        setHandoffSlots((prev) => ({
          ...prev,
          [nodeId]: { status: "ready", pkg },
        }));
        return pkg;
      } catch (err) {
        if (handoffReqIdRef.current[nodeId] !== reqId) return null;
        setHandoffSlots((prev) => ({
          ...prev,
          [nodeId]: {
            status: "error",
            error: err instanceof Error ? err.message : "Network error.",
          },
        }));
        return null;
      }
    },
    [executionMode]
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
        invalidateHandoffs();
        lastFingerprintRef.current = "";
        await fetchState(false);
        setActiveSpaceId("space-checkout");
        setActiveThreadId(profile === "empty" ? null : "cmsg-2");
        showToast(
          "blue",
          profile === "empty"
            ? "Reset to Clean Slate"
            : "Restored 5-Pod Parallel Baseline"
        );
      } finally {
        setIsResetting(false);
      }
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  const handleShareHandoffInSpace = useCallback(async () => {
    if (!state || state.nodes.length === 0) return;
    const targetPod =
      state.nodes.find((n) => n.id === selectedPodId) || state.nodes[0];
    const pkg = await handleCompileHandoff(targetPod.id, true);
    if (!pkg) return;

    const summaryBody = [
      `**Live Dual-Mode Handoff — ${targetPod.name} (PM Rules v${pkg.contextVersion})**`,
      `• **Goal:** ${pkg.humanBrief.currentGoal}`,
      `• **Locked:** ${pkg.humanBrief.whatIsLocked.slice(0, 2).join(" · ")}`,
      `• **DO NOT REPEAT:** ${pkg.humanBrief.doNotRepeat.slice(0, 2).join(" · ")}`,
      `• **Next Step:** ${pkg.humanBrief.immediateNextStep}`,
    ].join("\n");

    await fetch("/api/spaces/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId: activeSpaceId,
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: summaryBody,
        mcpTool: "baton_get_handoff",
        highlight: "handoff",
      }),
    });
    lastFingerprintRef.current = "";
    await fetchState(false);
    showToast("blue", `Shared live handoff for ${targetPod.name}`);
  }, [activeSpaceId, fetchState, handleCompileHandoff, selectedPodId, showToast, state]);

  if (loading || !state) {
    return (
      <div className="h-screen w-screen bg-white flex flex-col items-center justify-center gap-2.5 text-[#111114]">
        <Loader2 className="w-6 h-6 text-[#2563EB] animate-spin" />
        <div className="text-xs font-medium text-[#6E6E77]">
          Loading Baton Spaces…
        </div>
      </div>
    );
  }

  const activeSpace =
    state.spaces.find((s) => s.id === activeSpaceId) || state.spaces[0];
  const spaceMessages = state.chatMessages.filter(
    (m) => m.spaceId === activeSpace?.id
  );
  const activeThreadMessage = activeThreadId
    ? state.chatMessages.find((m) => m.id === activeThreadId) || null
    : null;
  const totalMembersCount = 1 + state.nodes.length * 2;
  const hasLocalCli = Boolean(
    state.runtimeStatus?.claudeCli ||
      state.runtimeStatus?.codexCli ||
      state.runtimeStatus?.geminiCli
  );

  return (
    <div className="h-screen w-screen flex bg-white text-[#111114] overflow-hidden">
      {/* Pane 1 & 2: Left Icon Rail + Spaces List (OpenMeld Layout) */}
      <SpacesSidebar
        spaces={state.spaces}
        activeSpaceId={activeSpace?.id || ""}
        onSelectSpace={(id) => {
          setActiveSpaceId(id);
          setCenterTab("messages");
        }}
        onCreateSpace={handleCreateSpace}
        activeRailMode={railMode}
        onChangeRailMode={setRailMode}
        globalContext={state.globalContext}
        nodes={state.nodes}
        currentPersona={currentPersona}
        personas={PERSONAS}
        onChangePersona={setCurrentPersona}
        onOpenMcpModal={() => setMcpModalOpen(true)}
        onOpenPmRulesModal={() => setPmRulesModalOpen(true)}
      />

      {/* Pane 3: Main Center Stage */}
      <div className="flex-1 flex flex-col min-w-0 bg-white">
        {railMode === "spaces" && activeSpace ? (
          <>
            {/* OpenMeld-Modeled Space Top Bar: Title + Tabs + Right Actions */}
            <header className="px-5 pt-3 border-b border-[#E8E8EC] bg-white shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <h1 className="text-[16px] font-semibold text-[#111114] tracking-[-0.01em] truncate">
                    {activeSpace.name}
                  </h1>
                  <span className="text-xs text-[#9898A3] shrink-0">
                    {activeSpace.visibility}
                  </span>
                </div>

                {/* Right Compact Controls (Clean OpenMeld Header Density) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPmRulesModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] text-[11.5px] font-medium text-[#92400E] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Shield className="w-3.5 h-3.5 text-[#D97706]" />
                    <span>{`Rules v${state.globalContext.contextVersion}`}</span>
                  </button>

                  {/* Reset Dropdown */}
                  <div className="relative" ref={resetMenuRef}>
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => setResetMenuOpen((v) => !v)}
                      aria-label="Reset Workspace menu"
                      title="Reset Workspace"
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-[#F4F4F5] hover:bg-[#EBEBEF] text-[#52525B] text-xs cursor-pointer"
                    >
                      <RotateCcw
                        className={`w-3.5 h-3.5 ${
                          isResetting ? "animate-spin" : ""
                        }`}
                      />
                      <ChevronDown className="w-3 h-3" />
                    </button>

                    {resetMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-56 rounded-2xl bg-white border border-black/[0.09] shadow-[0_12px_36px_rgba(0,0,0,0.12)] p-1.5 z-50">
                        <div className="px-2.5 py-1 text-[10.5px] font-medium text-[#6E6E77]">
                          Reset Workspace
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setResetMenuOpen(false);
                            void handleResetWorkspace("real_repos");
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs text-[#111114] hover:bg-[#F4F4F5] cursor-pointer"
                        >
                          <div className="font-medium">
                            5-Pod Parallel Baseline
                          </div>
                          <div className="text-[11px] text-[#6E6E77]">
                            Seeded Spaces, threads &amp; PM rules v4
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetMenuOpen(false);
                            void handleResetWorkspace("empty");
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs text-[#111114] hover:bg-[#F4F4F5] cursor-pointer"
                        >
                          <div className="font-medium">Clean Slate (Empty)</div>
                          <div className="text-[11px] text-[#6E6E77]">
                            Onboard fresh repos with baton init
                          </div>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Iconic OpenMeld Members Toggle Pill */}
                  <button
                    type="button"
                    onClick={() => setMembersOpen((v) => !v)}
                    aria-label="Toggle Members panel"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      membersOpen
                        ? "bg-[#EBEBEF] text-[#111114]"
                        : "bg-[#F4F4F5] hover:bg-[#EBEBEF] text-[#52525B]"
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span className="tabular-nums">{totalMembersCount}</span>
                  </button>
                </div>
              </div>

              {/* Crisp Underlined Space Tabs (Modeled after OpenMeld's "Messages | Files") */}
              <div className="flex items-center gap-5 mt-2.5 text-[13px]">
                <button
                  type="button"
                  onClick={() => setCenterTab("messages")}
                  className={`pb-2 border-b-2 font-medium transition-colors cursor-pointer ${
                    centerTab === "messages"
                      ? "border-[#111114] text-[#111114]"
                      : "border-transparent text-[#6E6E77] hover:text-[#111114]"
                  }`}
                >
                  Messages
                </button>
                <button
                  type="button"
                  onClick={() => setCenterTab("context")}
                  className={`pb-2 border-b-2 font-medium transition-colors cursor-pointer ${
                    centerTab === "context"
                      ? "border-[#111114] text-[#111114]"
                      : "border-transparent text-[#6E6E77] hover:text-[#111114]"
                  }`}
                >
                  Context &amp; Handoff
                </button>
              </div>
            </header>

            {centerTab === "messages" ? (
              <SpaceChatView
                space={activeSpace}
                messages={spaceMessages}
                nodes={state.nodes}
                globalContext={state.globalContext}
                currentPersona={currentPersona}
                activeThreadId={activeThreadId}
                draftAppendToken={draftAppendToken}
                autoReplyAgents={autoReplyAgents}
                onToggleAutoReply={() => setAutoReplyAgents((v) => !v)}
                autoRespondingPods={autoRespondingPods}
                useLocalCli={useLocalCli}
                onToggleUseLocalCli={() => setUseLocalCli((v) => !v)}
                hasLocalCli={hasLocalCli}
                onOpenThread={(id) => setActiveThreadId(id)}
                onSendMessage={handleSendMessage}
                onRunAgentResponse={handleRunAgentResponse}
                onShareHandoffInSpace={handleShareHandoffInSpace}
                onSyncAllPodsViaMcp={handleSyncAllPodsViaMcp}
              />
            ) : (
              <ContextHandoffTab
                globalContext={state.globalContext}
                nodes={state.nodes}
                selectedPodId={selectedPodId}
                onSelectPodId={setSelectedPodId}
                executionMode={executionMode}
                llmStatus={state.llmStatus}
                onChangeMode={handleChangeExecutionMode}
                onSwitchToReplay={() => handleChangeExecutionMode("replay")}
                handoffSlots={handoffSlots}
                onCompileHandoff={handleCompileHandoff}
                onAddRuledOut={handleAddRuledOut}
                onOpenPmRulesModal={() => setPmRulesModalOpen(true)}
                onSyncAllPodsViaMcp={handleSyncAllPodsViaMcp}
                onRescanRepo={handleRescanRepo}
                onOpenConnectModal={() => setMcpModalOpen(true)}
              />
            )}
          </>
        ) : railMode === "graph" ? (
          <DynamicGraphView
            globalContext={state.globalContext}
            domainNodes={state.nodes}
            graphEdges={state.edges}
            messages={state.messages}
            selectedNodeId={selectedPodId}
            onSelectNode={(id) => {
              if (id === "orchestrator-brain") {
                setPmRulesModalOpen(true);
              } else {
                setSelectedPodId(id);
                setRailMode("spaces");
                setCenterTab("context");
              }
            }}
            onOpenRelay={() => {
              setRailMode("spaces");
              setActiveSpaceId("space-checkout");
              setCenterTab("messages");
            }}
            onSyncAllPodsViaMcp={handleSyncAllPodsViaMcp}
            onResetToSeeded={() => void handleResetWorkspace("real_repos")}
          />
        ) : (
          <MermaidView
            diagram={state.mermaidDiagram}
            contextVersion={state.globalContext.contextVersion}
          />
        )}
      </div>

      {/* Pane 4A: OpenMeld-Style Right Thread Slide-Out Pane */}
      {railMode === "spaces" && centerTab === "messages" && activeThreadMessage && (
        <ThreadPane
          message={activeThreadMessage}
          nodes={state.nodes}
          currentPersona={currentPersona}
          useLocalCli={useLocalCli}
          onToggleUseLocalCli={() => setUseLocalCli((v) => !v)}
          hasLocalCli={hasLocalCli}
          onClose={() => setActiveThreadId(null)}
          onReply={handleThreadReply}
          onRunAgentResponse={handleRunAgentResponse}
        />
      )}

      {/* Pane 4B: OpenMeld-Style Right Members Tree Pane (Organization + People & Agents) */}
      {membersOpen && (
        <MembersPane
          globalContext={state.globalContext}
          nodes={state.nodes}
          onClose={() => setMembersOpen(false)}
          onMentionInChat={(label) => {
            setRailMode("spaces");
            setCenterTab("messages");
            setDraftAppendToken({ id: Date.now(), mention: label });
          }}
          onSelectPodForHandoff={(nodeId) => {
            setSelectedPodId(nodeId);
            setRailMode("spaces");
            setCenterTab("context");
          }}
          onSyncPodViaMcp={handleSyncPodViaMcp}
          onOpenBrainSpace={() => {
            setRailMode("spaces");
            setActiveSpaceId("space-brain");
            setCenterTab("messages");
          }}
          onOpenMcpModal={() => setMcpModalOpen(true)}
        />
      )}

      {/* Modals */}
      <PmAdminRulesModal
        open={pmRulesModalOpen}
        onClose={() => setPmRulesModalOpen(false)}
        globalContext={state.globalContext}
        totalPods={state.nodes.length}
        onAddRule={(rule, severity, adminName) =>
          mutatePmRules({ action: "add", rule, severity, adminName }, "PM Rule Added")
        }
        onUpdateRule={(ruleId, rule, severity, adminName) =>
          mutatePmRules(
            { action: "update", ruleId, rule, severity, adminName },
            "PM Rule Updated"
          )
        }
        onDeleteRule={(ruleId, adminName) =>
          mutatePmRules({ action: "delete", ruleId, adminName }, "PM Rule Retired")
        }
      />

      <CliQuickstartModal
        open={mcpModalOpen}
        onClose={() => setMcpModalOpen(false)}
        runtimeStatus={state.runtimeStatus}
        onReposConnected={handleReposConnected}
      />

      {/* Subtle Fluid Functionalism Toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-xs rounded-2xl bg-white border border-black/[0.1] shadow-[0_12px_36px_rgba(0,0,0,0.12)] px-3.5 py-2.5 flex items-start gap-2.5">
          {toast.tone === "amber" ? (
            <Info className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-[#111114]">
              {toast.title}
            </div>
            {toast.detail && (
              <div className="text-[11px] text-[#6E6E77] mt-0.5 leading-snug">
                {toast.detail}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss toast"
            className="text-[#9898A3] hover:text-[#111114] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
