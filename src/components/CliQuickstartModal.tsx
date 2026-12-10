"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Cpu,
  MessageSquare,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";

interface CliQuickstartModalProps {
  open: boolean;
  onClose: () => void;
}

const MCP_TOOLS = [
  {
    name: "baton_sync_context",
    desc: "Auto-called BEFORE coding: fetches & ACKs latest PM Rules, reads open peer questions & answers.",
  },
  {
    name: "baton_publish_update",
    desc: "Auto-called WHILE building: pushes current task, Living ADRs & exposed contracts to the Brain live.",
  },
  {
    name: "baton_ask_peer",
    desc: "Lets Pod A ask Pod B (another human+agent pair) live contract or schema questions directly.",
  },
  {
    name: "baton_reply_peer",
    desc: "Lets Pod B answer Pod A from real codebase truth & publish the verified contract.",
  },
  {
    name: "baton_list_pods",
    desc: "Discovers every parallel pod, what they are building right now, and their exposed contracts.",
  },
  {
    name: "baton_log_dead_end",
    desc: "Persists failed approaches into DO NOT REPEAT memory across all future sessions.",
  },
  {
    name: "baton_get_handoff",
    desc: "Compiles <30s Human Brief + strict Agent Takeover Payload with peer Q&As & PM rules.",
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
        aria-label="Connect Autonomous Baton MCP Server"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#121212] border border-[#2F2F2F] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#2F2F2F] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#25F4EE]/15 border border-[#25F4EE]/40 flex items-center justify-center text-[#25F4EE]">
              <Cpu className="w-4.5 h-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">
                Connect Autonomous MCP Server (Zero-Command Friction)
              </h2>
              <p className="text-[11.5px] text-[#A3A3A3]">
                Run <code className="font-mono text-[#25F4EE]">baton init</code>{" "}
                once — your coding agents handle every Brain sync & peer Q&A
                automatically.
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

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Step 1: One-Time Init */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-[#25F4EE]">
              <Terminal className="w-3.5 h-3.5" />
              <span>Step 1 — One-Time Setup Inside Any Repo</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#080808] border border-[#25F4EE]/40 px-3.5 py-2.5 font-mono text-xs text-[#25F4EE]">
              <span className="truncate">
                baton init . --agent &quot;Claude Code (MCP)&quot;
              </span>
              <button
                type="button"
                onClick={() =>
                  copyText("init", 'baton init . --agent "Claude Code (MCP)"')
                }
                aria-label="Copy baton init command"
                className="shrink-0 p-1 rounded hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
              >
                {copiedKey === "init" ? (
                  <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            <p className="text-[11.5px] text-[#A3A3A3] leading-relaxed">
              Automatically registers the pod, writes{" "}
              <code className="font-mono text-white">.mcp.json</code> &amp;{" "}
              <code className="font-mono text-white">.cursor/mcp.json</code>, and
              injects the autonomous Baton Agent Skill into{" "}
              <code className="font-mono text-white">CLAUDE.md</code>,{" "}
              <code className="font-mono text-white">AGENTS.md</code>,{" "}
              <code className="font-mono text-white">.cursor/rules/baton.mdc</code>
              , and <code className="font-mono text-white">.baton/SKILL.md</code>.
            </p>
          </div>

          {/* Step 2: The 7 Autonomous MCP Tools */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-[#C084FC]">
              <Sparkles className="w-3.5 h-3.5 text-[#A855F7]" />
              <span>7 Autonomous MCP Tools (Zero Human Commands Needed)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {MCP_TOOLS.map((tool) => (
                <div
                  key={tool.name}
                  className="rounded-xl bg-[#181818] border border-[#2A2A2A] p-3"
                >
                  <div className="font-mono text-[11.5px] font-bold text-[#25F4EE] mb-0.5">
                    {tool.name}
                  </div>
                  <p className="text-[11px] text-[#A3A3A3] leading-relaxed">
                    {tool.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Manual MCP Config JSON */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                Auto-Generated .mcp.json / .cursor/mcp.json
              </span>
              <button
                type="button"
                onClick={() => copyText("mcpjson", MCP_CONFIG_SNIPPET)}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-[#25F4EE] hover:underline cursor-pointer"
              >
                {copiedKey === "mcpjson" ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Copied JSON</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-xl bg-[#080808] border border-[#2F2F2F] p-3 text-[11px] font-mono text-[#d4d4d4] overflow-x-auto">
              {MCP_CONFIG_SNIPPET}
            </pre>
          </div>

          <div className="rounded-xl bg-[#16101f] border border-[#A855F7]/35 px-3.5 py-2.5 text-[11.5px] text-[#E9D5FF] flex items-start gap-2.5">
            <MessageSquare className="w-4 h-4 text-[#A855F7] shrink-0 mt-0.5" />
            <span>
              <strong className="text-white">Parallel Team Demo Tip:</strong> Run{" "}
              <code className="font-mono text-[#25F4EE]">baton init</code> in two
              separate repos for User 1 &amp; User 2. Just talk to your coding
              agents naturally — they will query each other through Baton&apos;s
              Brain autonomously!
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
