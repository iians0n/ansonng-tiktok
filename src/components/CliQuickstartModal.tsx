"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Cpu, ShieldCheck, Terminal, X } from "lucide-react";

interface CliQuickstartModalProps {
  open: boolean;
  onClose: () => void;
}

const CLI_COMMANDS = [
  {
    key: "join",
    label: "1. Join Repo + Sync Native Agent Rules + Git Pre-Commit Guard",
    cmd: 'baton join --agent "Claude Code (Local)" --hook',
    hint: "Extracts @intent/@ruled-out, syncs CLAUDE.md, AGENTS.md & .cursor/rules/baton.mdc",
  },
  {
    key: "watch",
    label: "2. Live Terminal Auto-Pause Guard (Keep Open in Agent Terminal)",
    cmd: "baton watch",
    hint: "Flashes red ⛔ AUTO-PAUSED on requirement shift & cyan ✓ RESUMED on approval",
  },
  {
    key: "pull",
    label: "3. Pull Latest Brain Constraints & Colored vN Diff (Agent 2)",
    cmd: "baton pull",
    hint: "Updates local context & agent rule files and displays exact v4 -> v5 changes",
  },
  {
    key: "handoff",
    label: "4. Compile & Copy Strict Agent Payload Directly from Terminal",
    cmd: "baton handoff auth-service --agent --copy",
    hint: "Outputs strict Markdown prompt with file globs & DO NOT REPEAT guardrails",
  },
  {
    key: "check",
    label: "5. Run Physical Alignment & Dead-End Regression Guard",
    cmd: "baton check --staged",
    hint: "Exits 1 if PAUSED or if staged diff re-introduces a ruled-out dead end",
  },
  {
    key: "mcp",
    label: "6. Autonomous Agent Tool Access (Zero-Dep MCP Server)",
    cmd: "baton mcp-config",
    hint: "Prints ready-to-paste MCP config for Claude Code, Cursor & Antigravity",
  },
];

export function CliQuickstartModal({ open, onClose }: CliQuickstartModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!open) return null;

  const copyCmd = (key: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedKey(key);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopiedKey(null), 1800);
      })
      .catch(() => {
        // clipboard unavailable
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Baton CLI & MCP Agent Workflow"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#121212] border border-[#2F2F2F] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#2F2F2F] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#25F4EE]/15 border border-[#25F4EE]/40 flex items-center justify-center text-[#25F4EE]">
              <Terminal className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">
                Baton CLI v2 & MCP Agent Loop
              </h2>
              <p className="text-[11.5px] text-[#A3A3A3]">
                Auto-syncs{" "}
                <code className="font-mono text-[#25F4EE]">CLAUDE.md</code>,{" "}
                <code className="font-mono text-[#25F4EE]">AGENTS.md</code>,{" "}
                <code className="font-mono text-[#25F4EE]">
                  .cursor/rules/baton.mdc
                </code>{" "}
                & enforces live pauses
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#222222] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 overflow-y-auto">
          {CLI_COMMANDS.map((item) => (
            <div key={item.key} className="space-y-1">
              <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                {item.label}
              </div>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#080808] border border-[#2F2F2F] px-3.5 py-2 font-mono text-xs text-[#25F4EE]">
                <span className="truncate">{item.cmd}</span>
                <button
                  type="button"
                  onClick={() => copyCmd(item.key, item.cmd)}
                  aria-label={`Copy ${item.key} command`}
                  className="shrink-0 p-1 rounded hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
                >
                  {copiedKey === item.key ? (
                    <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
              <div className="text-[11px] text-[#737373] pl-1">{item.hint}</div>
            </div>
          ))}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-xl bg-[#0e1a1a] border border-[#25F4EE]/30 px-3 py-2.5 text-[11px] text-[#d4d4d4] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#25F4EE] shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">Live Canvas Sync:</strong> New
                repos onboarded via CLI materialize within 2 seconds.
              </span>
            </div>
            <div className="rounded-xl bg-[#18121f] border border-[#A855F7]/35 px-3 py-2.5 text-[11px] text-[#d4d4d4] flex items-start gap-2">
              <Cpu className="w-4 h-4 text-[#A855F7] shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">5 MCP Tools:</strong>{" "}
                <code className="font-mono text-[#c084fc]">baton mcp</code> lets
                agents check pauses & log dead ends autonomously.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
