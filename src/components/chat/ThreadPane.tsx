"use client";

/**
 * ============================================================================
 * FILE: src/components/chat/ThreadPane.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Fixed-width (`308px`) right-hand Thread slide-out pane (`Pane 4A`) shown
 *   beside `SpaceChatView` whenever a Space message thread is open. Renders
 *   the parent message, all chronological replies (with MCP tool attribution),
 *   a smart pod-selector bar to trigger a grounded local agent response on the
 *   thread, and an inline reply composer with `@mention` autocomplete.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - message / nodes / currentPersona / onClose: Active parent message record,
 *     selectable responder pods, active human persona, and close callback.
 *   - useLocalCli / onToggleUseLocalCli / hasLocalCli: Mirrors `BatonApp`'s
 *     local CLI execution toggle directly in the thread responder bar.
 *   - defaultPodId (`useMemo`) + responderPodId sync effect: Picks the most
 *     relevant default pod for the thread (owning `nodeId` -> exact pod name/id
 *     mention -> disk-bound agent brand mention -> first pod) and updates when
 *     switching threads.
 *   - handleSubmit / handleRunGroundedAgent: Post human replies (`onReply`) or
 *     invoke `onRunAgentResponse` for the selected pod with in-flight locks.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adjusting thread bubble presentation, default responder pod heuristics,
 *     the thread `@mention` menu, or thread reply keyboard shortcuts.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing backend thread persistence or agent synthesis (`POST
 *     /api/spaces/messages/:id/replies`, `POST /api/spaces/agent-respond`).
 *   - Preserve the pane width invariant (`w-[308px] shrink-0`, `bg-white`,
 *     `border-l border-[#E8E8EC]`) so the 4-pane dashboard maintains clean
 *     horizontal proportions alongside `MembersPane` (`232px`).
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/BatonApp.tsx` (Pane 4A when `railMode ===
 *     "spaces"`, `centerTab === "messages"`, and `activeThreadMessage` is non-null).
 *   - Calls: `AgentAvatar` formatting helpers and parent callbacks (`onReply`,
 *     `onRunAgentResponse`, `onToggleUseLocalCli`, `onClose`); no direct `fetch`.
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, AtSign, Bot, Loader2, Terminal, X, Zap } from "lucide-react";
import type { ChatMessage, DomainNode } from "@/lib/types";
import {
  AgentAvatar,
  formatClockTime,
  inferAgentKind,
  renderRichChatBody,
} from "./AgentAvatar";

/** Props passed from `BatonApp` into the right-hand Thread detail pane. */
interface ThreadPaneProps {
  /** Parent Space message whose thread is open, or null to render nothing. */
  message: ChatMessage | null;
  /** All registered workspace pods available in the grounded responder selector. */
  nodes: DomainNode[];
  /** Active human persona shown in the reply composer placeholder. */
  currentPersona: { name: string; role: string };
  /** Whether clicking "Run" invokes the real local `claude`/`codex`/`gemini` CLI. */
  useLocalCli: boolean;
  /** Toggles `useLocalCli` in `BatonApp`. */
  onToggleUseLocalCli: () => void;
  /** True when the server detected at least one local coding CLI binary. */
  hasLocalCli: boolean;
  /** Closes the Thread pane (`setActiveThreadId(null)` in `BatonApp`). */
  onClose: () => void;
  /** Appends a human reply to `parentMessageId`. */
  onReply: (parentMessageId: string, body: string) => Promise<void>;
  /** Triggers a grounded agent response from `nodeId` on `parentMessageId`. */
  onRunAgentResponse: (nodeId: string, parentMessageId: string) => Promise<void>;
}

/**
 * Right-hand conversation thread inspector with a grounded pod-agent runner
 * and lightweight reply composer.
 */
