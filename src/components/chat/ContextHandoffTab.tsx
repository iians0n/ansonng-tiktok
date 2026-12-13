"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
import sampleDocSyncedSchema from "../../../data/doc.synced.v2.schema.json";
import type {
  AgentTask,
  DomainNode,
  PeerMessage,
  ExecutionMode,
  GlobalContext,
  HandoffPackage,
  LlmStatus,
} from "@/lib/types";
import type { HandoffSlot } from "../handoff-types";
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
  demoMode: boolean;
  onReplyPeerQuestion: (messageId: string, reply: string) => Promise<boolean>;
  onConfirmTask: (task: AgentTask) => Promise<boolean>;
  onRequestEvidence: (question: PeerMessage) => void;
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
  demoMode,
  onReplyPeerQuestion,
  onConfirmTask,
  onRequestEvidence,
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
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const [peerDrafts, setPeerDrafts] = useState<Record<string, string>>({});
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [acceptingTask, setAcceptingTask] = useState<string | null>(null);
  const fileRequestRef = useRef(0);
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
    ++fileRequestRef.current;
    setSelectedFile(null);
    setFileContent(null);
    setFileReadError(null);
    setRepoFiles([]);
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
    const requestId = ++fileRequestRef.current;
    const nodeId = activeNode.id;
    setSelectedFile(relPath);
    setFileContent(null);
    setFileReadError(null);
    setLoadingFileContent(true);
    try {
      const res = await fetch(
        `/api/repos/files?nodeId=${encodeURIComponent(activeNode.id)}&path=${encodeURIComponent(relPath)}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error(`File preview failed (${res.status})`);
      const data = await res.json();
      const f = data.file || data;
      if (fileRequestRef.current === requestId && activeNode.id === nodeId) setFileContent({
          path: f.path,
          content: f.content,
          bytes: typeof f.bytes === "number" ? f.bytes : f.content?.length || 0,
          truncated: Boolean(f.truncated),
        });
    } catch (error) {
      if (fileRequestRef.current === requestId) setFileReadError(error instanceof Error ? error.message : "Could not load this file.");
    } finally {
      if (fileRequestRef.current === requestId) setLoadingFileContent(false);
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
  const podTasks = tasks.filter((task) => task.fromNodeId === activeNode?.id || task.toNodeId === activeNode?.id);
  const openQuestions = (pkg?.openQuestions || []).filter((question) => question.status === "open" && (question.toNodeId === activeNode?.id || question.toNodeId === "all"));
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
      <nav aria-label="Workspace shortcuts" className="flex justify-end gap-2 text-xs">
        <Link href="/team" className="rounded-lg border border-black/[0.08] bg-white px-3 py-1.5 font-medium text-[#3F3F46] hover:bg-[#F4F4F5]">Team chat</Link>
        <Link href="/team?connect=1" className="rounded-lg bg-[#111114] px-3 py-1.5 font-medium text-white hover:bg-[#FE2C55]">Connect MCP</Link>
      </nav>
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
      {podTasks.length > 0 && activeNode && (
        <section className="rounded-2xl bg-white border border-black/[0.08] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FE2C55]" />
              <h3 className="text-[13.5px] font-semibold text-[#111114]">
                Delegated Agent Tasks
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium bg-[#FFF1F4] text-[#E11D48]">
                {podTasks.filter((t) => t.status === "completed").length}/{podTasks.length} complete
              </span>
            </div>
            <span className="text-[11px] text-[#6E6E77] font-mono">
              baton_delegate_task → baton_complete_task
            </span>
          </div>

          <div className="space-y-2">
            {podTasks.slice(0, 8).map((task) => {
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
                    <code className="mr-2">{task.id}</code>
                    <span className="font-medium text-[#27272A]">{task.fromLabel}</span>{" "}
                    →{" "}
                    <span className="font-medium text-[#27272A]">{task.toLabel}</span>
                  </div>
                  {task.expectedContract && <p>Expected contract · {task.expectedContract}</p>}
                  {task.resultSummary && <p className="text-zinc-600">{task.instructions}</p>}
                  {task.resultSummary ? (
                    <p className="text-[11.5px] text-[#27272A] leading-relaxed pt-0.5">
                      {task.status === "in_progress" ? "Report received · unverified: " : "Report: "}{task.resultSummary}
                    </p>
                  ) : (
                    <p className="text-[11.5px] text-[#52525B] leading-relaxed pt-0.5">
                      {task.instructions}
                    </p>
                  )}
                  {task.status === "in_progress" && task.resultSummary && (
                    <button type="button" disabled={acceptingTask === task.id} onClick={async () => { setAcceptingTask(task.id); try { await onConfirmTask(task); } finally { setAcceptingTask(null); } }} className="mt-1 rounded-lg bg-[#111114] px-2.5 py-1.5 text-[11px] font-medium text-white disabled:opacity-50">
                      {acceptingTask === task.id ? "Accepting…" : "Accept report"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {openQuestions.length > 0 && activeNode && (
        <section aria-label="Open handoff questions" className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-3">
          <div><h3 className="text-sm font-semibold text-[#111114]">Needs your answer</h3><p className="mt-1 text-xs text-[#6E6E77]">These questions are still open for {activeNode.name}. Replies resolve only the selected question.</p></div>
          {openQuestions.map((question) => (
            <div key={question.id} className="rounded-xl border border-black/[0.07] bg-white p-3 space-y-2">
              <div className="text-sm font-semibold text-[#111114]">{question.subject}</div>
              <p className="text-xs leading-relaxed text-[#52525B]">{question.body}</p>
              {question.id === "msg-seed-2" && <details className="rounded-lg border border-[#DBEAFE] bg-[#EFF6FF] px-3 py-2"><summary className="cursor-pointer text-[11px] font-semibold text-[#1D4ED8]">View sample schema evidence</summary><p className="mt-1 text-[10px] text-[#52525B]">Bundled sample fixture · data/doc.synced.v2.schema.json. This is sample evidence, not a live repository read.</p><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white p-2 text-[10px] leading-relaxed text-[#27272A]">{JSON.stringify(sampleDocSyncedSchema)}</pre></details>}
              {question.suggestedReply && (
                <div className="space-y-2 rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs">
                  <div className="font-medium">Suggested reply · review before sending</div>
                  <div className="text-zinc-600">{question.suggestionSource}</div>
                  <p className="whitespace-pre-wrap break-words">{question.suggestedReply}</p>
                  <button type="button" className="font-semibold text-blue-800 underline disabled:opacity-50"
                    disabled={Boolean(peerDrafts[question.id]?.trim())}
                    onClick={() => setPeerDrafts(prev => ({...prev, [question.id]:question.suggestedReply || ""}))}>
                    Use suggestion
                  </button>
                </div>
              )}
              <label className="sr-only" htmlFor={`peer-reply-${question.id}`}>Reply to {question.fromPodLabel}</label>
              <textarea id={`peer-reply-${question.id}`} value={peerDrafts[question.id] || ""} onChange={(e) => setPeerDrafts((prev) => ({ ...prev, [question.id]: e.target.value }))} maxLength={1500} rows={2} placeholder={`Reply to ${question.fromPodLabel}…`} className="w-full rounded-lg border border-black/10 bg-white px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-[#2563EB]" />
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] text-[#71717A]">{(peerDrafts[question.id] || "").length}/1500</span><div className="flex gap-2"><button type="button" onClick={() => onRequestEvidence(question)} className="rounded-lg border border-black/10 px-2.5 py-1.5 text-[11px] font-medium text-[#3F3F46]">Request evidence</button><button type="button" disabled={!peerDrafts[question.id]?.trim() || replyingTo === question.id} onClick={async () => { setReplyingTo(question.id); try { if (await onReplyPeerQuestion(question.id, peerDrafts[question.id].trim())) setPeerDrafts((prev) => ({ ...prev, [question.id]: "" })); } finally { setReplyingTo(null); } }} className="rounded-lg bg-[#111114] px-2.5 py-1.5 text-[11px] font-medium text-white disabled:opacity-50">{replyingTo === question.id ? "Sending…" : "Reply to question"}</button></div></div>
            </div>
          ))}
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
          {!demoMode && activeNode.repoPath ? (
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

              {fileReadError && <div role="alert" className="p-3 text-xs text-[#BE123C]">{fileReadError} <button type="button" className="underline" onClick={() => selectedFile && void handleOpenDiskFile(selectedFile)}>Retry</button></div>}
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
          ) : demoMode ? (
            <div className="rounded-xl bg-[#F4F4F5] border border-black/[0.07] px-3.5 py-2.5 text-xs text-[#52525B]">Sample workspace preview · local repository browsing and connection are disabled.</div>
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
                    aria-label={`Download ${activeNode.name} handoff as Markdown`}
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
              <span role="status">Preparing handoff for {activeNode.name}…</span>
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

          {pkg && <div className="rounded-lg border border-black/[0.07] bg-[#FAFAFB] px-3 py-2 text-[11px] text-[#52525B]">Source: {pkg.traceLabel || (pkg.replayed ? "Local synthesis · sample or recorded data" : "Configured API response")} · built {new Date(pkg.generatedAt).toLocaleString()}</div>}
          {pkg?.humanBrief.activeBlockers?.length ? <section aria-label="Current blockers" className="rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3"><h3 className="text-xs font-semibold text-[#9F1239]">Current blockers</h3><ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-[#881337]">{pkg.humanBrief.activeBlockers.map((blocker, index) => <li key={`${activeNode.id}-blocker-${index}`}>{renderRichChatBody(blocker)}</li>)}</ul></section> : null}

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
