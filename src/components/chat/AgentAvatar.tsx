"use client";

/**
 * ============================================================================
 * FILE: src/components/chat/AgentAvatar.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Shared visual identity & rich-chat formatting primitives used across the
 *   entire Baton light-mode UI. Provides branded circular avatars for Baton
 *   Brain and supported local coding agents (`claude`, `cursor`, `codex`,
 *   `antigravity`), deterministic pastel initials avatars for humans, inline
 *   `@MentionChip` pills, lightweight markdown + `@mention` chat parsing
 *   (`renderRichChatBody`), and 24-hour clock timestamp formatting.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - inferAgentKind(name): Maps an agent/display string to `AgentKind`.
 *   - AgentAvatar({ name, type, agentKind, size }): Stateless avatar badge
 *     (`xs` | `sm` | `md` | `lg`).
 *   - MentionChip({ label }): Inline bordered `@` pill with embedded `xs` avatar.
 *   - renderRichChatBody(text, extraMentions): Parses newlines, `@mentions`
 *     (longest-first, regex-escaped), `**bold**`, and `` `inline code` `` into
 *     safe React nodes without `dangerouslySetInnerHTML`.
 *   - formatClockTime(iso): Formats ISO timestamps as `HH:MM` (24-hour).
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding visual branding/icons for a new coding agent provider (update
 *     `AgentKind`, `inferAgentKind`, `AgentAvatar`, and `KNOWN_MENTIONS`).
 *   - Extending safe inline chat formatting tokens (e.g., links or strikethrough).
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Server-side mention extraction / pod routing (that lives in backend
 *     message routes under `src/app/api/spaces/*`, not here).
 *   - Keep this module purely presentational and stateless (no hooks or fetches).
 *
 * RENDERED BY / CALLS:
 *   - Imported by: `LandingPage`, `SpacesSidebar`, `SpaceChatView`,
 *     `ThreadPane`, `MembersPane`, `ContextHandoffTab`, `DomainServiceNode`,
 *     `OrchestratorBrainNode`.
 *   - Calls: Pure helper functions and Lucide icons only; no API calls.
 * ============================================================================
 */

import React from "react";
import { Sparkles, Terminal } from "lucide-react";

/** Supported first-class AI/orchestrator visual avatar identities. */
export type AgentKind = "claude" | "cursor" | "codex" | "antigravity" | "brain";

/**
 * Infers an `AgentKind` from an agent or display label (case-insensitive).
 * Returns `undefined` for human names or unrecognized agent strings.
 */
export function inferAgentKind(name: string): AgentKind | undefined {
  const lower = name.toLowerCase();
  if (lower.includes("brain") || lower.includes("baton")) return "brain";
  if (lower.includes("claude")) return "claude";
  if (lower.includes("cursor")) return "cursor";
  if (lower.includes("codex")) return "codex";
  if (lower.includes("antigravity")) return "antigravity";
  return undefined;
}

/** Deterministic light-mode pastel badge palettes assigned to human teammates. */
const HUMAN_TONES = [
  "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]",
  "bg-[#FCE7F3] text-[#BE185D] border-[#FBCFE8]",
  "bg-[#D1FAE5] text-[#047857] border-[#A7F3D0]",
  "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  "bg-[#EDE9FE] text-[#6D28D9] border-[#DDD6FE]",
];

/** Unsigned 32-bit string hash used to pick a stable pastel tone per human name. */
function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0;
  }
  return h;
}

