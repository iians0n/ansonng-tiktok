"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import type { ChatMessage, DomainNode, GlobalContext, Space } from "@/lib/types";
import {
  AgentAvatar,
  formatClockTime,
  inferAgentKind,
  renderRichChatBody,
} from "./AgentAvatar";

interface SpaceChatViewProps {
  space: Space;
  messages: ChatMessage[];
  nodes: DomainNode[];
  globalContext: GlobalContext;
  currentPersona: { name: string; role: string };
  activeThreadId: string | null;
  draftAppendToken?: { id: number; mention: string } | null;
  autoReplyAgents: boolean;
  onToggleAutoReply: () => void;
  autoRespondingPods: string[];
  useLocalCli: boolean;
  onToggleUseLocalCli: () => void;
  hasLocalCli: boolean;
  onOpenThread: (messageId: string) => void;
  onSendMessage: (body: string) => Promise<void>;
  onRunAgentResponse: (nodeId: string, parentMessageId: string) => Promise<void>;
  onShareHandoffInSpace: () => Promise<void>;
  onSyncAllPodsViaMcp: () => Promise<void>;
}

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
  onOpenThread,
  onSendMessage,
  onRunAgentResponse,
  onShareHandoffInSpace,
  onSyncAllPodsViaMcp,
}: SpaceChatViewProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [runningAgentKey, setRunningAgentKey] = useState<string | null>(null);
  const [sharingHandoff, setSharingHandoff] = useState(false);
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, space.id]);

  useEffect(() => {
    if (draftAppendToken) {
      setDraft((prev) => {
        const prefix = prev.trim() ? `${prev.trimEnd()} ` : "";
        return `${prefix}@${draftAppendToken.mention} `;
      });
      textareaRef.current?.focus();
    }
  }, [draftAppendToken]);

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

  const pendingRulePods = nodes.filter(
    (n) =>
      n.status === "rule_update" ||
      n.ackedContextVersion < globalContext.contextVersion
  );

  const insertMention = (label: string) => {
    setDraft((prev) => {
      const cleaned = prev.endsWith("@") ? prev.slice(0, -1) : prev;
      const prefix = cleaned.trim() ? `${cleaned.trimEnd()} ` : "";
      return `${prefix}@${label} `;
    });
    setMentionMenuOpen(false);
    textareaRef.current?.focus();
  };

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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    try {
      await onSyncAllPodsViaMcp();
    } finally {
      setSyncingAll(false);
    }
  };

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
        {messages.length === 0 ? (
          <div className="max-w-md mx-auto mt-14 text-center space-y-2">
            <div className="w-10 h-10 rounded-2xl bg-[#F4F4F5] mx-auto flex items-center justify-center text-[#6E6E77]">
              <Sparkles className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-[#111114]">
              Start collaborating in {space.name}
            </h3>
            <p className="text-xs text-[#6E6E77] leading-relaxed">
              Mention <code className="font-mono">@Baton Brain</code> to pull
              live PM rules or handoffs, or mention any local agent (
              <code className="font-mono">@Claude Code</code>,{" "}
              <code className="font-mono">@Cursor</code>) to route context
              straight to their MCP inbox.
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
            const visibleReplies = msg.replies.slice(-2);
            const pendingPod = findPendingMentionedPod(msg);
            const runKey = pendingPod ? `${msg.id}:${pendingPod.id}` : "";

            const bubbleBg = isRule
              ? "bg-[#FFFBEB] border border-[#F59E0B]/30"
              : isHandoff
                ? "bg-[#EFF6FF] border border-[#BFDBFE]"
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
                  {/* Author Header Row */}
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

                  {/* Bubble Card */}
                  <div
                    className={`rounded-2xl px-4 py-3 text-[13.5px] text-[#111114] leading-[1.58] transition-shadow ${bubbleBg} ${
                      isSelectedThread ? "ring-2 ring-[#2563EB]/30" : ""
                    }`}
                  >
                    <div>{renderRichChatBody(msg.body, msg.mentions)}</div>

                    {/* Embedded Inline Thread Preview */}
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

                  {/* Live MCP Inbox Action Strip when a local agent was mentioned */}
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

      {/* Bottom OpenMeld-Style Composer Surface */}
      <div className="px-5 pb-4 pt-2 bg-white shrink-0 relative">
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
                label: "Ask @Cursor about Checkout contracts",
                text: "@Cursor Confirm the latest Checkout exposed contracts and active dead-end guardrails.",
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

        <form onSubmit={handleSubmit} className="composer-surface px-3.5 py-2.5">
          <textarea
            ref={textareaRef}
            rows={2}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.endsWith("@")) {
                setMentionMenuOpen(true);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder={`Message ${space.name} as ${currentPersona.name}… (use @Baton Brain, @Claude Code, @Cursor)`}
            className="w-full bg-transparent text-[13.5px] text-[#111114] placeholder-[#9898A3] focus:outline-none resize-none leading-relaxed"
          />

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
                    ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]"
                    : "bg-[#F4F4F5] border-black/[0.06] text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    autoReplyAgents ? "bg-[#2563EB]" : "bg-[#9898A3]"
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
                      ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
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
              className="w-7 h-7 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
