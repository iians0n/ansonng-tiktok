"use client";

/**
 * ============================================================================
 * FILE: src/components/chat/ContextHandoffTab.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   The "Context & Handoff" center-stage tab inside a Baton Space. Combines:
 *   1. Org-wide PM Global Rules summary + MCP sync status & admin trigger.
 *   2. Pod selector + Live Disk Repo File Browser (`GET /api/repos/files`) for
 *      pods bound to real folders on disk, with rescanning and inline code view.
 *   3. Dual-Mode Handoff Compiler switching between `<30s Human Brief` (with
 *      inline DO NOT REPEAT dead-end logging) and copyable/downloadable
 *      `Agent Context Payload`, plus `Live API` vs. `Local Synthesis` toggle.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - selectedPodId / onSelectPodId / handoffSlots / onCompileHandoff: Controlled
 *     pod selection and handoff compilation cache managed by `BatonApp`.
 *   - Auto-compile useEffect: Invokes `onCompileHandoff(activeNode.id, false)`
 *     strictly when `handoffSlot.status === "idle"` to avoid error retry loops.
 *   - Disk file listing useEffect + handleOpenDiskFile + handleRescan: Fetch
 *     live repository file trees and individual file contents directly from
 *     `GET /api/repos/files` (with `cancelled` unmount/pod-switch guard).
 *   - handleSaveDeadEnd / handleSyncAll / handleCopyPayload / handleDownload:
 *     Local action wrappers managing loading states and clipboard timeout cleanup.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing the PM Rules card, live disk file viewer UX, Human Brief cards,
 *     Agent Context Payload viewer, or inline dead-end logging form.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing handoff compilation race-condition guards or caching logic
 *     (handled in `BatonApp.handleCompileHandoff` / `invalidateHandoffs`).
 *   - Changing file-reading security checks or truncation limits (handled
 *     server-side in `GET /api/repos/files`).
 *   - Keep the Fluid Functionalism light palette (`#FAFAFB` scroll canvas,
 *     `bg-white` cards, rose DO NOT REPEAT surface, blue Next Step callout).
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/BatonApp.tsx` (when `centerTab === "context"`).
 *   - Calls: `GET /api/repos/files` directly for live disk inspection, plus
 *     parent callbacks (`onCompileHandoff`, `onAddRuledOut`, `onSyncAllPodsViaMcp`,
 *     `onRescanRepo`, `onOpenPmRulesModal`, `onOpenConnectModal`).
 * ============================================================================
 */

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FolderGit2,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AgentTask,
  DomainNode,
  ExecutionMode,
  GlobalContext,
  HandoffPackage,
  LlmStatus,
} from "@/lib/types";
import type { HandoffSlot } from "../NodeContextDrawer";
import { AgentAvatar, inferAgentKind, renderRichChatBody } from "./AgentAvatar";

/** Props passed from `BatonApp` into the Context & Handoff workspace tab. */
interface ContextHandoffTabProps {
  /** Current Brain global rules and `contextVersion`. */
  globalContext: GlobalContext;
  /** All registered workspace pods selectable for inspection & handoff. */
  nodes: DomainNode[];
  /** Delegated agent-to-agent and human-to-agent tasks persisted in SQLite. */
  tasks: AgentTask[];
  /** Currently inspected pod ID. */
  selectedPodId: string;
  /** Updates the inspected pod ID in `BatonApp`. */
  onSelectPodId: (id: string) => void;
  /** Active compilation mode (`live` API vs. offline `replay` Local Synthesis). */
  executionMode: ExecutionMode;
  /** Server-reported LLM API key availability & configured provider/model. */
  llmStatus: LlmStatus;
  /** Switches `executionMode` (also invalidates cached handoffs in `BatonApp`). */
  onChangeMode: (mode: ExecutionMode) => void;
  /** One-click fallback from a failed Live API handoff to `replay` mode. */
  onSwitchToReplay: () => void;
  /** Per-pod handoff compilation state map keyed by `nodeId`. */
  handoffSlots: Record<string, HandoffSlot>;
  /** Triggers `/api/handoff` compilation (with `force=true` for manual Recompile). */
  onCompileHandoff: (
    nodeId: string,
    force?: boolean
  ) => Promise<HandoffPackage | null>;
  /** Saves a new DO NOT REPEAT dead-end entry for the selected pod. */
  onAddRuledOut: (
    nodeId: string,
    approach: string,
    reasonRejected: string
  ) => Promise<void>;
  /** Opens `PmAdminRulesModal` for editing global constraints. */
  onOpenPmRulesModal: () => void;
  /** Syncs all pods behind the latest PM Rules version via `/api/mcp/sync`. */
  onSyncAllPodsViaMcp: () => Promise<void>;
  /** Re-runs `/api/repos/connect` on a disk-bound pod to harvest fresh code metadata. */
  onRescanRepo: (node: DomainNode) => Promise<void>;
  /** Opens `CliQuickstartModal` to connect a real local folder on disk. */
  onOpenConnectModal: () => void;
}

