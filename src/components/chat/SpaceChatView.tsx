"use client";

/**
 * ============================================================================
 * FILE: src/components/chat/SpaceChatView.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Center-stage live message stream and composer for a Baton Space (rendered
 *   when `centerTab === "messages"`). Displays PM Rule pending-sync banners,
 *   rich human/agent/Brain chat bubbles with embedded inline thread previews,
 *   per-message "Queued in MCP inbox -> Run Agent Now" action strips, live
 *   auto-responding pod typing indicators, and an interactive composer with
 *   `@mention` autocomplete, `+` quick actions/templates, Auto-reply toggle,
 *   and Local CLI toggle.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - space / messages / nodes / globalContext / currentPersona / activeThreadId:
 *     Channel data and highlight state owned by `BatonApp`.
 *   - draftAppendToken: One-shot token from `MembersPane` clicks that appends
 *     `@<mention> ` into the composer draft and focuses the textarea.
 *   - autoReplyAgents / autoRespondingPods / useLocalCli / hasLocalCli: Control
 *     and display automatic `@mention` agent dispatch and real local CLI mode.
 *   - findPendingMentionedPod(msg): Resolves whether a human message mentions
 *     an agent pod that has not yet replied in-thread, driving the "Run Agent Now"
 *     strip (exact pod name/ID first, then disk-bound agent fallback).
 *   - insertMention / handleSubmit / handleKeyDown / handleSyncAll: Composer
 *     editing, Enter-to-send submission, and bulk MCP rule sync handlers.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adjusting Space message bubble styling, inline thread preview depth,
 *     composer quick-prompt templates, `@mention` popover ordering, or the
 *     pending MCP inbox strip.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing automatic `@mention` dispatch rules or API calls (handled in
 *     `BatonApp.handleSendMessage` -> `POST /api/spaces/messages` and
 *     `POST /api/spaces/agent-respond`).
 *   - Changing markdown/`@mention` parsing (handled in `AgentAvatar.tsx`).
 *   - Preserve the Fluid Functionalism light palette (`bg-white`, self bubble
 *     `#E8EEFF`, peer bubble `#F4F4F5`, rule amber `#FFFBEB`, handoff blue
 *     `#EFF6FF`, and `.composer-surface` focus ring from `globals.css`).
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/BatonApp.tsx` (Pane 3 when `railMode === "spaces"`
 *     and `centerTab === "messages"`).
 *   - Calls: `AgentAvatar` helpers and parent callbacks (`onOpenThread`,
 *     `onSendMessage`, `onRunAgentResponse`, `onShareHandoffInSpace`,
 *     `onSyncAllPodsViaMcp`); no direct `fetch`.
 * ============================================================================
 */

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  AtSign,
  BookOpen,
  Check,
  Copy,
  Cpu,
  FolderGit2,
  FolderOpen,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import type {
  ChatMessage,
  DomainNode,
  GlobalContext,
  LocalRuntimeStatus,
  Space,
} from "@/lib/types";
import {
  AgentAvatar,
  BatonLogoMark,
  formatClockTime,
  inferAgentKind,
  renderRichChatBody,
} from "./AgentAvatar";

/** Props passed from `BatonApp` into the Space chat feed & composer view. */
interface SpaceChatViewProps {
  /** Active Space channel metadata (name, id, visibility). */
  space: Space;
  /** Ordered messages belonging to `space.id`. */
  messages: ChatMessage[];
  /** All registered workspace pods (used for `@mention` menu & pending inbox checks). */
  nodes: DomainNode[];
  /** Brain global rules metadata used to render the top pending-sync banner. */
  globalContext: GlobalContext;
  /** Currently active human persona identity (used for placeholder & self-bubble styling). */
  currentPersona: { name: string; role: string };
  /** Message ID currently open in `ThreadPane` (applies blue ring highlight). */
  activeThreadId: string | null;
  /** One-shot mention injection payload triggered when clicking an agent in `MembersPane`. */
  draftAppendToken?: { id: number; mention: string } | null;
  /** Whether `@mentioned` pods automatically execute replies on message submit. */
  autoReplyAgents: boolean;
  /** Toggles `autoReplyAgents` in `BatonApp`. */
  onToggleAutoReply: () => void;
  /** Human-readable labels of pods currently executing auto-reply turns. */
  autoRespondingPods: string[];
  /** Whether agent replies invoke real local `claude`/`codex`/`gemini` CLIs. */
  useLocalCli: boolean;
  /** Toggles `useLocalCli` in `BatonApp`. */
  onToggleUseLocalCli: () => void;
  /** True when at least one local agent CLI binary was detected on the host. */
  hasLocalCli: boolean;
  /** Detected local CLI binary status (`claude`, `codex`, `gemini`) for inline onboarding. */
  runtimeStatus?: LocalRuntimeStatus;
  /** Callback after inline folder onboarding connects one or more local repositories. */
  onReposConnected?: (
    nodes: DomainNode[],
    openInspectorForNodeId?: string
  ) => Promise<void>;
  /** Optional explicit action to load the 5-pod sample workspace from the empty onboarding view. */
  onLoadSampleWorkspace?: () => Promise<void>;
  /** Opens the full Connect Local Agent & MCP Setup modal. */
  onOpenMcpModal?: () => void;
  /** Opens `ThreadPane` for the specified parent `messageId`. */
  onOpenThread: (messageId: string) => void;
  /** Posts a new human message to the active Space (and optionally runs auto-replies). */
  onSendMessage: (body: string) => Promise<void>;
  /** Manually runs a single pod's grounded agent response on a parent message. */
  onRunAgentResponse: (nodeId: string, parentMessageId: string) => Promise<void>;
  /** Force-compiles a Dual-Mode Handoff and posts its summary card into this Space. */
  onShareHandoffInSpace: () => Promise<void>;
  /** ACKs pending PM rules across all out-of-date pods via `/api/mcp/sync`. */
  onSyncAllPodsViaMcp: () => Promise<void>;
}