/** Extracts 1-2 uppercase initials from a teammate's display name (fallback `?`), ignoring parenthetical roles. */
function initials(name: string): string {
  const cleaned = name.replace(/\([^)]*\)/g, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Signature Baton brand mark with subtle TikTok-style chromatic offset:
 * a crisp white lightning bolt flanked by offset `#25F4EE` cyan and `#FE2C55` coral layers
 * inside a `#111114` dark squircle.
 */
export function BatonLogoMark({
  size = "md",
}: {
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const box =
    size === "xs"
      ? "w-5 h-5 rounded-md"
      : size === "sm"
        ? "w-6 h-6 rounded-[7px]"
        : size === "lg"
          ? "w-9 h-9 rounded-xl"
          : "w-7 h-7 rounded-[9px]";
  const icon =
    size === "xs" ? 12 : size === "sm" ? 14 : size === "lg" ? 19 : 15;

  return (
    <span
      className={`${box} bg-[#111114] text-white inline-flex items-center justify-center shrink-0 shadow-[-1.5px_0_0_rgba(37,244,238,0.55),1.5px_0_0_rgba(254,44,85,0.55)]`}
      aria-hidden="true"
    >
      <svg width={icon} height={icon} viewBox="0 0 24 24" fill="none">
        {/* Cyan chromatic offset (left-up) */}
        <path
          d="M14.5 2L5.5 13H12L10.5 22L19.5 11H13L14.5 2Z"
          transform="translate(-1.35, -0.7)"
          stroke="#25F4EE"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.92"
        />
        {/* Coral-red chromatic offset (right-down) */}
        <path
          d="M14.5 2L5.5 13H12L10.5 22L19.5 11H13L14.5 2Z"
          transform="translate(1.35, 0.7)"
          stroke="#FE2C55"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.92"
        />
        {/* Crisp white foreground bolt */}
        <path
          d="M14.5 2L5.5 13H12L10.5 22L19.5 11H13L14.5 2Z"
          stroke="#FFFFFF"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/**
 * Circular avatar badge rendering custom brand marks for Baton Brain and
 * recognized coding agents, or deterministic pastel initials for humans.
 */
export function AgentAvatar({
  name,
  type,
  agentKind,
  size = "md",
}: {
  /** Display name of the human, agent, or Brain (used for inference & initials). */
  name: string;
  /** Author category controlling fallback styling when `agentKind` is omitted. */
  type: "human" | "agent" | "brain" | "system";
  /** Explicit agent brand override; inferred from `name` for non-humans if unset. */
  agentKind?: AgentKind;
  /** Circular dimension preset: `xs` (16px), `sm` (24px), `md` (28px), `lg` (36px). */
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

  // Never misclassify a human teammate as an agent even if their name contains a keyword.
  const kind = agentKind || (type !== "human" ? inferAgentKind(name) : undefined);

  /* Branded Avatar 1: Baton Brain (dark ink badge with subtle TikTok cyan/coral chromatic ring) */
  if (type === "brain" || kind === "brain") {
    return (
      <span
        className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 bg-[#111114] text-white shadow-[-1.5px_-0.5px_0_#25F4EE,1.5px_0.5px_0_#FE2C55]`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%]" fill="none">
          <circle cx="9" cy="11.5" r="1.6" fill="#25F4EE" />
          <circle cx="15" cy="11.5" r="1.6" fill="#FE2C55" />
          <path
            d="M8 15.5c1.2 1.2 2.5 1.7 4 1.7s2.8-.5 4-1.7"
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M12 3.5v2.2M6 6l1.4 1.4M18 6l-1.4 1.4"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  /* Branded Avatar 2: Claude Code (warm terracotta starburst glyph) */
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

  /* Branded Avatar 3: Codex (indigo terminal icon) */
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

  /* Branded Avatar 4: Cursor (dark charcoal isometric cube glyph) */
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

  /* Branded Avatar 5: Antigravity (violet sparkle icon) */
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

  /* Fallback Avatar: Deterministic pastel initials badge for human teammates */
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

/** Inline bordered `@mention` chip pairing an `xs` `AgentAvatar` with the target label. */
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

/** Baseline mention targets highlighted in chat even when `extraMentions` is omitted. */
const KNOWN_MENTIONS = [
  "Baton Brain",
  "Claude Code",
  "Cursor",
  "Codex",
  "Antigravity",
  "Anson Ng",
  "Test User 1",
  "Test User 2",
  "Test User 3",
  "Test User 4",
  "Test User 5 (PM)",
];

/**
 * Splits a plain text segment into React fragments, `<strong>` (`**bold**`),
 * and `<code>` (`` `code` ``) spans without invoking raw HTML injection.
 */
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

/**
 * Renders multi-line chat and handoff copy with inline `@MentionChip` badges,
 * `**bold**` text, and `` `inline code` `` spans.
 * Sorts candidate mentions longest-first and regex-escapes special characters
 * (such as parentheses in `Alex (PM)`) before scanning each line.
 */
export function renderRichChatBody(
  text: string,
  extraMentions: string[] = []
): React.ReactNode {
  // Longest-first ordering ensures multi-word names match before shorter prefixes.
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
      // Normalize matched casing to the canonical display label from `mentionList`.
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

/** Formats an ISO-8601 timestamp into a compact 24-hour `HH:MM` clock string. */
export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
