"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Radio,
  Send,
  Shield,
  Sparkles,
} from "lucide-react";
import type { DomainNode, PeerMessage } from "@/lib/types";

interface AgentRelayViewProps {
  nodes: DomainNode[];
  messages: PeerMessage[];
  onAskPeer: (
    fromNodeId: string,
    toNodeId: string,
    subject: string,
    body: string
  ) => Promise<void>;
  onReplyPeer: (
    messageId: string,
    reply: string,
    repliedBy?: string,
    exposedContract?: string
  ) => Promise<void>;
  onInspectNode: (nodeId: string) => void;
}

type RelayFilter = "all" | "open" | "answered" | "broadcast";

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  );
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.2 rounded bg-[#0c0c0c] border border-[#2F2F2F] font-mono text-[11px] text-[#25F4EE]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function AgentRelayView({
  nodes,
  messages,
  onAskPeer,
  onReplyPeer,
  onInspectNode,
}: AgentRelayViewProps) {
  const [filter, setFilter] = useState<RelayFilter>("all");
  const [fromNodeId, setFromNodeId] = useState<string>(nodes[0]?.id || "");
  const [toNodeId, setToNodeId] = useState<string>(nodes[1]?.id || nodes[0]?.id || "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [contractDrafts, setContractDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Keep selected dropdown values valid when nodes reset or change
  const effectiveFrom = nodeMap.has(fromNodeId) ? fromNodeId : nodes[0]?.id || "";
  const effectiveTo =
    toNodeId === "all" || (nodeMap.has(toNodeId) && toNodeId !== effectiveFrom)
      ? toNodeId
      : nodes.find((n) => n.id !== effectiveFrom)?.id || "all";

  const openCount = messages.filter((m) => m.status === "open").length;
  const answeredCount = messages.filter((m) => m.status === "answered").length;
  const broadcastCount = messages.filter((m) => m.status === "broadcast").length;

  const filteredMessages = useMemo(() => {
    if (filter === "all") return messages;
    return messages.filter((m) => m.status === filter);
  }, [messages, filter]);

  const handleSendQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveFrom || !effectiveTo || !subject.trim() || !body.trim()) return;
    setSending(true);
    try {
      await onAskPeer(effectiveFrom, effectiveTo, subject.trim(), body.trim());
      setSubject("");
      setBody("");
    } finally {
      setSending(false);
    }
  };

  const handleSubmitReply = async (msg: PeerMessage) => {
    const replyText = (replyDrafts[msg.id] || "").trim();
    if (!replyText) return;
    setReplyingId(msg.id);
    try {
      const targetNode = nodeMap.get(msg.toNodeId);
      const repliedBy = targetNode
        ? `${targetNode.activeAgent} • ${targetNode.name}`
        : undefined;
      const exposedContract = (contractDrafts[msg.id] || "").trim() || undefined;
      await onReplyPeer(msg.id, replyText, repliedBy, exposedContract);
      setReplyDrafts((prev) => ({ ...prev, [msg.id]: "" }));
      setContractDrafts((prev) => ({ ...prev, [msg.id]: "" }));
    } finally {
      setReplyingId(null);
    }
  };

  return (
    <div className="w-full h-full flex flex-col bg-[#050505] overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-3.5 border-b border-[#2F2F2F] bg-[#0B0B0B] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#A855F7]" />
            <h2 className="text-sm font-bold text-white">
              Live Parallel Agent Relay
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#A855F7]/15 text-[#C084FC] border border-[#A855F7]/40">
              CROSS-POD MCP COMMS
            </span>
          </div>
          <p className="text-[11.5px] text-[#A3A3A3] mt-0.5">
            Different human+agent pairs working in parallel ask & answer live
            contract questions via{" "}
            <code className="font-mono text-[#25F4EE]">baton_ask_peer</code> and{" "}
            <code className="font-mono text-[#25F4EE]">baton_reply_peer</code>.
          </p>
        </div>

        {/* Filter Chips */}
        <div className="flex items-center bg-[#121212] border border-[#2F2F2F] rounded-lg p-0.5 text-xs">
          {(
            [
              { id: "all", label: "All", count: messages.length },
              { id: "open", label: "Open Q&A", count: openCount },
              { id: "answered", label: "Answered", count: answeredCount },
              { id: "broadcast", label: "Broadcasts", count: broadcastCount },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1 rounded-md text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                filter === tab.id
                  ? "bg-[#222222] text-white"
                  : "text-[#A3A3A3] hover:text-white"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] font-mono ${
                  tab.id === "open" && tab.count > 0
                    ? "text-[#C084FC] font-bold"
                    : "text-[#737373]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Main Two-Column Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left: Live Thread Feed */}
        <div className="lg:col-span-8 overflow-y-auto p-5 space-y-3 border-b lg:border-b-0 lg:border-r border-[#242424]">
          {filteredMessages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#2F2F2F] bg-[#0F0F0F] p-10 text-center">
              <MessageSquare className="w-7 h-7 text-[#555555] mx-auto mb-2" />
              <div className="text-sm font-semibold text-white mb-1">
                No messages in this filter
              </div>
              <p className="text-xs text-[#A3A3A3] max-w-md mx-auto">
                Agents connected via MCP automatically post questions and
                contract notices here, or send a live cross-pod question on the
                right.
              </p>
            </div>
          ) : (
            filteredMessages.map((msg) => {
              const isOpen = msg.status === "open";
              const isAnswered = msg.status === "answered";
              const isRuleBroadcast = msg.kind === "rule_broadcast";
              const fromNode = nodeMap.get(msg.fromNodeId);
              const toNode = nodeMap.get(msg.toNodeId);

              return (
                <div
                  key={msg.id}
                  className={`rounded-2xl border p-4 transition-colors ${
                    isOpen
                      ? "bg-[#15101c] border-[#A855F7]/50 shadow-[0_0_24px_rgba(168,85,247,0.1)]"
                      : isRuleBroadcast
                        ? "bg-[#19150b] border-[#F59E0B]/45"
                        : "bg-[#111111] border-[#262626]"
                  }`}
                >
                  {/* Meta Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                      {isRuleBroadcast ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/40 font-bold">
                          <Shield className="w-3 h-3" />
                          PM RULE BROADCAST
                        </span>
                      ) : isOpen ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#A855F7]/20 text-[#C084FC] border border-[#A855F7]/45 font-bold">
                          <Radio className="w-3 h-3" />
                          OPEN PEER QUESTION
                        </span>
                      ) : isAnswered ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40 font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          ANSWERED LIVE
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35 font-bold">
                          <Sparkles className="w-3 h-3" />
                          CONTRACT UPDATE
                        </span>
                      )}

                      <span className="text-[#737373]">{msg.id}</span>
                      <span className="text-[#525252]">•</span>
                      <span className="text-[#A3A3A3]">
                        {formatRelativeTime(msg.createdAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px]">
                      {fromNode && (
                        <button
                          type="button"
                          onClick={() => onInspectNode(fromNode.id)}
                          className="px-2 py-0.5 rounded bg-[#1d1d1d] hover:bg-[#272727] border border-[#2F2F2F] text-[#E5E5E5] font-medium cursor-pointer"
                        >
                          {fromNode.name}
                        </button>
                      )}
                      {!fromNode && (
                        <span className="px-2 py-0.5 rounded bg-[#1d1d1d] border border-[#2F2F2F] text-[#F59E0B] font-mono text-[10.5px]">
                          {msg.fromPodLabel}
                        </span>
                      )}
                      <ArrowRight className="w-3 h-3 text-[#737373]" />
                      {toNode ? (
                        <button
                          type="button"
                          onClick={() => onInspectNode(toNode.id)}
                          className="px-2 py-0.5 rounded bg-[#1d1d1d] hover:bg-[#272727] border border-[#2F2F2F] text-[#25F4EE] font-medium cursor-pointer"
                        >
                          {toNode.name}
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-[#1d1d1d] border border-[#2F2F2F] text-[#25F4EE] font-mono text-[10.5px]">
                          {msg.toPodLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Subject + Body */}
                  <h3 className="text-[13.5px] font-semibold text-white mb-1">
                    {renderInlineCode(msg.subject)}
                  </h3>
                  <p className="text-xs text-[#C7C7C7] leading-relaxed">
                    {renderInlineCode(msg.body)}
                  </p>
                  <div className="mt-1.5 text-[10.5px] font-mono text-[#737373]">
                    Sent by {msg.fromPodLabel} → {msg.toPodLabel}
                  </div>

                  {/* Existing Answer */}
                  {isAnswered && msg.reply && (
                    <div className="mt-3 rounded-xl bg-[#0C1919] border border-[#25F4EE]/35 p-3">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold text-[#25F4EE]">
                          <Bot className="w-3.5 h-3.5" />
                          <span>{msg.repliedBy || "Peer Agent (MCP)"}</span>
                        </span>
                        {msg.repliedAt && (
                          <span className="text-[10px] font-mono text-[#737373]">
                            {formatRelativeTime(msg.repliedAt)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#E8FFFF] leading-relaxed">
                        {renderInlineCode(msg.reply)}
                      </p>
                    </div>
                  )}

                  {/* Inline Reply Box for Open Questions */}
                  {isOpen && (
                    <div className="mt-3 pt-3 border-t border-[#A855F7]/25 space-y-2">
                      <div className="text-[10.5px] font-mono text-[#C084FC]">
                        Reply as {toNode ? `${toNode.activeAgent} (${toNode.humanOwner})` : "Peer Agent"} (or wait for their autonomous MCP{" "}
                        <code>baton_reply_peer</code> call):
                      </div>
                      <textarea
                        rows={2}
                        value={replyDrafts[msg.id] || ""}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({
                            ...prev,
                            [msg.id]: e.target.value,
                          }))
                        }
                        placeholder="Provide exact field names, schema, or contract truth from the target pod..."
                        className="w-full rounded-lg bg-[#0A0A0A] border border-[#333333] focus:border-[#25F4EE] focus:outline-none p-2 text-xs text-white placeholder-[#666666] resize-none"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={contractDrafts[msg.id] || ""}
                          onChange={(e) =>
                            setContractDrafts((prev) => ({
                              ...prev,
                              [msg.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional: also publish as Exposed Contract on target pod"
                          className="flex-1 min-w-[200px] rounded-lg bg-[#0A0A0A] border border-[#2F2F2F] focus:border-[#25F4EE] focus:outline-none px-2.5 py-1.5 text-[11px] font-mono text-[#25F4EE] placeholder-[#555555]"
                        />
                        <button
                          type="button"
                          disabled={
                            replyingId === msg.id ||
                            !(replyDrafts[msg.id] || "").trim()
                          }
                          onClick={() => void handleSubmitReply(msg)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25F4EE] hover:bg-[#5df7f2] text-black text-xs font-bold cursor-pointer disabled:opacity-45"
                        >
                          {replyingId === msg.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>Send Reply & Unblock</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Right: Send New Cross-Pod Question Composer */}
        <div className="lg:col-span-4 overflow-y-auto p-5 bg-[#0A0A0A]">
          <form
            onSubmit={handleSendQuestion}
            className="rounded-2xl bg-[#111111] border border-[#2F2F2F] p-4 space-y-3.5"
          >
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#A855F7]/15 border border-[#A855F7]/40 flex items-center justify-center text-[#C084FC]">
                <Send className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white">
                  Ask a Parallel Peer Pod
                </h3>
                <p className="text-[11px] text-[#A3A3A3]">
                  Same endpoint as MCP <code className="font-mono text-[#25F4EE]">baton_ask_peer</code>
                </p>
              </div>
            </div>

            {nodes.length < 2 ? (
              <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3 text-xs text-[#A3A3A3]">
                Connect at least 2 pods (or load the seeded workspace) to send
                peer-to-peer questions.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#A3A3A3] mb-1">
                      From Pod (Asking)
                    </label>
                    <select
                      value={effectiveFrom}
                      onChange={(e) => setFromNodeId(e.target.value)}
                      className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#25F4EE]"
                    >
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name} ({n.humanOwner} + {n.activeAgent})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10.5px] font-mono uppercase text-[#A3A3A3] mb-1">
                      To Pod (Answering)
                    </label>
                    <select
                      value={effectiveTo}
                      onChange={(e) => setToNodeId(e.target.value)}
                      className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#25F4EE]"
                    >
                      {nodes
                        .filter((n) => n.id !== effectiveFrom)
                        .map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name} ({n.humanOwner} + {n.activeAgent})
                          </option>
                        ))}
                      <option value="all">All Parallel Pods (Broadcast)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#A3A3A3] mb-1">
                    Question Subject
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="e.g. Does /v1/ledger/capture accept UUIDv7 idempotency keys?"
                    className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] focus:border-[#A855F7] focus:outline-none px-2.5 py-2 text-xs text-white placeholder-[#555555]"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-mono uppercase text-[#A3A3A3] mb-1">
                    Details Needed
                  </label>
                  <textarea
                    rows={3}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Ask for exact types, headers, schema keys, or rate-limit behavior..."
                    className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] focus:border-[#A855F7] focus:outline-none p-2.5 text-xs text-white placeholder-[#555555] resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={sending || !subject.trim() || !body.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#A855F7] hover:bg-[#b770fa] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-45"
                >
                  {sending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Send to Peer Pod</span>
                </button>
              </>
            )}
          </form>

          {/* How Autonomous Peer Comms Works */}
          <div className="mt-4 rounded-2xl bg-[#0F0F0F] border border-[#242424] p-4 space-y-2.5">
            <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-[#25F4EE]">
              How Multi-User Agents Talk Live
            </div>
            <ol className="space-y-2 text-[11.5px] text-[#A3A3A3] leading-relaxed list-decimal list-inside">
              <li>
                <strong className="text-white">Pod A (User 1&apos;s Agent)</strong>{" "}
                needs a contract from Pod B — it calls{" "}
                <code className="font-mono text-[#25F4EE]">baton_ask_peer</code>{" "}
                automatically.
              </li>
              <li>
                <strong className="text-white">Pod B (User 2&apos;s Agent)</strong>{" "}
                sees the question in{" "}
                <code className="font-mono text-[#25F4EE]">
                  baton_sync_context
                </code>{" "}
                and answers from real code with{" "}
                <code className="font-mono text-[#25F4EE]">baton_reply_peer</code>.
              </li>
              <li>
                <strong className="text-white">Pod A</strong> receives the
                verified answer on its next MCP sync — zero Slack waits, zero
                guessed schemas.
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