/**
 * Center-stage Context & Handoff workbench displaying PM Global Rules, a live
 * local-disk file viewer for connected repos, and the Dual-Mode Handoff Compiler.
 */
export function ContextHandoffTab({
  globalContext,
  nodes,
  tasks,
  selectedPodId,
  onSelectPodId,
  executionMode,
  llmStatus,
  onChangeMode,
  onSwitchToReplay,
  handoffSlots,
  onCompileHandoff,
  onAddRuledOut,
  onOpenPmRulesModal,
  onSyncAllPodsViaMcp,
  onRescanRepo,
  onOpenConnectModal,
}: ContextHandoffTabProps) {
  /** Active handoff output view: scannable Human Brief vs. raw Agent Payload markdown. */
  const [handoffFormat, setHandoffFormat] = useState<"human" | "agent">("human");
  /** Visual confirmation flag after copying the Agent Payload to clipboard. */
  const [copied, setCopied] = useState(false);
  /** Toggles the inline dead-end form inside the DO NOT REPEAT card. */
  const [showAddDeadEnd, setShowAddDeadEnd] = useState(false);
  /** Draft rejected approach name for logging a new dead end. */
  const [approach, setApproach] = useState("");
  /** Draft rejection reason/evidence for logging a new dead end. */
  const [reason, setReason] = useState("");
  /** Loading lock while saving a dead end via `onAddRuledOut`. */
  const [savingDeadEnd, setSavingDeadEnd] = useState(false);
  /** Loading lock while running "Simulate MCP Sync ACK" across pending pods. */
  const [syncingAll, setSyncingAll] = useState(false);
  /** Relative file paths returned by `GET /api/repos/files?nodeId=...` for disk-bound pods. */
  const [repoFiles, setRepoFiles] = useState<string[]>([]);
  /** True while listing files from disk for the active pod. */
  const [loadingFiles, setLoadingFiles] = useState(false);
  /** Relative path of the currently opened disk file pill, or null. */
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  /** Live file payload returned by `GET /api/repos/files?nodeId=...&path=...`. */
  const [fileContent, setFileContent] = useState<{
    path: string;
    content: string;
    bytes: number;
    truncated: boolean;
  } | null>(null);
  /** True while fetching an individual file's contents from disk. */
  const [loadingFileContent, setLoadingFileContent] = useState(false);
  /** Loading lock while rescanning the active pod's repo on disk. */
  const [rescanning, setRescanning] = useState(false);
  /** Timeout handle used to reset `copied` after 1.8s (cleared on unmount). */
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clean up clipboard confirmation timeout on unmount.
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Resolve active pod (falling back to first pod if `selectedPodId` was deleted/reset).
  const activeNode =
    nodes.find((n) => n.id === selectedPodId) || nodes[0] || null;
  const handoffSlot: HandoffSlot = activeNode
    ? handoffSlots[activeNode.id] || { status: "idle" }
    : { status: "idle" };
  const pkg = handoffSlot.pkg || null;

  // Auto-compile strictly when slot is `"idle"` so error states never trigger infinite retry loops.
  useEffect(() => {
    if (activeNode && handoffSlot.status === "idle") {
      void onCompileHandoff(activeNode.id, false);
    }
  }, [activeNode, handoffSlot.status, onCompileHandoff]);

  // Load real live files from disk whenever the selected pod changes and has a `repoPath`.
  useEffect(() => {
    let cancelled = false;
    setSelectedFile(null);
    setFileContent(null);
    if (!activeNode?.repoPath) {
      setRepoFiles([]);
      return;
    }
    setLoadingFiles(true);
    fetch(`/api/repos/files?nodeId=${encodeURIComponent(activeNode.id)}`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        setRepoFiles(Array.isArray(data?.files) ? data.files : []);
      })
      .catch(() => {
        if (!cancelled) setRepoFiles([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNode?.id, activeNode?.repoPath]);

  /** Reads a specific relative file path directly off local disk via `GET /api/repos/files`. */
  const handleOpenDiskFile = async (relPath: string) => {
    if (!activeNode) return;
    setSelectedFile(relPath);
    setLoadingFileContent(true);
    try {
      const res = await fetch(
        `/api/repos/files?nodeId=${encodeURIComponent(activeNode.id)}&path=${encodeURIComponent(relPath)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        const f = data.file || data;
        setFileContent({
          path: f.path,
          content: f.content,
          bytes: typeof f.bytes === "number" ? f.bytes : f.content?.length || 0,
          truncated: Boolean(f.truncated),
        });
      }
    } finally {
      setLoadingFileContent(false);
    }
  };

  /**
   * Rescans the active pod's local git repo (`onRescanRepo`), refreshes its
   * file listing, and reloads the currently open file preview if one is selected.
   */
  const handleRescan = async () => {
    if (!activeNode?.repoPath || rescanning) return;
    setRescanning(true);
    try {
      await onRescanRepo(activeNode);
      const res = await fetch(
        `/api/repos/files?nodeId=${encodeURIComponent(activeNode.id)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setRepoFiles(Array.isArray(data?.files) ? data.files : []);
      }
      if (selectedFile) {
        await handleOpenDiskFile(selectedFile);
      }
    } finally {
      setRescanning(false);
    }
  };

  /** Pods still awaiting MCP ACK for the latest `globalContext.contextVersion`. */
  const pendingPods = nodes.filter(
    (n) =>
      n.status === "rule_update" ||
      n.ackedContextVersion < globalContext.contextVersion
  );

  /** Copies the compiled Agent Context Payload markdown to the system clipboard. */
  const handleCopyPayload = () => {
    if (!pkg) return;
    navigator.clipboard
      ?.writeText(pkg.agentPayload.systemPromptMarkdown)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  /** Downloads the compiled Agent Context Payload as `baton-handoff-<pod>-v<N>.md`. */
  const handleDownload = () => {
    if (!pkg || !activeNode) return;
    const blob = new Blob([pkg.agentPayload.systemPromptMarkdown], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `baton-handoff-${activeNode.id}-v${pkg.contextVersion}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Saves a new DO NOT REPEAT dead end for the active pod and collapses the inline form. */
  const handleSaveDeadEnd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNode || !approach.trim() || !reason.trim()) return;
    setSavingDeadEnd(true);
    try {
      await onAddRuledOut(activeNode.id, approach.trim(), reason.trim());
      setApproach("");
      setReason("");
      setShowAddDeadEnd(false);
    } finally {
      setSavingDeadEnd(false);
    }
  };

  /** Wraps `onSyncAllPodsViaMcp` with spinner state on the PM Rules card badge. */
  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      await onSyncAllPodsViaMcp();
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-[#FAFAFB] px-6 py-5 space-y-5">
      {/* Section 1: Org-Wide PM Global Rules Card + Pod ACK Status + Admin Modal CTA */}
      <section className="rounded-2xl bg-white border border-black/[0.08] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#D97706]" />
            <h3 className="text-[13.5px] font-semibold text-[#111114]">
              PM Global Rules
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#F4F4F5] text-[#52525B]">
              v{globalContext.contextVersion}
            </span>
            {pendingPods.length === 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#ECFDF5] text-[#047857]">
                <CheckCircle2 className="w-3 h-3" />
                {nodes.length}/{nodes.length} Pods ACKed via MCP
              </span>
            ) : (
              <button
                type="button"
                disabled={syncingAll}
                onClick={() => void handleSyncAll()}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] cursor-pointer"
              >
                <RefreshCw
                  className={`w-3 h-3 ${syncingAll ? "animate-spin" : ""}`}
                />
                <span>
                  {pendingPods.length} pending — Simulate MCP Sync ACK
                </span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenPmRulesModal}
            className="px-3 py-1 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
          >
            Edit PM Rules (Admin)
          </button>
        </div>

        {/* Active Global Constraints 2-Column Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {globalContext.constraints.map((c) => (
            <div
              key={c.id}
              className="rounded-xl bg-[#F7F7F8] border border-black/[0.05] px-3 py-2.5 text-xs text-[#27272A]"
            >
              <span
                className={`inline-block mr-1.5 px-1.5 py-[1px] rounded font-mono text-[10px] font-semibold ${
                  c.severity === "hard"
                    ? "bg-[#FEF3C7] text-[#B45309]"
                    : "bg-[#EFF6FF] text-[#1D4ED8]"
                }`}
              >
                {c.severity.toUpperCase()}
              </span>
              {c.rule}
            </div>
          ))}
        </div>
      </section>

      {/* Section 1.5: Live Agent-to-Agent Delegated Tasks (`baton_delegate_task` / `baton_complete_task`) */}
      {tasks.length > 0 && (
        <section className="rounded-2xl bg-white border border-black/[0.08] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FE2C55]" />
              <h3 className="text-[13.5px] font-semibold text-[#111114]">
                Delegated Agent Tasks
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#FFF1F4] text-[#E11D48]">
                {tasks.filter((t) => t.status === "completed").length}/{tasks.length} completed
              </span>
            </div>
            <span className="text-[11px] text-[#6E6E77] font-mono">
              baton_delegate_task → baton_complete_task
            </span>
          </div>

          <div className="space-y-2">
            {tasks.slice(0, 8).map((task) => {
              const statusStyle =
                task.status === "completed"
                  ? "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
                  : task.status === "blocked"
                    ? "bg-[#FFF1F4] text-[#E11D48] border-[#FECDD3]"
                    : task.status === "in_progress"
                      ? "bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]"
                      : "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]";
              return (
                <div
                  key={task.id}
                  className="rounded-xl bg-[#FAFAFB] border border-black/[0.06] px-3.5 py-2.5 space-y-1 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#111114]">
                      {task.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10.5px] font-mono font-medium ${statusStyle}`}
                    >
                      {task.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6E6E77]">
                    <span className="font-medium text-[#27272A]">{task.fromLabel}</span>{" "}
                    →{" "}
                    <span className="font-medium text-[#27272A]">{task.toLabel}</span>
                  </div>
                  {task.resultSummary ? (
                    <p className="text-[11.5px] text-[#27272A] leading-relaxed pt-0.5">
                      {task.resultSummary}
                    </p>
                  ) : (
                    <p className="text-[11.5px] text-[#52525B] leading-relaxed pt-0.5">
                      {task.instructions}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Section 2: Pod Selector, Live Disk Repo Inspector, and Dual-Mode Handoff Compiler */}
      {activeNode ? (
        <section className="rounded-2xl bg-white border border-black/[0.08] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4">
          {/* Pod Selector Pill Bar (green dot indicates a real local disk repo) */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#F0F0F3]">
            <div>
              <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[#111114]">
                <Sparkles className="w-4 h-4 text-[#2563EB]" />
                <span>Dual-Mode Handoff &amp; Live Pod Context</span>
              </div>
              <p className="text-xs text-[#6E6E77] mt-0.5">
                Pick up where any human or agent left off in under 30 seconds,
                with live peer Q&amp;As and DO NOT REPEAT dead ends included.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {nodes.map((n) => {
                const selected = n.id === activeNode.id;
                const shortAgent = n.activeAgent.replace(/\s*\(MCP\)$/i, "");
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectPodId(n.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]"
                        : "bg-white border-black/[0.08] text-[#52525B] hover:bg-[#F7F7F8]"
                    }`}
                  >
                    <AgentAvatar
                      name={shortAgent}
                      type="agent"
                      agentKind={inferAgentKind(shortAgent)}
                      size="xs"
                    />
                    <span>{n.name}</span>
                    {n.repoPath && (
                      <span
                        title={`Live disk repo: ${n.repoPath}`}
                        className="w-1.5 h-1.5 rounded-full bg-[#10B981]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subsection 2A: Real Local Filesystem Repo Inspector (or Connect Folder prompt) */}
          {activeNode.repoPath ? (
            <div className="rounded-xl bg-[#F7F7F8] border border-black/[0.07] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[10.5px] font-semibold text-[#047857] shrink-0">
                    <FolderGit2 className="w-3 h-3" />
                    <span>Live Disk Repo</span>
                  </span>
                  <code className="text-[11px] font-mono text-[#52525B] truncate">
                    {activeNode.repoPath}
                  </code>
                </div>
                <button
                  type="button"
                  disabled={rescanning}
                  onClick={() => void handleRescan()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-[#EFEFF2] border border-black/[0.08] text-[11px] font-medium text-[#111114] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${rescanning ? "animate-spin" : ""}`}
                  />
                  <span>Rescan Disk</span>
                </button>
              </div>

              {/* Clickable File List Pills (capped to first 24 harvested paths) */}
              {loadingFiles ? (
                <div className="text-[11px] text-[#6E6E77] flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Listing files from disk…</span>
                </div>
              ) : repoFiles.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {repoFiles.slice(0, 24).map((rel) => {
                    const active = selectedFile === rel;
                    return (
                      <button
                        key={rel}
                        type="button"
                        onClick={() => void handleOpenDiskFile(rel)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                          active
                            ? "bg-[#18181B] border-[#18181B] text-white"
                            : "bg-white border-black/[0.08] text-[#27272A] hover:border-[#2563EB]/50 hover:text-[#1D4ED8]"
                        }`}
                      >
                        {rel}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-[11px] text-[#6E6E77]">
                  No readable text files detected in this folder.
                </div>
              )}

              {/* Live File Content Loading / Readout Panel */}
              {loadingFileContent && (
                <div className="text-[11px] text-[#6E6E77] flex items-center gap-1.5 pt-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Reading {selectedFile} directly from disk…</span>
                </div>
              )}

              {fileContent && !loadingFileContent && (
                <div className="rounded-xl bg-white border border-black/[0.08] overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-[#F0F0F3] bg-[#FAFAFB] flex items-center justify-between text-[11px] font-mono text-[#52525B]">
                    <span>{fileContent.path}</span>
                    <span>
                      {fileContent.bytes} bytes · live from disk
                      {fileContent.truncated ? " (truncated)" : ""}
                    </span>
                  </div>
                  <pre className="p-3 text-[11px] font-mono text-[#18181B] whitespace-pre-wrap break-words max-h-64 overflow-y-auto leading-relaxed">
                    {fileContent.content}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[#FAFAFB] border border-dashed border-black/[0.1] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E77]">
              <span>
                This pod is running from workspace metadata. Connect a real
                local folder on disk to browse files &amp; run live code scans.
              </span>
              <button
                type="button"
                onClick={onOpenConnectModal}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#F4F4F5] border border-black/[0.09] text-[11px] font-medium text-[#111114] cursor-pointer"
              >
                Connect Local Folder
              </button>
            </div>
          )}

          {/* Subsection 2B: Handoff Format Switcher + Execution Mode Toggle + Copy/Download Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 bg-[#F4F4F5] p-0.5 rounded-xl">
              <button
                type="button"
                onClick={() => setHandoffFormat("human")}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors cursor-pointer ${
                  handoffFormat === "human"
                    ? "bg-white text-[#111114] shadow-xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                Human Brief (&lt;30s)
              </button>
              <button
                type="button"
                onClick={() => setHandoffFormat("agent")}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors cursor-pointer ${
                  handoffFormat === "agent"
                    ? "bg-white text-[#111114] shadow-xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                Agent Context Payload
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Honest Live API / Offline Local Synthesis Toggle */}
              <div
                className="flex items-center bg-[#F4F4F5] p-0.5 rounded-lg text-[11px] font-medium"
                title={
                  llmStatus.configured
                    ? `Live LLM configured: ${llmStatus.provider}/${llmStatus.model}`
                    : "No API key set in .env.local — Local Synthesis runs offline with zero setup"
                }
              >
                <button
                  type="button"
                  onClick={() => onChangeMode("live")}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                    executionMode === "live"
                      ? "bg-white text-[#1D4ED8] shadow-2xs"
                      : "text-[#6E6E77] hover:text-[#111114]"
                  }`}
                >
                  Live API{!llmStatus.configured ? " ⚠" : ""}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeMode("replay")}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                    executionMode === "replay"
                      ? "bg-white text-[#111114] shadow-2xs"
                      : "text-[#6E6E77] hover:text-[#111114]"
                  }`}
                >
                  Local Synthesis
                </button>
              </div>

              <button
                type="button"
                disabled={handoffSlot.status === "loading"}
                onClick={() => void onCompileHandoff(activeNode.id, true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F4F4F5] hover:bg-[#EBEBEF] text-xs font-medium text-[#3F3F46] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    handoffSlot.status === "loading" ? "animate-spin" : ""
                  }`}
                />
                <span>Recompile</span>
              </button>
              {pkg && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyPayload}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#34D399]" />
                        <span>Copied Payload</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Agent Payload</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    title="Download Markdown"
                    className="p-1.5 rounded-lg bg-[#F4F4F5] hover:bg-[#EBEBEF] text-[#52525B] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Compilation Loading State */}
          {handoffSlot.status === "loading" && !pkg && (
            <div className="py-10 flex flex-col items-center gap-2 text-xs text-[#6E6E77]">
              <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin" />
              <span>Compiling live handoff for {activeNode.name}…</span>
            </div>
          )}

          {/* Compilation Error Banner with 1-Click Fallback to Local Synthesis */}
          {handoffSlot.status === "error" && (
            <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] p-4 text-xs text-[#9F1239] space-y-2">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" />
                <span>Handoff Compilation Blocked</span>
              </div>
              <p>{handoffSlot.error}</p>
              {executionMode === "live" && (
                <button
                  type="button"
                  onClick={onSwitchToReplay}
                  className="px-3 py-1 rounded-lg bg-[#18181B] text-white font-medium cursor-pointer"
                >
                  Switch to Recorded Run
                </button>
              )}
            </div>
          )}

          {/* Subsection 2C: Human Brief 4-Card Grid (Goal, Next Step, Locked Decisions, Dead Ends) */}
          {pkg && handoffFormat === "human" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[#F7F7F8] border border-black/[0.05] p-3.5 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#2563EB]">
                  1. Current Goal
                </div>
                <div className="text-[13px] text-[#111114] leading-relaxed">
                  {renderRichChatBody(pkg.humanBrief.currentGoal)}
                </div>
              </div>

              <div className="rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] p-3.5 space-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">
                  Immediate Next Step
                </div>
                <div className="text-[13px] text-[#111114] leading-relaxed font-medium">
                  {renderRichChatBody(pkg.humanBrief.immediateNextStep)}
                </div>
              </div>

              <div className="rounded-xl bg-[#F7F7F8] border border-black/[0.05] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#52525B] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Locked Contracts &amp; Decisions</span>
                </div>
                <ul className="space-y-1 text-xs text-[#27272A]">
                  {pkg.humanBrief.whatIsLocked.map((item, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span>•</span>
                      <span>{renderRichChatBody(item)}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* DO NOT REPEAT Dead-Ends Card with Inline Logging Form */}
              <div className="rounded-xl bg-[#FFF1F2] border border-[#FFE4E6] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[#BE123C] flex items-center gap-1">
                    <Ban className="w-3.5 h-3.5" />
                    <span>DO NOT REPEAT (Dead Ends)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddDeadEnd((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#BE123C] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Log</span>
                  </button>
                </div>

                {showAddDeadEnd && (
                  <form onSubmit={handleSaveDeadEnd} className="space-y-1.5 pt-1">
                    <input
                      type="text"
                      required
                      value={approach}
                      onChange={(e) => setApproach(e.target.value)}
                      placeholder="Rejected approach…"
                      className="w-full rounded-lg bg-white border border-black/[0.1] px-2.5 py-1.5 text-xs text-[#111114] focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Why it failed…"
                      className="w-full rounded-lg bg-white border border-black/[0.1] px-2.5 py-1.5 text-xs text-[#111114] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={savingDeadEnd}
                      className="px-3 py-1 rounded-lg bg-[#BE123C] text-white text-[11px] font-medium cursor-pointer"
                    >
                      {savingDeadEnd ? "Saving…" : "Save Dead End"}
                    </button>
                  </form>
                )}

                <ul className="space-y-1 text-xs text-[#881337]">
                  {pkg.humanBrief.doNotRepeat.map((d, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span>✕</span>
                      <span>{renderRichChatBody(d)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Subsection 2D: Raw Agent Context Payload Markdown Output */}
          {pkg && handoffFormat === "agent" && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs text-[#6E6E77] font-mono">
                <FileCode2 className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>
                  baton-handoff-{activeNode.id}-v{pkg.contextVersion}.md
                </span>
              </div>
              <pre className="rounded-xl bg-[#F7F7F8] border border-black/[0.08] p-4 text-[11.5px] font-mono text-[#18181B] whitespace-pre-wrap leading-relaxed max-h-[380px] overflow-auto">
                {pkg.agentPayload.systemPromptMarkdown}
              </pre>
            </div>
          )}
        </section>
      ) : (
        /* Empty Workspace Fallback when Zero Pods Are Connected */
        <div className="rounded-2xl bg-white border border-black/[0.08] p-8 text-center text-xs text-[#6E6E77]">
          No local agent pods connected yet. Click <strong>Connect Local Agent</strong> to wire a repo with <code className="font-mono">baton init .</code>.
        </div>
      )}
    </div>
  );
}