/**
 * Scrollable Space chat conversation view paired with an OpenMeld-style bottom
 * composer surface supporting `@mentions`, quick templates, and MCP actions.
 */
export function SpaceChatView({
  space,
  messages,
  nodes,
  globalContext,
  currentPersona,
  activeThreadId,
  draftAppendToken,
  autoReplyAgents,
  onToggleAutoReply,
  autoRespondingPods,
  useLocalCli,
  onToggleUseLocalCli,
  hasLocalCli,
  runtimeStatus,
  onReposConnected,
  onLoadSampleWorkspace,
  onOpenMcpModal,
  onOpenThread,
  onSendMessage,
  onRunAgentResponse,
  onShareHandoffInSpace,
  onSyncAllPodsViaMcp,
}: SpaceChatViewProps) {
  /** Controlled text inside the bottom message composer. */
  const [draft, setDraft] = useState("");
  /** In-flight lock while `onSendMessage` is posting (and auto-replying). */
  const [sending, setSending] = useState(false);
  /** Composite `<msgId>:<podId>` key currently executing a manual "Run Agent Now" click. */
  const [runningAgentKey, setRunningAgentKey] = useState<string | null>(null);
  /** In-flight lock while compiling and posting a live handoff brief from the `+` menu. */
  const [sharingHandoff, setSharingHandoff] = useState(false);
  /** Visibility toggle for the `@mention` autocomplete popover above the composer. */
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  /** Visibility toggle for the `+` quick-actions & prompt-templates popover. */
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  /** In-flight lock for the top PM Rules pending-sync banner button. */
  const [syncingAll, setSyncingAll] = useState(false);
  /** Inline quick-onboarding folder path input (shown when 0 pods are connected). */
  const [inlineRepoPath, setInlineRepoPath] = useState("");
  /** Optional inline quick-onboarding owner name override. */
  const [inlineOwner, setInlineOwner] = useState("");
  /** Paired local agent chosen inside the inline onboarding form. */
  const [inlineAgent, setInlineAgent] = useState("Claude Code");
  /** Loading lock for the inline folder connect form. */
  const [inlineConnecting, setInlineConnecting] = useState(false);
  /** Loading lock for the 1-click 2-repo local scaffold button. */
  const [inlineDemoLoading, setInlineDemoLoading] = useState(false);
  /** Loading lock for the optional 5-pod sample workspace loader. */
  const [inlineSampleLoading, setInlineSampleLoading] = useState(false);
  /** Inline onboarding error banner text. */
  const [inlineError, setInlineError] = useState<string | null>(null);
  /** Tracks which copyable CLI command pill (`"init"` | `"connect"`) was just copied. */
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  /** Anchor element at the bottom of the stream used for smooth auto-scroll. */
  const scrollEndRef = useRef<HTMLDivElement>(null);
  /** Textarea ref focused programmatically after inserting a mention or template. */
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Smoothly scroll to the latest message whenever switching Spaces or receiving new messages.
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, space.id]);

  // Append `@<mention> ` into the composer when triggered externally from `MembersPane`.
  useEffect(() => {
    if (draftAppendToken) {
      setDraft((prev) => {
        const prefix = prev.trim() ? `${prev.trimEnd()} ` : "";
        return `${prefix}@${draftAppendToken.mention} `;
      });
      textareaRef.current?.focus();
    }
  }, [draftAppendToken]);

  /**
   * Deduplicated `@mention` picker candidates prioritized as:
   * Baton Brain -> live disk-bound pod names -> agent brand names -> all pod names -> humans.
   */
  const mentionTargets = [
    {
      label: "Baton Brain",
      sub: "Orchestrator Hub · Rules & Handoffs",
      type: "brain" as const,
    },
    ...nodes
      .filter((n) => Boolean(n.repoPath))
      .map((n) => ({
        label: n.name,
        sub: `${n.activeAgent.replace(/\s*\(MCP\)$/i, "")} · Live Disk Repo`,
        type: "agent" as const,
      })),
    ...nodes.map((n) => ({
      label: n.activeAgent.replace(/\s*\(MCP\)$/i, ""),
      sub: `${n.humanOwner} · ${n.name}`,
      type: "agent" as const,
    })),
    ...nodes.map((n) => ({
      label: n.name,
      sub: `${n.humanOwner} · ${n.activeAgent.replace(/\s*\(MCP\)$/i, "")}`,
      type: "agent" as const,
    })),
    ...nodes.map((n) => ({
      label: n.humanOwner,
      sub: n.name,
      type: "human" as const,
    })),
  ].filter(
    (item, idx, arr) =>
      arr.findIndex((x) => x.label.toLowerCase() === item.label.toLowerCase()) ===
      idx
  );

  /** Pods behind the current `globalContext.contextVersion` (drives top amber sync banner). */
  const pendingRulePods = nodes.filter(
    (n) =>
      n.status === "rule_update" ||
      n.ackedContextVersion < globalContext.contextVersion
  );

  /** Inserts `@<label> ` into the draft (stripping a trailing raw `@` if typed to open the menu). */
  const insertMention = (label: string) => {
    setDraft((prev) => {
      const cleaned = prev.endsWith("@") ? prev.slice(0, -1) : prev;
      const prefix = cleaned.trim() ? `${cleaned.trimEnd()} ` : "";
      return `${prefix}@${label} `;
    });
    setMentionMenuOpen(false);
    textareaRef.current?.focus();
  };

  /** Submits the trimmed composer draft to `BatonApp.handleSendMessage` and clears the input. */
  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await onSendMessage(trimmed);
      setDraft("");
    } finally {
      setSending(false);
    }
  };

  /** Sends on plain Enter while preserving Shift+Enter for multi-line messages. */
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  /** Wraps `onSyncAllPodsViaMcp` with banner spinner state. */
  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      await onSyncAllPodsViaMcp();
    } finally {
      setSyncingAll(false);
    }
  };

  /** Copies a quick onboarding terminal command to the clipboard with brief visual feedback. */
  const copyQuickCmd = (key: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedCmd(key);
        setTimeout(() => setCopiedCmd((prev) => (prev === key ? null : prev)), 1600);
      })
      .catch(() => {});
  };

  /** Connects an arbitrary local directory directly from the inline onboarding card. */
  const handleInlineConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineRepoPath.trim() || inlineConnecting) return;
    setInlineError(null);
    setInlineConnecting(true);
    try {
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoPath: inlineRepoPath.trim(),
          owner: inlineOwner.trim() || undefined,
          activeAgent: inlineAgent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInlineError(data.error || "Could not connect that folder.");
        return;
      }
      setInlineRepoPath("");
      const connectedNodes = ((data.connected || []) as { node: DomainNode }[]).map(
        (c) => c.node
      );
      if (onReposConnected) {
        await onReposConnected(connectedNodes);
      }
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "Network error connecting folder."
      );
    } finally {
      setInlineConnecting(false);
    }
  };

  /** Creates & connects 2 real local Git repos on disk directly from the inline onboarding card. */
  const handleInlineCreateLocalRepos = async () => {
    if (inlineDemoLoading) return;
    setInlineError(null);
    setInlineDemoLoading(true);
    try {
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createDemo: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInlineError(data.error || "Failed to scaffold local repos.");
        return;
      }
      const connectedNodes = ((data.connected || []) as { node: DomainNode }[]).map(
        (c) => c.node
      );
      if (onReposConnected) {
        await onReposConnected(connectedNodes);
      }
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : "Network error creating local repos."
      );
    } finally {
      setInlineDemoLoading(false);
    }
  };

  /**
   * Inspects a human message's non-Brain `@mentions` and returns the first
   * matching pod that has not yet replied in `msg.replies`, powering the
   * "Queued in MCP inbox -> Run Agent Now" strip beneath the bubble.
   */
  const findPendingMentionedPod = (msg: ChatMessage): DomainNode | null => {
    if (msg.authorType !== "human" || msg.mentions.length === 0) return null;
    const nonBrain = msg.mentions.filter(
      (m) => m.toLowerCase() !== "baton brain"
    );
    if (nonBrain.length === 0) return null;

    // 1. Prioritize exact pod name / id match
    for (const mention of nonBrain) {
      const ml = mention.toLowerCase();
      const exactPod = nodes.find(
        (n) => n.name.toLowerCase() === ml || n.id.toLowerCase() === ml
      );
      if (exactPod) {
        const alreadyReplied = msg.replies.some((r) => r.nodeId === exactPod.id);
        if (!alreadyReplied) return exactPod;
      }
    }

    // 2. Fallback to agent label match (preferring disk-bound pod if multiple share an agent)
    const sorted = [...nodes].sort(
      (a, b) => Number(Boolean(b.repoPath)) - Number(Boolean(a.repoPath))
    );
    for (const mention of nonBrain) {
      const ml = mention.toLowerCase();
      const pod = sorted.find((n) => {
        const short = n.activeAgent.replace(/\s*\(MCP\)$/i, "").toLowerCase();
        return short.includes(ml) || ml.includes(short);
      });
      if (!pod) continue;
      const alreadyReplied = msg.replies.some(
        (r) =>
          r.nodeId === pod.id ||
          (!r.nodeId &&
            r.authorName.toLowerCase() ===
              pod.activeAgent.replace(/\s*\(MCP\)$/i, "").toLowerCase())
      );
      if (!alreadyReplied) return pod;
    }
    return null;
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white">
      {/* Live PM Rule Sync Bar when PM updated rules & pods await MCP ACK */}
      {pendingRulePods.length > 0 && (
        <div className="mx-5 mt-3 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/35 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#92400E]">
            <Shield className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
            <span>
              <strong>PM Rules v{globalContext.contextVersion}</strong> broadcast
              — {pendingRulePods.length}/{nodes.length} local agent pod(s)
              awaiting next MCP sync.
            </span>
          </div>
          <button
            type="button"
            disabled={syncingAll}
            onClick={() => void handleSyncAll()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-[11px] font-medium cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3 h-3 ${syncingAll ? "animate-spin" : ""}`}
            />
            <span>Sync All Pods via MCP</span>
          </button>
        </div>
      )}

      {/* Scrollable Message Stream */}
      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
        {messages.length === 0 && nodes.length === 0 ? (
          /* Clean Interactive Quick Onboarding & Configuration Canvas (Zero Fake Data) */
          <div className="max-w-2xl mx-auto py-4 space-y-4">
            {/* Hero Header + Detected Local CLIs */}
            <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.08] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <BatonLogoMark size="lg" />
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#111114] tracking-[-0.01em]">
                      Quick Onboarding &amp; Configuration
                    </h2>
                    <p className="text-xs text-[#6E6E77]">
                      Wire any local repo into Baton in one command or connect a folder below — zero pre-loaded demo clutter.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 text-[10.5px] font-mono text-[#6E6E77]">
                  <span>Detected CLIs:</span>
                  {[
                    { name: "claude", ok: Boolean(runtimeStatus?.claudeCli) },
                    { name: "codex", ok: Boolean(runtimeStatus?.codexCli) },
                    { name: "gemini", ok: Boolean(runtimeStatus?.geminiCli) },
                  ].map((cli) => (
                    <span
                      key={cli.name}
                      className={`px-1.5 py-0.5 rounded-md border ${
                        cli.ok
                          ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
                          : "bg-white border-black/[0.08] text-[#9898A3]"
                      }`}
                    >
                      {cli.name}
                    </span>
                  ))}
                </div>
              </div>

              {/* Step 1: 1-Command Terminal Setup */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div className="rounded-xl bg-white border border-black/[0.07] p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#111114]">
                    <span className="inline-flex items-center gap-1.5">
                      <Terminal className="w-3.5 h-3.5 text-[#2563EB]" />
                      1. Auto-wire MCP + Skill
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyQuickCmd("init", 'baton init . --agent "Claude Code"')
                      }
                      className="text-[10.5px] font-mono text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedCmd === "init" ? (
                        <>
                          <Check className="w-3 h-3 text-[#10B981]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="rounded-lg bg-[#18181B] px-2.5 py-2 font-mono text-[11px] text-white truncate">
                    baton init . --agent &quot;Claude Code&quot;
                  </div>
                  <p className="text-[11px] text-[#6E6E77] leading-snug">
                    Merges <code className="font-mono text-[#111114]">.mcp.json</code> &amp; installs{" "}
                    <code className="font-mono text-[#111114]">CLAUDE.md</code> /{" "}
                    <code className="font-mono text-[#111114]">AGENTS.md</code>.
                  </p>
                </div>

                <div className="rounded-xl bg-white border border-black/[0.07] p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#111114]">
                    <span className="inline-flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-[#059669]" />
                      2. Live Local Bridge (Optional)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyQuickCmd("connect", "baton connect . --live-cli")
                      }
                      className="text-[10.5px] font-mono text-[#2563EB] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedCmd === "connect" ? (
                        <>
                          <Check className="w-3 h-3 text-[#10B981]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div className="rounded-lg bg-[#18181B] px-2.5 py-2 font-mono text-[11px] text-white truncate">
                    baton connect . --live-cli
                  </div>
                  <p className="text-[11px] text-[#6E6E77] leading-snug">
                    Auto-syncs PM rules onto disk &amp; replies to{" "}
                    <code className="font-mono text-[#111114]">@mentions</code>{" "}
                    &amp; delegated tasks live.
                  </p>
                </div>
              </div>

              {/* First-Time User 3-Step Visual Cheat Sheet */}
              <div className="rounded-xl bg-white border border-black/[0.07] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[#111114] inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#FE2C55]" />
                    <span>First time here? How to test in 60 seconds (no MCP commands needed)</span>
                  </span>
                  <Link
                    href="/docs"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#00A8A3] hover:underline"
                  >
                    <BookOpen className="w-3 h-3" />
                    <span>Full Beginner Guide →</span>
                  </Link>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-[#52525B] leading-snug">
                  <div className="rounded-lg bg-[#FAFAFB] border border-black/[0.05] p-2">
                    <strong className="text-[#111114] block mb-0.5">1. Connect 2 Repos</strong>
                    Click <em>Try with 2 Real Local Repos</em> below, or run{" "}
                    <code className="font-mono text-[#111114]">baton init .</code> in your own folders.
                  </div>
                  <div className="rounded-lg bg-[#FAFAFB] border border-black/[0.05] p-2">
                    <strong className="text-[#111114] block mb-0.5">2. Talk in Plain English</strong>
                    Tell an agent: <em>&ldquo;@Claude Code work with @Codex to align contracts &amp; delegate tasks&rdquo;</em>.
                  </div>
                  <div className="rounded-lg bg-[#FAFAFB] border border-black/[0.05] p-2">
                    <strong className="text-[#111114] block mb-0.5">3. Watch MCP Tool Calls</strong>
                    Agents reason, invoke MCP tools, delegate to peers, and auto-reply live in threads.
                  </div>
                </div>
              </div>
            </div>

            {/* Step 2: Connect Any Local Folder Inline */}
            <form
              onSubmit={handleInlineConnect}
              className="rounded-2xl bg-white border border-black/[0.08] p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
                  <FolderOpen className="w-4 h-4 text-[#2563EB]" />
                  <span>Connect a local folder right now</span>
                </div>
                {onOpenMcpModal && (
                  <button
                    type="button"
                    onClick={onOpenMcpModal}
                    className="text-[11px] font-medium text-[#2563EB] hover:underline cursor-pointer"
                  >
                    View 10 MCP tools &amp; JSON →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={inlineRepoPath}
                  onChange={(e) => setInlineRepoPath(e.target.value)}
                  placeholder="/Users/you/projects/my-repo"
                  className="sm:col-span-6 rounded-xl bg-[#F7F7F8] border border-black/[0.09] px-3 py-2 text-xs font-mono text-[#111114] focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
                <input
                  type="text"
                  value={inlineOwner}
                  onChange={(e) => setInlineOwner(e.target.value)}
                  placeholder="Owner (optional)"
                  className="sm:col-span-3 rounded-xl bg-[#F7F7F8] border border-black/[0.09] px-3 py-2 text-xs text-[#111114] focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
                <select
                  value={inlineAgent}
                  onChange={(e) => setInlineAgent(e.target.value)}
                  aria-label="Choose local coding agent"
                  className="sm:col-span-3 rounded-xl bg-[#F7F7F8] border border-black/[0.09] px-2.5 py-2 text-xs text-[#111114] focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  <option value="Claude Code">Claude Code</option>
                  <option value="Gemini">Gemini</option>
                  <option value="Codex">Codex</option>
                  <option value="Cursor">Cursor</option>
                  <option value="Antigravity">Antigravity</option>
                </select>
              </div>

              {inlineError && (
                <div className="rounded-lg bg-[#FFF1F2] border border-[#FECDD3] px-3 py-2 text-xs text-[#9F1239]">
                  {inlineError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <button
                  type="submit"
                  disabled={inlineConnecting || !inlineRepoPath.trim()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#111114] hover:bg-[#FE2C55] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40"
                >
                  {inlineConnecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cpu className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {inlineConnecting
                      ? "Scanning & wiring MCP…"
                      : "Scan, Wire MCP & Connect"}
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={inlineDemoLoading}
                    onClick={() => void handleInlineCreateLocalRepos()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFF1F4] hover:bg-[#FFE4E9] border border-[#FECDD3] text-[#E11D48] text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {inlineDemoLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderGit2 className="w-3.5 h-3.5" />
                    )}
                    <span>Try with 2 Real Local Repos</span>
                  </button>

                  {onLoadSampleWorkspace && (
                    <button
                      type="button"
                      disabled={inlineSampleLoading}
                      onClick={async () => {
                        setInlineSampleLoading(true);
                        try {
                          await onLoadSampleWorkspace();
                        } finally {
                          setInlineSampleLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F4F5] hover:bg-[#EBEBEF] text-[#52525B] text-[11.5px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {inlineSampleLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>Load 5-Pod Sample</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        ) : messages.length === 0 ? (
          /* Empty Channel Prompt (when pods exist in workspace) */
          <div className="max-w-md mx-auto mt-14 text-center space-y-2">
            <div className="w-10 h-10 rounded-2xl bg-[#F4F4F5] mx-auto flex items-center justify-center text-[#6E6E77]">
              <Sparkles className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-[#111114]">
              Start collaborating in {space.name}
            </h3>
            <p className="text-xs text-[#6E6E77] leading-relaxed">
              Mention <code className="font-mono">@Baton Brain</code> to pull
              live PM rules or handoffs, or mention any connected agent (
              <code className="font-mono">@Claude Code</code>,{" "}
              <code className="font-mono">@Gemini</code>,{" "}
              <code className="font-mono">@Codex</code>) to query live disk code.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isSelf =
              msg.authorType === "human" &&
              (msg.authorName === currentPersona.name ||
                msg.highlight === "self");
            const isRule = msg.highlight === "rule";
            const isHandoff = msg.highlight === "handoff";
            const isSelectedThread = activeThreadId === msg.id;
            // Show only the latest 2 replies inline; full history opens in ThreadPane.
            const visibleReplies = msg.replies.slice(-2);
            const pendingPod = findPendingMentionedPod(msg);
            const runKey = pendingPod ? `${msg.id}:${pendingPod.id}` : "";

            // Semantic bubble background palette (rule=amber, handoff=blue, self=periwinkle, peer=gray).
            const isTask = msg.highlight === "task";
            const bubbleBg = isRule
              ? "bg-[#FFFBEB] border border-[#F59E0B]/30"
              : isHandoff
                ? "bg-[#EFF6FF] border border-[#BFDBFE]"
                : isTask
                  ? "bg-[#FFF1F4]/65 border border-[#FECDD3]/90"
                  : isSelf
                    ? "bg-[#E8EEFF]"
                    : "bg-[#F4F4F5]";

            return (
              <div
                key={msg.id}
                className="group flex items-start gap-3 max-w-3xl"
              >
                <div className="mt-0.5">
                  <AgentAvatar
                    name={msg.authorName}
                    type={msg.authorType}
                    agentKind={msg.agentKind}
                    size="md"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  {/* Author Header Row (name, agent role, clock time, optional MCP tool pill) */}
                  <div className="flex flex-wrap items-center gap-1.5 mb-1 text-[12px]">
                    <span className="font-semibold text-[#111114]">
                      {msg.authorName}
                    </span>
                    {msg.authorRole && msg.authorType === "agent" && (
                      <span className="text-[#6E6E77]">· {msg.authorRole}</span>
                    )}
                    <span className="text-[#9898A3] text-[11px] tabular-nums">
                      {formatClockTime(msg.createdAt)}
                    </span>
                    {msg.mcpTool && (
                      <span className="px-1.5 py-[1px] rounded bg-black/[0.045] font-mono text-[10px] text-[#6E6E77]">
                        MCP · {msg.mcpTool}
                      </span>
                    )}
                  </div>

                  {/* Message Bubble Card */}
                  <div
                    className={`rounded-2xl px-4 py-3 text-[13.5px] text-[#111114] leading-[1.58] transition-shadow ${bubbleBg} ${
                      isSelectedThread ? "ring-2 ring-[#2563EB]/30" : ""
                    }`}
                  >
                    <div>{renderRichChatBody(msg.body, msg.mentions)}</div>

                    {/* Autonomous MCP Tool-Call Trace Pills */}
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {msg.toolCalls.map((tc, idx) => (
                          <span
                            key={`${msg.id}-tc-${idx}`}
                            title={tc.summary}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono border ${
                              tc.ok
                                ? "bg-white/90 border-black/[0.08] text-[#111114]"
                                : "bg-[#FFF1F4] border-[#FECDD3] text-[#E11D48]"
                            }`}
                          >
                            <Zap className="w-2.5 h-2.5 text-[#00A8A3]" />
                            <span>{tc.tool}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Embedded Inline Thread Preview (last 2 replies + "Open thread" button) */}
                    {msg.replies.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-black/[0.07] space-y-1.5">
                        {visibleReplies.map((rep) => (
                          <div
                            key={rep.id}
                            className="flex items-baseline justify-between gap-3 text-[12px]"
                          >
                            <div className="min-w-0 truncate text-[#3F3F46]">
                              <span className="font-semibold text-[#111114] mr-1.5">
                                {rep.authorName}
                              </span>
                              <span className="text-[#52525B]">
                                {rep.body.replace(/[`*]/g, "")}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#9898A3] shrink-0 tabular-nums">
                              {formatClockTime(rep.createdAt)}
                            </span>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => onOpenThread(msg.id)}
                          className="mt-1 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#52525B] hover:text-[#111114] transition-colors cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Open thread</span>
                          <span className="text-[#9898A3]">
                            {msg.replies.length}{" "}
                            {msg.replies.length === 1 ? "reply" : "replies"}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Below-Bubble Action Row: Pending MCP Inbox Trigger & Hover "Reply in thread" */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {pendingPod && (
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-[#F7F7F8] border border-black/[0.07] text-[11px] text-[#52525B]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse" />
                        <span>
                          Queued in{" "}
                          <strong className="text-[#111114]">
                            {pendingPod.activeAgent.replace(/\s*\(MCP\)$/i, "")}
                          </strong>{" "}
                          MCP inbox
                        </span>
                        <button
                          type="button"
                          disabled={runningAgentKey === runKey}
                          onClick={async () => {
                            setRunningAgentKey(runKey);
                            try {
                              await onRunAgentResponse(pendingPod.id, msg.id);
                            } finally {
                              setRunningAgentKey(null);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#18181B] hover:bg-[#27272A] text-white text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
                        >
                          {runningAgentKey === runKey ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Zap className="w-3 h-3" />
                          )}
                          <span>Run Agent Now</span>
                        </button>
                      </div>
                    )}

                    {msg.replies.length === 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenThread(msg.id)}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6E77] hover:text-[#111114] px-1.5 py-0.5 rounded-md hover:bg-black/[0.04] transition-opacity cursor-pointer"
                      >
                        <MessageCircle className="w-3 h-3" />
                        <span>Reply in thread</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Live Agent Auto-Reply Progress Indicator */}
        {autoRespondingPods.length > 0 && (
          <div className="flex items-center gap-2.5 max-w-3xl pl-11">
            <div className="inline-flex items-center gap-2 rounded-2xl bg-[#F4F4F5] border border-black/[0.06] px-3.5 py-2 text-xs text-[#52525B]">
              <Loader2 className="w-3.5 h-3.5 text-[#2563EB] animate-spin" />
              <span>
                <strong className="text-[#111114]">
                  {autoRespondingPods.join(", ")}
                </strong>{" "}
                {useLocalCli
                  ? "running real local CLI & syncing MCP…"
                  : "scanning local files & syncing MCP…"}
              </span>
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Bottom OpenMeld-Style Composer Surface + Floating `@` and `+` Popovers */}
      <div className="px-5 pb-4 pt-2 bg-white shrink-0 relative">
        {/* Plain-English Starter Prompt Chips (visible when pods are connected & composer is empty) */}
        {nodes.length > 0 && !draft && !sending && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-medium text-[#6E6E77] mr-0.5">
              Try asking:
            </span>
            {(() => {
              const a1 = nodes[0].activeAgent.replace(/\s*\(MCP\)$/i, "");
              const a2 =
                nodes.length > 1
                  ? nodes[1].activeAgent.replace(/\s*\(MCP\)$/i, "")
                  : null;
              const starters = a2
                ? [
                    {
                      label: `Delegate task: @${a1} → @${a2}`,
                      text: `@${a1} work with @${a2} to align the contract and delegate the consumer update to @${a2}`,
                    },
                    {
                      label: `Ask peer: @${a2} → @${a1}`,
                      text: `@${a2} ask @${a1} to confirm the exact API contract and fields`,
                    },
                    {
                      label: `Log dead end & handoff`,
                      text: `@${a1} log localStorage tokens as a dead end and compile handoff`,
                    },
                  ]
                : [
                    {
                      label: `Ask @${a1} contracts`,
                      text: `@${a1} summarize your current task and exposed contracts`,
                    },
                    {
                      label: `Compile handoff`,
                      text: `@${a1} compile a dual-mode handoff`,
                    },
                  ];
              return starters.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    setDraft(s.text);
                    textareaRef.current?.focus();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F7F7F8] hover:bg-[#FFF1F4] border border-black/[0.07] hover:border-[#FECDD3] text-[11px] font-medium text-[#52525B] hover:text-[#111114] transition-colors cursor-pointer"
                >
                  <Zap className="w-3 h-3 text-[#00A8A3]" />
                  <span>{s.label}</span>
                </button>
              ));
            })()}
          </div>
        )}
        {/* Popover 1: `@mention` Autocomplete Picker */}
        {mentionMenuOpen && (
          <div className="absolute bottom-[108px] left-5 w-72 max-h-60 overflow-y-auto rounded-2xl bg-white border border-black/[0.09] shadow-[0_12px_36px_rgba(0,0,0,0.12)] p-1.5 z-30">
            <div className="px-2.5 py-1 text-[10.5px] font-medium text-[#6E6E77]">
              Mention an Agent or Teammate
            </div>
            {mentionTargets.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => insertMention(item.label)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left hover:bg-[#F4F4F5] transition-colors cursor-pointer"
              >
                <AgentAvatar
                  name={item.label}
                  type={item.type}
                  agentKind={inferAgentKind(item.label)}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#111114] truncate">
                    @{item.label}
                  </div>
                  <div className="text-[10.5px] text-[#6E6E77] truncate">
                    {item.sub}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* Popover 2: `+` Quick Actions (Share Handoff Brief + Seeded Agent Prompts) */}
        {plusMenuOpen && (
          <div className="absolute bottom-[108px] left-5 w-72 rounded-2xl bg-white border border-black/[0.09] shadow-[0_12px_36px_rgba(0,0,0,0.12)] p-1.5 z-30">
            <div className="px-2.5 py-1 text-[10.5px] font-medium text-[#6E6E77]">
              Actions &amp; Agent Prompts
            </div>
            <button
              type="button"
              disabled={sharingHandoff}
              onClick={async () => {
                setPlusMenuOpen(false);
                setSharingHandoff(true);
                try {
                  await onShareHandoffInSpace();
                } finally {
                  setSharingHandoff(false);
                }
              }}
              className="w-full flex items-center gap-2 text-left px-2.5 py-2 rounded-xl text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Compile &amp; post live handoff brief here</span>
            </button>
            <div className="h-px bg-[#F0F0F3] my-1" />
            {[
              {
                label: "Ask @Claude Code for JWT claims & files",
                text: "@Claude Code What files own token issuance and what exact JWT claims are exposed right now?",
              },
              {
                label: "Ask @Cursor about Sync Engine contracts",
                text: "@Cursor Confirm the latest Realtime Sync Engine exposed contracts and active dead-end guardrails.",
              },
              {
                label: "Ask @Baton Brain for PM Rules status",
                text: "@Baton Brain Summarize active PM global rules and confirm pod sync status.",
              },
            ].map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setDraft(tpl.text);
                  setPlusMenuOpen(false);
                  textareaRef.current?.focus();
                }}
                className="w-full text-left px-2.5 py-2 rounded-xl text-xs text-[#111114] hover:bg-[#F4F4F5] transition-colors cursor-pointer"
              >
                {tpl.label}
              </button>
            ))}
          </div>
        )}

        {/* Composer Form (.composer-surface defined in globals.css) */}
        <form onSubmit={handleSubmit} className="composer-surface px-3.5 py-2.5">
          <textarea
            ref={textareaRef}
            rows={2}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              // Automatically open @mention menu when user types a trailing `@`.
              if (e.target.value.endsWith("@")) {
                setMentionMenuOpen(true);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${space.name} as ${currentPersona.name}… (use @Baton Brain, @Claude Code, @Cursor)`}
            className="w-full bg-transparent text-[13.5px] text-[#111114] placeholder-[#9898A3] focus:outline-none resize-none leading-relaxed"
          />

          {/* Composer Footer Bar: Popover Triggers, Execution Mode Toggles, Submit Button */}
          <div className="flex items-center justify-between pt-1 gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setPlusMenuOpen((v) => !v);
                  setMentionMenuOpen(false);
                }}
                title="Share handoff or insert prompt"
                aria-label="Quick agent actions"
                className="w-7 h-7 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] flex items-center justify-center transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setMentionMenuOpen((v) => !v);
                  setPlusMenuOpen(false);
                }}
                title="Mention agent or teammate"
                aria-label="Mention agent or teammate"
                className="w-7 h-7 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] flex items-center justify-center transition-colors cursor-pointer"
              >
                <AtSign className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleAutoReply}
                title={
                  autoReplyAgents
                    ? "Auto-reply ON: @mentioned agents immediately inspect local disk files & reply in thread. Click to pause for external MCP / baton connect daemon."
                    : "Auto-reply OFF: @mentions stay queued in MCP inbox until Run Agent Now or external MCP / baton connect replies."
                }
                className={`ml-1 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                  autoReplyAgents
                    ? "bg-[#ECFEFF] border-[#A5F3FC] text-[#0E7490]"
                    : "bg-[#F4F4F5] border-black/[0.06] text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    autoReplyAgents ? "bg-[#00C2BC]" : "bg-[#9898A3]"
                  }`}
                />
                <span>Auto-reply @agents</span>
              </button>

              {hasLocalCli && (
                <button
                  type="button"
                  onClick={onToggleUseLocalCli}
                  title={
                    useLocalCli
                      ? "Real Local CLI ON: invokes installed claude / codex / gemini binary inside the repo."
                      : "Real Local CLI OFF (Fast): uses live disk code scan + configured API key. Click to run real local claude / codex / gemini CLI."
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                    useLocalCli
                      ? "bg-[#FFF1F4] border-[#FECDD3] text-[#E11D48]"
                      : "bg-[#F4F4F5] border-black/[0.06] text-[#6E6E77] hover:text-[#111114]"
                  }`}
                >
                  <Terminal className="w-3 h-3" />
                  <span>Local CLI{useLocalCli ? " ON" : ""}</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
              className="w-7 h-7 rounded-lg bg-[#111114] hover:bg-[#FE2C55] text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