export function ThreadPane({
  message,
  nodes,
  currentPersona,
  useLocalCli,
  onToggleUseLocalCli,
  hasLocalCli,
  onClose,
  onReply,
  onRunAgentResponse,
}: ThreadPaneProps) {
  /** Controlled text inside the thread reply textarea. */
  const [draft, setDraft] = useState("");
  /** In-flight lock while submitting a human thread reply. */
  const [sending, setSending] = useState(false);
  /** In-flight lock while executing a grounded pod agent response. */
  const [runningAgent, setRunningAgent] = useState(false);
  /** Visibility toggle for the compact `@mention` picker above the reply composer. */
  const [mentionOpen, setMentionOpen] = useState(false);
  /** Bottom scroll sentinel keeping the newest reply visible. */
  const endRef = useRef<HTMLDivElement>(null);

  /**
   * Computes the most relevant default pod for this thread:
   *   1. Message's owning `nodeId` (if still present in `nodes`).
   *   2. Exact pod `name` or `id` mentioned in `message.mentions`.
   *   3. Agent brand match in `message.mentions` (preferring disk-bound repos).
   *   4. Fallback to the first registered pod.
   */
  const defaultPodId = useMemo(() => {
    if (!message || nodes.length === 0) return "";
    if (message.nodeId && nodes.some((n) => n.id === message.nodeId)) {
      return message.nodeId;
    }
    const exactPod = nodes.find((n) =>
      message.mentions.some(
        (m) =>
          n.name.toLowerCase() === m.toLowerCase() ||
          n.id.toLowerCase() === m.toLowerCase()
      )
    );
    if (exactPod) return exactPod.id;

    const sorted = [...nodes].sort(
      (a, b) => Number(Boolean(b.repoPath)) - Number(Boolean(a.repoPath))
    );
    const mentioned = sorted.find((n) =>
      message.mentions.some((m) =>
        n.activeAgent.toLowerCase().includes(m.toLowerCase())
      )
    );
    return mentioned?.id || nodes[0].id;
  }, [message, nodes]);

  /** User-selected pod ID in the thread responder dropdown (resets on thread change). */
  const [responderPodId, setResponderPodId] = useState(defaultPodId);

  // Sync dropdown selection whenever the active thread's computed default pod changes.
  useEffect(() => {
    setResponderPodId(defaultPodId);
  }, [defaultPodId]);

  // Smoothly scroll to the bottom of the thread whenever switching threads or receiving replies.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [message?.id, message?.replies.length]);

  if (!message) return null;

  // Guard against stale selection if a workspace reset removed the previously chosen pod.
  const effectivePodId = nodes.some((n) => n.id === responderPodId)
    ? responderPodId
    : defaultPodId;

  /** Posts the trimmed thread reply via `onReply` and resets the composer input. */
  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      await onReply(message.id, draft.trim());
      setDraft("");
    } finally {
      setSending(false);
    }
  };

  /** Runs a grounded agent response from `effectivePodId` into this thread. */
  const handleRunGroundedAgent = async () => {
    if (!effectivePodId || runningAgent) return;
    setRunningAgent(true);
    try {
      await onRunAgentResponse(effectivePodId, message.id);
    } finally {
      setRunningAgent(false);
    }
  };

  return (
    <aside className="w-[308px] shrink-0 bg-white border-l border-[#E8E8EC] flex flex-col h-full relative">
      {/* Thread Pane Header */}
      <div className="h-[52px] px-4 border-b border-[#E8E8EC] flex items-center justify-between shrink-0">
        <span className="text-[14px] font-semibold text-[#111114]">Thread</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close thread"
          className="w-7 h-7 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.04] flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Thread Stream: Parent Message + Chronological Replies */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Root Parent Message */}
        <div className="flex items-start gap-2.5">
          <AgentAvatar
            name={message.authorName}
            type={message.authorType}
            agentKind={message.agentKind}
            size="sm"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11.5px] mb-1">
              <span className="font-semibold text-[#111114]">
                {message.authorName}
              </span>
              {message.authorRole && message.authorType === "agent" && (
                <span className="text-[#6E6E77]">· {message.authorRole}</span>
              )}
              <span className="text-[#9898A3] text-[10.5px] tabular-nums">
                {formatClockTime(message.createdAt)}
              </span>
            </div>
            <div
              className={`rounded-2xl px-3.5 py-2.5 text-[13px] leading-[1.55] text-[#111114] ${
                message.authorType === "human" ? "bg-[#E8EEFF]" : "bg-[#F4F4F5]"
              }`}
            >
              {renderRichChatBody(message.body, message.mentions)}
            </div>
          </div>
        </div>

        {/* Threaded Replies List */}
        {message.replies.map((rep) => {
          const isHuman = rep.authorType === "human";
          return (
            <div key={rep.id} className="flex items-start gap-2.5">
              <AgentAvatar
                name={rep.authorName}
                type={rep.authorType}
                agentKind={rep.agentKind}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] mb-1">
                  <span className="font-semibold text-[#111114]">
                    {rep.authorName}
                  </span>
                  {rep.authorRole && rep.authorType === "agent" && (
                    <span className="text-[#6E6E77]">· {rep.authorRole}</span>
                  )}
                  <span className="text-[#9898A3] text-[10.5px] tabular-nums">
                    {formatClockTime(rep.createdAt)}
                  </span>
                </div>
                <div
                  className={`rounded-2xl px-3.5 py-2.5 text-[13px] leading-[1.55] text-[#111114] ${
                    isHuman ? "bg-[#E8EEFF]" : "bg-[#F4F4F5]"
                  }`}
                >
                  {renderRichChatBody(rep.body)}
                  {rep.toolCalls && rep.toolCalls.length > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {rep.toolCalls.map((tc, idx) => (
                        <span
                          key={`${rep.id}-tc-${idx}`}
                          title={tc.summary}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-white border border-black/[0.08] font-mono text-[9.5px] text-[#111114]"
                        >
                          <Zap className="w-2.5 h-2.5 text-[#00A8A3]" />
                          <span>{tc.tool}</span>
                        </span>
                      ))}
                    </div>
                  ) : rep.mcpTool ? (
                    <div className="mt-1.5 text-[10px] font-mono text-[#6E6E77]">
                      via MCP · {rep.mcpTool}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Footer: Grounded Pod Agent Responder Controls + Thread Reply Composer */}
      <div className="px-3.5 pb-3.5 pt-2 border-t border-[#F0F0F3] space-y-2 shrink-0 relative">
        {/* Compact `@mention` Popover */}
        {mentionOpen && (
          <div className="absolute bottom-[106px] left-3.5 w-60 max-h-48 overflow-y-auto rounded-xl bg-white border border-black/[0.09] shadow-lg p-1 z-30">
            {[
              { label: "Baton Brain", type: "brain" as const },
              ...nodes.map((n) => ({
                label: n.activeAgent.replace(/\s*\(MCP\)$/i, ""),
                type: "agent" as const,
              })),
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  setDraft((d) => `${d.trimEnd()} @${item.label} `.trimStart());
                  setMentionOpen(false);
                }}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-[#111114] hover:bg-[#F4F4F5] cursor-pointer"
              >
                <AgentAvatar
                  name={item.label}
                  type={item.type}
                  agentKind={inferAgentKind(item.label)}
                  size="xs"
                />
                <span>@{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Grounded Pod Agent Responder Selector + CLI Mode Toggle + Run Button */}
        {nodes.length > 0 && (
          <div className="flex items-center gap-1">
            <select
              value={effectivePodId}
              onChange={(e) => setResponderPodId(e.target.value)}
              aria-label="Choose agent pod to respond"
              className="flex-1 min-w-0 rounded-lg bg-[#F4F4F5] border border-black/[0.06] px-2 py-1.5 text-[11px] text-[#111114] focus:outline-none"
            >
              {nodes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.activeAgent.replace(/\s*\(MCP\)$/i, "")} · {n.name}
                  {n.repoPath ? " [disk]" : ""}
                </option>
              ))}
            </select>
            {hasLocalCli && (
              <button
                type="button"
                onClick={onToggleUseLocalCli}
                title={
                  useLocalCli
                    ? "Real Local CLI ON (claude / codex / gemini)"
                    : "Click to run real local claude / codex / gemini CLI"
                }
                className={`shrink-0 inline-flex items-center gap-0.5 py-1.5 px-1.5 rounded-lg border text-[10.5px] font-mono cursor-pointer transition-colors ${
                  useLocalCli
                    ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
                    : "bg-[#F4F4F5] border-black/[0.06] text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                <Terminal className="w-3 h-3" />
                <span>CLI</span>
              </button>
            )}
            <button
              type="button"
              disabled={runningAgent || !effectivePodId}
              onClick={() => void handleRunGroundedAgent()}
              title={
                useLocalCli
                  ? "Run real local claude / codex / gemini CLI inside this pod's repo"
                  : "Run a live codebase/contract-grounded reply from this pod's agent"
              }
              className="shrink-0 inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] text-[11px] font-medium text-[#1D4ED8] transition-colors cursor-pointer disabled:opacity-50"
            >
              {runningAgent ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Bot className="w-3 h-3" />
              )}
              <span>Run</span>
            </button>
          </div>
        )}

        {/* Thread Reply Composer (Enter submits, Shift+Enter adds newline) */}
        <form onSubmit={handleSubmit} className="composer-surface px-3 py-2">
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={`Reply in thread as ${currentPersona.name}...`}
            className="w-full bg-transparent text-[13px] text-[#111114] placeholder-[#9898A3] focus:outline-none resize-none"
          />
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setMentionOpen((v) => !v)}
              title="Mention agent or Baton Brain"
              aria-label="Mention agent in thread"
              className="w-6 h-6 rounded-md text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] flex items-center justify-center cursor-pointer"
            >
              <AtSign className="w-3.5 h-3.5" />
            </button>
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send thread reply"
              className="w-6 h-6 rounded-md bg-[#18181B] hover:bg-[#27272A] text-white flex items-center justify-center cursor-pointer disabled:opacity-30"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
          </div>
        </form>
      </div>
    </aside>
  );
}
