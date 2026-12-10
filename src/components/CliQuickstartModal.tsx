"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Cpu, Sparkles, Terminal, X } from "lucide-react";

interface CliQuickstartModalProps {
  open: boolean;
  onClose: () => void;
}

const MCP_TOOLS = [
  {
    name: "baton_sync_context",
    desc: "Auto-called first: pulls & ACKs PM Rules vN, Space mentions, and open peer questions.",
  },
  {
    name: "baton_publish_update",
    desc: "Auto-updates the Brain and posts live contract/ADR updates into the Space.",
  },
  {
    name: "baton_post_space_message",
    desc: "Lets local agents reply directly in Space conversations and threads.",
  },
  {
    name: "baton_ask_peer",
    desc: "Asks another human+agent pod a live schema or contract question.",
  },
  {
    name: "baton_reply_peer",
    desc: "Answers a parallel pod from real local code truth and publishes the contract.",
  },
  {
    name: "baton_list_pods",
    desc: "Discovers all connected pods, active tasks, and exposed contracts.",
  },
  {
    name: "baton_log_dead_end",
    desc: "Saves rejected approaches permanently into DO NOT REPEAT memory.",
  },
  {
    name: "baton_get_handoff",
    desc: "Compiles <30s Human Brief + strict Agent Context Payload.",
  },
];

const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "baton": {
      "command": "baton",
      "args": ["mcp", "--url", "http://localhost:3000"]
    }
  }
}`;

export function CliQuickstartModal({ open, onClose }: CliQuickstartModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!open) return null;

  const copyText = (key: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedKey(key);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopiedKey(null), 1800);
      })
      .catch(() => {});
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connect Local Coding Agent via Autonomous MCP"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-black/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.16)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E8E8EC] bg-[#FAFAFB] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#2563EB]">
              <Cpu className="w-4.5 h-4.5" />
            </span>
            <div>
              <h2 className="text-[14.5px] font-semibold text-[#111114]">
                Effortless Local Agent Onboarding (Autonomous MCP)
              </h2>
              <p className="text-[11.5px] text-[#6E6E77]">
                Run <code className="font-mono text-[#111114]">baton init .</code>{" "}
                once — Claude Code, Cursor, Codex &amp; Antigravity join this
                Space automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Step 1: One-command setup */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
              <Terminal className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>1. Run once inside any local repository</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#18181B] px-4 py-2.5 font-mono text-xs text-white">
              <span className="truncate">
                baton init . --agent &quot;Claude Code&quot;
              </span>
              <button
                type="button"
                onClick={() =>
                  copyText("init", 'baton init . --agent "Claude Code"')
                }
                aria-label="Copy baton init command"
                className="shrink-0 p-1 rounded hover:bg-white/10 text-white/70 hover:text-white cursor-pointer"
              >
                {copiedKey === "init" ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            <p className="text-xs text-[#6E6E77] leading-relaxed">
              Automatically wires{" "}
              <code className="font-mono text-[#111114]">.mcp.json</code> &amp;{" "}
              <code className="font-mono text-[#111114]">.cursor/mcp.json</code>{" "}
              and injects the Autonomous Baton Agent Skill into{" "}
              <code className="font-mono text-[#111114]">CLAUDE.md</code>,{" "}
              <code className="font-mono text-[#111114]">AGENTS.md</code>,{" "}
              <code className="font-mono text-[#111114]">
                .cursor/rules/baton.mdc
              </code>
              , and{" "}
              <code className="font-mono text-[#111114]">.baton/SKILL.md</code>.
              No further CLI commands required.
            </p>
          </div>

          {/* 8 Autonomous MCP Tools */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
              <Sparkles className="w-3.5 h-3.5 text-[#7C3AED]" />
              <span>2. Your agent uses 8 autonomous MCP tools automatically</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MCP_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] p-3"
                >
                  <div className="font-mono text-[11.5px] font-semibold text-[#1D4ED8] mb-0.5">
                    {tool.name}
                  </div>
                  <p className="text-[11px] text-[#52525B] leading-relaxed">
                    {tool.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Auto-generated MCP JSON */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#52525B]">
                Auto-generated .mcp.json
              </span>
              <button
                type="button"
                onClick={() => copyText("json", MCP_CONFIG_SNIPPET)}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#2563EB] hover:underline cursor-pointer"
              >
                {copiedKey === "json" ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-xl bg-[#F7F7F8] border border-black/[0.08] p-3 text-[11px] font-mono text-[#18181B] overflow-x-auto">
              {MCP_CONFIG_SNIPPET}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
