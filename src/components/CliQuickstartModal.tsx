"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Terminal, X } from "lucide-react";

interface CliQuickstartModalProps {
  open: boolean;
  onClose: () => void;
}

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

  const joinCmd = "npm run join -- ./path/to/your-repo";
  const selfCmd = "npm run join -- .";

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Zero-Friction CLI Onboarding"
        className="w-full max-w-lg rounded-2xl bg-[#121212] border border-[#2F2F2F] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#2F2F2F] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#25F4EE]/15 border border-[#25F4EE]/40 flex items-center justify-center text-[#25F4EE]">
              <Terminal className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">
                Zero-Friction CLI Onboarding
              </h2>
              <p className="text-[11.5px] text-[#A3A3A3]">
                Extract high-signal intent & inject{" "}
                <code className="font-mono text-[#25F4EE]">
                  .baton/CURRENT_CONTEXT.md
                </code>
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

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#A3A3A3]">
              Onboard Any Local Repository
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#080808] border border-[#2F2F2F] px-3.5 py-2.5 font-mono text-xs text-[#25F4EE]">
              <span className="truncate">{joinCmd}</span>
              <button
                type="button"
                onClick={() => copyCmd("repo", joinCmd)}
                aria-label="Copy onboard command"
                className="shrink-0 p-1 rounded hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
              >
                {copiedKey === "repo" ? (
                  <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[10.5px] font-mono uppercase tracking-wider text-[#A3A3A3]">
              Or Test Immediately on This Repo
            </div>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#080808] border border-[#2F2F2F] px-3.5 py-2.5 font-mono text-xs text-white">
              <span className="truncate">{selfCmd}</span>
              <button
                type="button"
                onClick={() => copyCmd("self", selfCmd)}
                aria-label="Copy self onboard command"
                className="shrink-0 p-1 rounded hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
              >
                {copiedKey === "self" ? (
                  <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-[#181818] border border-[#2F2F2F] p-3.5 space-y-1.5 text-xs">
            <div className="font-semibold text-white">
              What gets extracted in &lt;2 seconds:
            </div>
            <ul className="space-y-1 text-[#A3A3A3] text-[11.5px] leading-relaxed">
              <li>
                • Git author & active branch + last 8 commits (Git Momentum)
              </li>
              <li>
                • Depth-3 skeleton + deep (depth-8) source annotation scan
              </li>
              <li>
                • Manifests & docs up to 50KB (<code className="font-mono">package.json</code>, <code className="font-mono">README.md</code>, <code className="font-mono">AGENTS.md</code>)
              </li>
              <li>
                • Structured comments: <code className="font-mono text-[#25F4EE]">@intent</code>,{" "}
                <code className="font-mono text-[#25F4EE]">@constraint</code>,{" "}
                <code className="font-mono text-[#25F4EE]">@contract</code>,{" "}
                <code className="font-mono text-[#FE2C55]">@ruled-out</code>
              </li>
            </ul>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-[#25F4EE] bg-[#0e1a1a] border border-[#25F4EE]/30 rounded-lg px-3 py-2">
            <span>● Live canvas sync active — new nodes appear within 2s</span>
          </div>
        </div>
      </div>
    </div>
  );
}
