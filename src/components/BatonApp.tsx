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
  Menu,
  X,
} from "lucide-react";
import type {
  DomainNode,
  ExecutionMode,
  HandoffPackage,
  WorkspaceStateResponse,
} from "@/lib/types";
import type { HandoffSlot } from "./handoff-types";
import { SpacesSidebar } from "./chat/SpacesSidebar";
import { SpaceChatView } from "./chat/SpaceChatView";
import { ThreadPane } from "./chat/ThreadPane";
import { MembersPane } from "./chat/MembersPane";
import { ContextHandoffTab } from "./chat/ContextHandoffTab";
import { DynamicGraphView } from "./graph/DynamicGraphView";
import { MermaidView } from "./MermaidView";
import { PmAdminRulesModal } from "./PmAdminRulesModal";
import { CliQuickstartModal } from "./CliQuickstartModal";
import { ConnectMcpDialog } from "./chat/ConnectMcpDialog";

/**
 * Switchable human teammate personas used when posting messages/replies or
 * logging dead ends from the dashboard UI (accessible from the bottom-left
 * avatar switcher in `SpacesSidebar`).
 */
const PERSONAS = [
  { name: "Anson Ng", role: "Auth Lead · Claude Code" },
  { name: "Test User 1", role: "Sync Lead · Cursor" },
  { name: "Test User 2", role: "Search Lead · Codex" },
  { name: "Test User 3", role: "Telemetry Lead · Antigravity" },
  { name: "Test User 4", role: "Gateway Lead · Codex" },
  { name: "Test User 5 (PM)", role: "PM / Admin" },
];

/** Ephemeral bottom-right notification payload rendered by `BatonApp`. */
interface ToastMessage {
  /** Monotonic timestamp ID preventing an older timer from clearing a newer toast. */
  id: number;
  /** Visual accent tone (amber = info/PM rule, blue/red = action result). */
  tone: "blue" | "amber" | "red";
  /** Primary short headline. */
  title: string;
  /** Optional secondary detail line (e.g. trace label or rule sync summary). */
  detail?: string;
}

/**
 * Main interactive Baton dashboard application coordinating all panes, modals,
 * background polling, and API mutations.
 */
