"use client";

import React from "react";
import { Sparkles, Terminal } from "lucide-react";

export type AgentKind = "claude" | "cursor" | "codex" | "antigravity" | "brain";

export function inferAgentKind(name: string): AgentKind | undefined {
  const lower = name.toLowerCase();
  if (lower.includes("brain") || lower.includes("baton")) return "brain";
  if (lower.includes("claude")) return "claude";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("codex")) return "codex";
  if (lower.includes("antigravity")) return "antigravity";
  return undefined;
}

const HUMAN_TONES = [
  "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "bg-[#FCE7F3] text-[#BE185D] border-[#FBCFE8]",
  "bg-[#D1FAE5] text-[#047857] border-[#A7F3D0]",
  "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  "bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]",
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function AgentAvatar({
  name,
  type,
  agentKind,
  size = "md",
}: {
  name: string;
  type: "human" | "agent" | "brain" | "system";
  agentKind?: AgentKind;
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const dims =
    size === "xs"
      ? "w-4 h-4 text-[9px]"
      : size === "sm"
        ? "w-6 h-6 text-[10px]"
        : size === "lg"
          ? "w-9 h-9 text-xs"
          : "w-7 h-7 text-[11px]";

  const kind = agentKind || (type !== "human" ? inferAgentKind(name) : undefined);

  if (type === "brain" || kind === "brain") {
    return (
      <span
        className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 bg-gradient-to-br from-[#38BDF8] to-[#2563EB] text-white shadow-[0_1px_2px_rgba(37,99,235,0.28)]`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%]" fill="none">
          <circle cx="9" cy="11.5" r="1.6" fill="currentColor" />
          <circle cx="15" cy="11.5" r="1.6" fill="currentColor" />
          <path
            d="M8 15.5c1.2 1.2 2.5 1.7 4 1.7s2.8-.5 4-1.7"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M12 3.5v2.2M6 6l1.4 1.4M18 6l-1.4 1.4"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (kind === "claude") {
    return (
      <span
        className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 bg-[#FFF3ED] border border-[#F5D0BE] text-[#D97757]`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[64%] h-[64%]" fill="none">
          <path
            d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (kind === "codex") {
    return (
      <span
        className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 bg-[#4F46E5] text-white shadow-[0_1px_2px_rgba(79,70,229,0.25)]`}
        aria-hidden="true"
      >
        <Terminal className="w-[56%] h-[56%]" />
      </span>
    );
  }

  if (kind === "cursor") {
    return (
      <span
        className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 bg-[#18181B] text-white`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[58%] h-[58%]" fill="none">
          <path
            d="M12 3L20 7.5V16.5L12 21L4 16.5V7.5L12 3Z"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path d="M12 12L20 7.5M12 12V21M12 12L4 7.5" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </span>
    );
  }

  if (kind === "antigravity") {
    return (
      <span
        className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 bg-[#F3E8FF] border border-[#DDD6FE] text-[#7C3AED]`}
        aria-hidden="true"
      >
        <Sparkles className="w-[58%] h-[58%]" />
      </span>
    );
  }

  const tone = HUMAN_TONES[hashName(name) % HUMAN_TONES.length];
  return (
    <span
      className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 font-semibold border ${tone}`}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

export function MentionChip({ label }: { label: string }) {
  const kind = inferAgentKind(label);
  const type = kind === "brain" ? "brain" : kind ? "agent" : "human";
  return (
    <span className="inline-flex items-center gap-1 align-baseline mx-0.5 px-1.5 py-[1px] rounded-md bg-white border border-black/[0.09] shadow-[0_1px_1px_rgba(0,0,0,0.03)] text-[13px] font-semibold text-[#111114]">
      <span className="text-[#6E6E77] font-normal">@</span>
      <AgentAvatar name={label} type={type} agentKind={kind} size="xs" />
      <span>{label}</span>
    </span>
  );
}

const KNOWN_MENTIONS = [
  "Baton Brain",
  "Claude Code",
  "Cursor",
  "Codex",
  "Antigravity",
  "Maya Lin",
  "Priya Nair",
  "Marcus Alvarez",
  "Sora Takahashi",
  "Devon Brooks",
  "Alex (PM)",
];

function renderFormattingTokens(segment: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(segment)) !== null) {
    if (match.index > lastIdx) {
      out.push(
        <React.Fragment key={`${keyPrefix}-t-${idx++}`}>
          {segment.slice(lastIdx, match.index)}
        </React.Fragment>
      );
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      out.push(
        <strong key={`${keyPrefix}-b-${idx++}`} className="font-semibold text-[#111114]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      out.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="px-1.5 py-[1px] rounded bg-black/[0.05] font-mono text-[12px] text-[#111114] break-all"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < segment.length) {
    out.push(
      <React.Fragment key={`${keyPrefix}-end`}>
        {segment.slice(lastIdx)}
      </React.Fragment>
    );
  }
  return out;
}

export function renderRichChatBody(
  text: string,
  extraMentions: string[] = []
): React.ReactNode {
  const mentionList = Array.from(new Set([...extraMentions, ...KNOWN_MENTIONS])).sort(
    (a, b) => b.length - a.length
  );
  const escaped = mentionList.map((m) =>
    m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  const mentionRegex = new RegExp(`@(${escaped.join("|")})`, "gi");

  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const pieces: React.ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    let partIdx = 0;
    while ((m = mentionRegex.exec(line)) !== null) {
      if (m.index > last) {
        pieces.push(
          ...renderFormattingTokens(
            line.slice(last, m.index),
            `l${lineIdx}-p${partIdx++}`
          )
        );
      }
      const matched =
        mentionList.find((c) => c.toLowerCase() === m![1].toLowerCase()) || m[1];
      pieces.push(
        <MentionChip key={`l${lineIdx}-m${partIdx++}`} label={matched} />
      );
      last = m.index + m[0].length;
    }
    if (last < line.length) {
      pieces.push(
        ...renderFormattingTokens(line.slice(last), `l${lineIdx}-tail`)
      );
    }
    return (
      <span key={lineIdx} className={lineIdx > 0 ? "block mt-1" : "block"}>
        {pieces}
      </span>
    );
  });
}

export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