export function BatonApp() {
  /** Latest full workspace snapshot from `GET /api/state`. */
  const [state, setState] = useState<WorkspaceStateResponse | null>(null);
  /** True only until the first `/api/state` fetch completes. */
  const [loading, setLoading] = useState(true);
  const [initialLoadError, setInitialLoadError] = useState<string | null>(null);
  /** Active center-stage view controlled by the far-left icon rail. */
  const [railMode, setRailMode] = useState<"spaces" | "graph" | "mermaid">(
    "spaces"
  );
  /** Currently selected Space channel ID (defaults to seeded Core & Auth). */
  const [activeSpaceId, setActiveSpaceId] = useState<string>("space-core");
  /** Active sub-tab inside a Space: live chat stream vs. Context & Handoff compiler. */
  const [centerTab, setCenterTab] = useState<"messages" | "context">("messages");
  /** Parent message ID currently open in `ThreadPane`, or null when closed. */
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  /** Whether the right-hand `MembersPane` is expanded. */
  const [membersOpen, setMembersOpen] = useState<boolean>(true);
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 1180px)");
    const resize = () => setMembersOpen(!narrow.matches);
    resize();
    narrow.addEventListener("change", resize);
    return () => narrow.removeEventListener("change", resize);
  }, []);
  /** Active pod ID inspected in `ContextHandoffTab` and highlighted in `DynamicGraphView`. */
  const [selectedPodId, setSelectedPodId] = useState<string>("sync-engine");
  /** Active human persona identity attached to outgoing messages/replies. */
  const [currentPersona, setCurrentPersona] = useState(PERSONAS[0]);
  /**
   * One-shot event token forwarded to `SpaceChatView` when a user clicks an
   * agent in `MembersPane` to append `@<mention>` into the chat composer.
   */
  const [evidenceDraft, setEvidenceDraft] = useState<{ id: number; text: string } | null>(null);
  const [draftAppendToken, setDraftAppendToken] = useState<{
    id: number;
    mention: string;
  } | null>(null);

  /** LLM execution mode (`live` API vs. offline deterministic `replay` synthesis). */
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("replay");
  /** When true, posting a message with `@mentions` automatically dispatches `/api/spaces/agent-respond`. */
  const [autoReplyAgents, setAutoReplyAgents] = useState(true);
  /** When true (and host CLIs exist), agent responses invoke real local `claude`/`codex`/`gemini` CLIs. */
  const [useLocalCli, setUseLocalCli] = useState(false);
  /** Labels of pods currently executing auto-reply turns (drives the typing indicator in chat). */
  const [autoRespondingPods, setAutoRespondingPods] = useState<string[]>([]);
  /** Controls visibility of `PmAdminRulesModal`. */
  const [pmRulesModalOpen, setPmRulesModalOpen] = useState(false);
  /** Controls visibility of `CliQuickstartModal` (Connect Local Agent / MCP setup). */
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [connectMcpDialogOpen, setConnectMcpDialogOpen] = useState(false);
  /** Controls visibility of the top-right "Reset Workspace" dropdown popover. */
  const [resetMenuOpen, setResetMenuOpen] = useState(false);
  /** In-flight lock disabling the reset button while `POST /api/reset` runs. */
  const [isResetting, setIsResetting] = useState(false);
  /** Per-pod cache of compiled Dual-Mode Handoff slots keyed by `nodeId`. */
  const [handoffSlots, setHandoffSlots] = useState<Record<string, HandoffSlot>>(
    {}
  );
  /** Currently visible bottom-right toast notification, or null. */
  const [toast, setToast] = useState<ToastMessage | null>(null);

  /** Tracks whether initial `/api/state` hydration (mode + `?node=` deep link) has run. */
  const initializedRef = useRef(false);
  /** Concurrency guard preventing overlapping background poll requests. */
  const pollInFlightRef = useRef(false);
  /** Raw JSON string fingerprint of the last applied `/api/state` response to skip no-op re-renders. */
  const stateRequestRef = useRef(0);
  const pendingSendRef = useRef<{key:string; id:string} | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const stateEtagRef = useRef<string | null>(null);
  const handoffRevisionRef = useRef<number | null>(null);
  /** Auto-dismiss timer handle for the active toast notification. */
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * Per-node monotonic request sequence counters used by `handleCompileHandoff`
   * and `invalidateHandoffs` to discard stale out-of-order async handoff responses.
   */
  const handoffReqIdRef = useRef<Record<string, number>>({});
  /** DOM ref wrapping the header Reset dropdown for outside-click dismissal. */
  const resetMenuRef = useRef<HTMLDivElement>(null);

  // Close the Reset dropdown on outside mousedown and clear pending toast timers on unmount.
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

  // Global Escape handler closing the highest-priority open overlay/popover.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setChannelsOpen(false);
      if (window.matchMedia("(max-width: 1180px)").matches) setMembersOpen(false);
      if (pmRulesModalOpen) setPmRulesModalOpen(false);
      else if (mcpModalOpen) setMcpModalOpen(false);
      else if (resetMenuOpen) setResetMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pmRulesModalOpen, mcpModalOpen, resetMenuOpen]);

  /** Displays a bottom-right toast for 4.8 seconds, replacing any previous toast safely. */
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

  // A delayed background poll must not overwrite a newer mutation refresh.
  const fetchState = useCallback(async (isPoll = false) => {
    if (isPoll && pollInFlightRef.current) return;
    const requestId = ++stateRequestRef.current;
    pollInFlightRef.current = true;
    try {
      const headers = isPoll && stateEtagRef.current ? { "If-None-Match": stateEtagRef.current } : undefined;
      const res = await fetch("/api/state", { cache: "no-store", headers, signal: AbortSignal.timeout(12000) });
      if (requestId !== stateRequestRef.current) return;
      if (res.status === 304) { setDisconnected(false); return; }
      if (!res.ok) throw new Error(`Workspace request failed (${res.status})`);
      const data = await res.json() as WorkspaceStateResponse;
      if (requestId !== stateRequestRef.current) return;
      stateEtagRef.current = res.headers.get("ETag");
      setDisconnected(false);
      if (handoffRevisionRef.current !== null && handoffRevisionRef.current !== data.handoffRevision) {
        for (const nodeId of Object.keys(handoffReqIdRef.current)) {
          handoffReqIdRef.current[nodeId] = (handoffReqIdRef.current[nodeId] || 0) + 1;
        }
        setHandoffSlots({});
      }
      handoffRevisionRef.current = data.handoffRevision;
      setInitialLoadError(null);

      if (!initializedRef.current) {
        initializedRef.current = true;
        setExecutionMode(data.llmStatus.configured ? "live" : "replay");
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          if (params.get("space") === "space-brain" && data.spaces.some((space) => space.id === "space-brain")) {
            setActiveSpaceId("space-brain");
          }
          if (params.get("connect") === "1") {
            setConnectMcpDialogOpen(true);
            // A refresh should keep the selected pod or space without reopening setup.
            const url = new URL(window.location.href);
            url.searchParams.delete("connect");
            window.history.replaceState(window.history.state, "", url);
          }
          const deepNode = params.get("node");
          if (deepNode && data.nodes.some((n) => n.id === deepNode)) {
            setSelectedPodId(deepNode);
            setCenterTab("context");
          }
        }
      }

      setState(data);
    } catch (err) {
      if (requestId !== stateRequestRef.current) return;
      if (initializedRef.current) setDisconnected(true);
      else {
        const message = err instanceof Error ? err.message : "Check the server and retry.";
        setInitialLoadError(message);
        setLoading(false);
        showToast("red", "Could not load workspace", message);
      }
    } finally {
      if (requestId === stateRequestRef.current) {
        pollInFlightRef.current = false;
        setLoading(false);
      }
    }
  }, [showToast]);

  // Initial load + 2-second visibility-aware background polling so external MCP / CLI updates stream in live.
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

  /**
   * Invalidates cached handoff packages for a single pod or all pods AND bumps
   * `handoffReqIdRef` counters so any in-flight `/api/handoff` fetch started
   * before a state mutation will be silently ignored when it resolves.
   */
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

  /** Creates a new Space channel (`POST /api/spaces`) and focuses it in Messages mode. */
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

      await fetchState(false);
      setActiveSpaceId(data.space.id);
      setRailMode("spaces");
      setCenterTab("messages");
      setActiveThreadId(null);
    },
    [fetchState, showToast]
  );

  /**
   * Posts a human message to the active Space (`POST /api/spaces/messages`) and,
   * when `autoReplyAgents` is enabled and server mention detection returns
   * `mentionedNodeIds`, sequentially dispatches `POST /api/spaces/agent-respond`:
   *   1. Prefers disk-bound pods (`repoPath` set) ahead of metadata-only pods.
   *   2. If the message explicitly names `@<podName>` or `@<podId>`, dispatches
   *      up to 2 explicitly named pods; otherwise dispatches the single highest-
   *      priority matched pod (e.g. when mentioning `@Claude Code`).
   *   3. Invalidates that pod's handoff cache, refreshes state, opens the thread,
   *      and displays a completion toast with the execution trace label.
   */
  const handleSendMessage = useCallback(
    async (body: string) => {
      const key = JSON.stringify([activeSpaceId, currentPersona.name, body]);
      if (pendingSendRef.current?.key !== key) {
        pendingSendRef.current = {key, id: crypto.randomUUID()};
      }
      const requestId = pendingSendRef.current.id;
      const res = await fetch("/api/spaces/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spaceId: activeSpaceId,
          requestId,
          authorType: "human",
          authorName: currentPersona.name,
          authorRole: currentPersona.role,
          mode: executionMode,
          body,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast("red", "Message failed", data.error);
        throw new Error(data.error || "Message could not be saved.");
      }
      if (pendingSendRef.current?.id === requestId) pendingSendRef.current = null;

      await fetchState(false);

      const mentionedIds: string[] = Array.isArray(data.mentionedNodeIds)
        ? data.mentionedNodeIds
        : [];
      const parentMessageId: string | undefined = data.message?.id;

      // Auto-reply dispatch for @mentioned local coding agent pods.
      if (autoReplyAgents && parentMessageId && mentionedIds.length > 0 && state) {
        // The server has already disambiguated names in message order.
        const orderedPods = mentionedIds
          .map(id => state.nodes.find(n => n.id === id))
          .filter((n): n is DomainNode => Boolean(n));

        const isDelegationOrCollab =
          /(?:\bdelegate\b|\bhand\s+off\b|\bassign\b|\bwork\s+with\b|\bcollaborat|\bcoordinat|\bask\s+.+\s+to\b|\bconfirm\s+with\b|\bcheck\s+with\b)/i.test(
            body
          );

        // Delegation wakes the assignee on the server. Dispatch only the lead here.
        const targetPods = isDelegationOrCollab ? orderedPods.slice(0, 1) : orderedPods;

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

                await fetchState(false);
                setActiveThreadId(parentMessageId);
                showToast(
                  "blue",
                  `${pod.activeAgent.replace(/\s*\(MCP\)$/i, "")} responded from ${pod.name}`,
                  agentData.traceLabel
                );
              } else {
                showToast("red", "Message saved. Agent response failed.", agentData.error || "Try the agent again from this thread.");
              }
            }
          } catch {
            showToast("red", "Message saved. Agent unavailable.", "Retry the response from this thread.");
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

  /** Appends a human reply to an existing Space thread (`POST /api/spaces/messages/:id/replies`). */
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
            mode: executionMode,
            body,
          }),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast("red", "Reply failed", data.error || "Your draft is still available.");
        throw new Error(data.error || "Reply could not be saved.");
      }

      await fetchState(false);
    },
    [currentPersona, executionMode, fetchState, showToast]
  );

  const handleReplyPeerQuestion = useCallback(async (messageId: string, reply: string): Promise<boolean> => {
    const res = await fetch(`/api/messages/${encodeURIComponent(messageId)}/reply`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reply, repliedBy: currentPersona.name, authorType: "human" }),
    }).catch(() => null);
    if (!res) { showToast("red", "Connection lost", "Question could not be answered. Your draft is still here."); return false; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showToast("red", "Could not reply to question", data.error || "Your draft is still available."); return false; }
    invalidateHandoffs(); await fetchState(false);
    showToast("blue", "Question answered", "Only this question was updated.");
    return true;
  }, [currentPersona.name, fetchState, invalidateHandoffs, showToast]);

  const handleConfirmTask = useCallback(async (task: WorkspaceStateResponse["tasks"][number]): Promise<boolean> => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/update`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: task.toNodeId, status: "completed", expectedUpdatedAt: task.updatedAt, resultSummary: task.resultSummary, repliedBy: currentPersona.name }),
    }).catch(() => null);
    if (!res) { showToast("red", "Connection lost", "Acceptance could not be confirmed. Refresh before retrying."); return false; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showToast("red", "Report could not be accepted", data.error || "Review the task and retry."); return false; }
    invalidateHandoffs(task.toNodeId); await fetchState(false);
    showToast("blue", "Report accepted", `Task “${task.title}” marked complete.`); return true;
  }, [currentPersona.name, fetchState, invalidateHandoffs, showToast]);

  /** Manually triggers a single pod agent reply on a message thread (`POST /api/spaces/agent-respond`). */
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

  /**
   * Post-connection handler invoked by `CliQuickstartModal` after local repos
   * are wired on disk: invalidates handoffs, refreshes state, and routes the
   * user either to the Context & Handoff file inspector or back to Space Chat.
   */
  const handleReposConnected = useCallback(
    async (connectedNodes: DomainNode[], openInspectorForNodeId?: string) => {
      invalidateHandoffs();

      await fetchState(false);
      if (openInspectorForNodeId) {
        setSelectedPodId(openInspectorForNodeId);
        setRailMode("spaces");
        setCenterTab("context");
      } else if (connectedNodes.length > 0) {
        setSelectedPodId(connectedNodes[0].id);
        setRailMode("spaces");
        setActiveSpaceId("space-core");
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

  /** Re-runs `POST /api/repos/connect` on an existing disk-bound pod to refresh harvested code & MCP files. */
  const handleRescanRepo = useCallback(
    async (node: DomainNode) => {
      if (!node.repoPath) return;
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rescanOnly: true,
          repoPath: node.repoPath,
          owner: node.humanOwner,
          activeAgent: node.activeAgent,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast("red", "Rescan failed", data.error || "No repo files were changed.");
        return;
      }
      invalidateHandoffs(node.id);

      await fetchState(false);
      showToast(
        "blue",
        `Rescanned ${node.name} from disk`,
        "Refreshed indexed file and code metadata. No repository files were written."
      );
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  /**
   * Switches between Live API and offline Local Synthesis (`replay`), clearing
   * cached handoffs so the next compilation uses the newly chosen mode.
   */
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

  /**
   * Shared PM Global Rules mutator (`add` / `update` / `delete`) backing
   * `PmAdminRulesModal`. Bumps Brain `contextVersion`, invalidates all handoffs,
   * refreshes state, and notifies the user with an amber broadcast toast.
   */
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

      await fetchState(false);
      showToast(
        "amber",
        `${title} → Rules v${data.globalContext.contextVersion}`,
        `Posted to Space and queued for all ${data.nodes.length} local agent pods via MCP.`
      );
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  /** Triggers an MCP sync & PM rule ACK for a single pod (`POST /api/mcp/sync`). */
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

      await fetchState(false);
      showToast(
        "blue",
        `${data.node.name} synced via MCP`,
        `Auto-ACKed PM Rules v${data.syncedRuleVersion}.`
      );
    },
    [fetchState, invalidateHandoffs, showToast]
  );

  /** Iterates through every pod behind `globalContext.contextVersion` and ACKs them sequentially via MCP. */
  const handleSyncAllPodsViaMcp = useCallback(async () => {
    if (!state) return;
    const pending = state.nodes.filter(
      (n) =>
        n.status === "rule_update" ||
        n.ackedContextVersion < state.globalContext.contextVersion
    );
    const results: boolean[] = [];
    for (const pod of pending) {
      const response = await fetch("/api/mcp/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: pod.id }),
      });
      results.push(response.ok);
    }
    invalidateHandoffs();

    await fetchState(false);
    const succeeded = results.filter(Boolean).length;
    showToast(
      succeeded === pending.length ? "blue" : "amber",
      `${succeeded}/${pending.length} sync requests succeeded`,
      succeeded === pending.length ? `Rules v${state.globalContext.contextVersion} sync was recorded.` : "Some pods did not sync. Check their status and retry."
    );
  }, [fetchState, invalidateHandoffs, showToast, state]);

  /** Persists a rejected approach ("dead end") into permanent DO NOT REPEAT memory (`POST /api/node/ruled-out`). */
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

      await fetchState(false);
      showToast(
        "blue",
        "Dead end saved",
        "Added to permanent DO NOT REPEAT guardrails across MCP handoffs."
      );
    },
    [currentPersona.name, fetchState, invalidateHandoffs, showToast]
  );

  /**
   * Compiles a Dual-Mode Handoff package (`POST /api/handoff`) for `nodeId`.
   * Uses a per-node monotonic request ID (`handoffReqIdRef`) to guard against
   * race conditions if a newer compilation or `invalidateHandoffs()` occurred
   * while this network request was in flight.
   */
  const handleCompileHandoff = useCallback(
    async (nodeId: string, force = false): Promise<HandoffPackage | null> => {
      // Capture a unique sequence token for this pod before entering async flight.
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
        // Race-condition guard: drop stale response if invalidated or superseded.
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
        // Also ignore network errors for superseded/invalidated requests.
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

  /** Resets the local SQLite workspace (`POST /api/reset`) to either the 5-pod baseline or an empty slate. */
  const handleResetWorkspace = useCallback(
    async (profile: "real_repos" | "empty") => {
      setIsResetting(true);
      try {
        const res = await fetch("/api/reset", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seedProfile: profile, confirm: true }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          showToast("red", "Reset failed", data.error || "Workspace was not reset.");
          return;
        }
        invalidateHandoffs();

        await fetchState(false);
        setActiveSpaceId("space-core");
        if (profile === "real_repos") { setSelectedPodId("sync-engine"); setUseLocalCli(false); setExecutionMode("replay"); }
        setActiveThreadId(null);
        setCenterTab(profile === "empty" ? "messages" : "context");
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

  /**
   * Force-compiles a live Dual-Mode Handoff for the currently selected pod and
   * posts its condensed Human Brief into the active Space as a highlighted
   * `Baton Brain` message (`highlight: "handoff"`).
   */
  const handleShareHandoffInSpace = useCallback(async () => {
    if (!state || state.nodes.length === 0) return;
    const targetPod =
      state.nodes.find((n) => n.id === selectedPodId) || state.nodes[0];
    const pkg = await handleCompileHandoff(targetPod.id, true);
    if (!pkg) return;

    const summaryBody = [
      `**${pkg.replayed ? "Local Synthesis" : "Live API"} Handoff — ${targetPod.name} (PM Rules v${pkg.contextVersion})**`,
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

    await fetchState(false);
    showToast("blue", `Shared handoff for ${targetPod.name}`, pkg.replayed ? "Generated by local synthesis; no live code verification." : "Generated using the configured model.");
  }, [activeSpaceId, executionMode, fetchState, handleCompileHandoff, selectedPodId, showToast, state]);

  // Initial full-screen splash while the first `/api/state` snapshot loads.
  if (loading && !state && !initialLoadError) {
    return (
      <div className="h-screen w-screen bg-white flex flex-col items-center justify-center gap-2.5 text-[#111114]">
        <Loader2 className="w-6 h-6 text-[#FE2C55] animate-spin" aria-hidden="true" />
        <div role="status" className="text-xs font-medium text-[#6E6E77]">
          Connecting to workspace…
        </div>
      </div>
    );
  }

  if (!state) {
    return <main className="h-screen w-screen flex flex-col items-center justify-center gap-3 bg-white p-6 text-center"><h1 className="text-lg font-semibold text-[#111114]">Workspace unavailable</h1><p role="alert" className="max-w-md text-sm text-[#6E6E77]">{initialLoadError || "The workspace could not be loaded."}</p><button type="button" onClick={() => { setLoading(true); setInitialLoadError(null); void fetchState(false); }} className="rounded-xl bg-[#111114] px-4 py-2 text-sm font-medium text-white">Retry</button></main>;
  }

  // Derived active Space, message list, open thread record, member count (Brain + human/agent pairs), and local CLI availability.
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
    <div className="h-screen w-screen flex flex-col bg-white text-[#111114] overflow-hidden">
      {/* Subtle chromatic brand accent bar */}
      <div className="baton-chromatic-bar w-full shrink-0" />
      <div className="flex shrink-0 items-center justify-between border-b border-[#E8E8EC] bg-[#F7F7F8] px-3 py-2 md:hidden">
        <button type="button" aria-expanded={channelsOpen} aria-controls="channels"
          onClick={() => setChannelsOpen((visible) => !visible)}
          className="inline-flex items-center gap-2 text-sm font-semibold">
          {channelsOpen ? <X size={17} /> : <Menu size={17} />} Channels
        </button>
        <button type="button" aria-haspopup="dialog"
          onClick={() => { setChannelsOpen(false); setConnectMcpDialogOpen(true); }}
          className="rounded-lg border border-black/[0.08] bg-white px-3 py-2 text-xs font-medium">
          Connect MCP
        </button>
      </div>
      {disconnected && <div role="status" className="shrink-0 bg-amber-100 px-4 py-2 text-center text-xs text-amber-950">
        Connection lost. Showing the last saved view. <button type="button" className="underline" onClick={() => void fetchState(false)}>Retry now</button>
      </div>}
      <div className="baton-layout flex-1 min-h-0 flex overflow-hidden">
      {/* Pane 1 & 2: Left Icon Rail (52px) + Spaces List Sidebar (208px) */}
      <div id="channels" className={channelsOpen ? "shrink-0 max-md:w-full" : "hidden shrink-0 md:block"}>
        <SpacesSidebar
          spaces={state.spaces}
          activeSpaceId={activeSpace?.id || ""}
          onSelectSpace={(id) => {
            setChannelsOpen(false);
            setActiveSpaceId(id);
            setCenterTab("messages");
          }}
          onCreateSpace={async (name) => { await handleCreateSpace(name); setChannelsOpen(false); }}
          activeRailMode={railMode}
          onChangeRailMode={(mode) => { setChannelsOpen(false); setRailMode(mode); }}
          globalContext={state.globalContext}
          nodes={state.nodes}
          currentPersona={currentPersona}
          personas={PERSONAS}
          onChangePersona={setCurrentPersona}
          onOpenMcpModal={() => setMcpModalOpen(true)}
          onOpenConnectMcp={() => setConnectMcpDialogOpen(true)}
          onOpenPmRulesModal={() => setPmRulesModalOpen(true)}
          demoMode={state.demoMode}
        />
      </div>

      {/* Pane 3: Flexible Center Stage (Spaces Chat/Context, React Flow Graph, or Mermaid View) */}
      <div className={`flex-1 flex flex-col min-w-0 bg-white ${channelsOpen ? "max-md:hidden" : ""}`}>
        {railMode === "spaces" && activeSpace ? (
          <>
            {/* Space Top Header: Title/Visibility, PM Rules badge, Reset menu, Members toggle, and Underlined Tabs */}
            <header className="px-5 pt-3 border-b border-[#E8E8EC] bg-white shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <h1 className="text-[16px] font-semibold text-[#111114] tracking-[-0.01em] truncate">
                    {activeSpace.name}
                  </h1>
                  <span className="hidden md:block text-xs text-[#9898A3] shrink-0">
                    {activeSpace.visibility}
                  </span>
                </div>

                {/* Right Compact Controls (PM Rules pill, Reset Workspace dropdown, Members toggle) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPmRulesModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] text-[11.5px] font-medium text-[#92400E] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Shield className="w-3.5 h-3.5 text-[#D97706]" />
                    <span>{`Rules v${state.globalContext.contextVersion}`}</span>
                  </button>

                  {/* Workspace Reset Profile Dropdown */}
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
                      <div className="absolute right-0 mt-1.5 w-60 rounded-2xl bg-white border border-black/[0.09] shadow-[0_12px_36px_rgba(0,0,0,0.12)] p-1.5 z-50">
                        <div className="px-2.5 py-1 text-[10.5px] font-medium text-[#6E6E77]">
                          Workspace Mode
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setResetMenuOpen(false);
                            if (window.confirm("Reset this workspace to a clean slate? Current sample activity will be removed.")) void handleResetWorkspace("empty");
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs text-[#111114] hover:bg-[#F4F4F5] cursor-pointer"
                        >
                          <div className="font-medium">
                            Clean Onboarding Slate (Default)
                          </div>
                          <div className="text-[11px] text-[#6E6E77]">
                            Start fresh for AI agent MCP invites or optional repo setup
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetMenuOpen(false);
                            if (window.confirm("Replace the current workspace with the five-pod sample? Current activity will be removed.")) void handleResetWorkspace("real_repos");
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-xl text-xs text-[#111114] hover:bg-[#F4F4F5] cursor-pointer"
                        >
                          <div className="font-medium">
                            5-Pod Sample Workspace (Optional)
                          </div>
                          <div className="text-[11px] text-[#6E6E77]">
                            Pre-populated multi-pod showcase &amp; rules v4
                          </div>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Right-hand Members Pane Toggle Pill */}
                  <button
                    type="button"
                    onClick={() => setMembersOpen((v) => !v)}
                    aria-label="Toggle Members panel"
                    aria-expanded={membersOpen}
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

              {/* Underlined Space Sub-Tabs (Messages | Context & Handoff) */}
              <div className="flex items-center gap-5 mt-2.5 text-[13px]">
                <button
                  type="button"
                  onClick={() => setCenterTab("messages")}
                  className={`pb-2 border-b-2 font-medium transition-colors cursor-pointer ${
                    centerTab === "messages"
                      ? "border-[#FE2C55] text-[#111114]"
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
                      ? "border-[#FE2C55] text-[#111114]"
                      : "border-transparent text-[#6E6E77] hover:text-[#111114]"
                  }`}
                >
                  Context &amp; Handoff
                </button>
              </div>
            </header>

            {/* Active Space Body: Live Chat Stream vs. Dual-Mode Context & Handoff Tab */}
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
                onLoadSampleWorkspace={() => handleResetWorkspace("real_repos")}
                onOpenMcpModal={() => setMcpModalOpen(true)}
                onOpenThread={(id) => setActiveThreadId(id)}
                onSendMessage={handleSendMessage}
                onRunAgentResponse={handleRunAgentResponse}
                onShareHandoffInSpace={handleShareHandoffInSpace}
                onSyncAllPodsViaMcp={handleSyncAllPodsViaMcp}
                evidenceDraft={evidenceDraft}
                demoMode={state.demoMode}
              />
            ) : (
              <ContextHandoffTab
                globalContext={state.globalContext}
                nodes={state.nodes}
                tasks={state.tasks || []}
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
                demoMode={state.demoMode}
                onReplyPeerQuestion={handleReplyPeerQuestion}
                onConfirmTask={handleConfirmTask}
                onRequestEvidence={(question) => { setCenterTab("messages"); setEvidenceDraft({ id: Date.now(), text: `@${question.fromNodeId} Please provide evidence for “${question.subject}”: include the relevant file path and line range or the test output that supports your answer.` }); }}
              />
            )}
          </>
        ) : railMode === "graph" ? (
          /* Center Stage Alternate View: Interactive React Flow Parallel Pods Graph */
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
              setActiveSpaceId("space-core");
              setCenterTab("messages");
            }}
            onSyncAllPodsViaMcp={handleSyncAllPodsViaMcp}
            onResetToSeeded={() => void handleResetWorkspace("real_repos")}
          />
        ) : (
          /* Center Stage Alternate View: Sandboxed Live Mermaid Architecture SVG */
          <MermaidView
            diagram={state.mermaidDiagram}
            contextVersion={state.globalContext.contextVersion}
          />
        )}
      </div>

      {/* Pane 4A: Right Thread Slide-Out Pane (308px, visible only in Space Messages mode) */}
      {railMode === "spaces" && centerTab === "messages" && activeThreadMessage && (
        <div className="baton-thread-pane"><ThreadPane
          message={activeThreadMessage}
          nodes={state.nodes}
          currentPersona={currentPersona}
          useLocalCli={useLocalCli}
          onToggleUseLocalCli={() => setUseLocalCli((v) => !v)}
          hasLocalCli={hasLocalCli}
          onClose={() => setActiveThreadId(null)}
          onReply={handleThreadReply}
          onRunAgentResponse={handleRunAgentResponse}
        /></div>
      )}

      {/* Pane 4B: Right Members Tree Pane (232px, Organization Brain + People & Agents) */}
      {membersOpen && (
        <div className="baton-members-pane"><MembersPane
          globalContext={state.globalContext}
          demoMode={state.demoMode}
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
        /></div>
      )}
      </div>

      {/* Global Overlays: PM Admin Rules Modal & Local Repo / CLI Quickstart Modal */}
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
        authEnabled={Boolean(state.authEnabled)}
        runtimeStatus={state.runtimeStatus}
        onReposConnected={handleReposConnected}
      />
      <ConnectMcpDialog open={connectMcpDialogOpen} onClose={() => setConnectMcpDialogOpen(false)} />

      {/* Ephemeral Bottom-Right Status Toast */}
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
