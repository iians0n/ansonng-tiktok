"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  Cpu,
  GitBranch,
  MessageSquare,
  Network,
  Radio,
  RotateCcw,
  Shield,
} from "lucide-react";
import type { ExecutionMode, GlobalContext, LlmStatus } from "@/lib/types";

export type ActiveView = "graph" | "relay" | "mermaid" | "ledger";

interface TopCommandBarProps {
  globalContext: GlobalContext;
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  executionMode: ExecutionMode;
  onChangeMode: (mode: ExecutionMode) => void;
  llmStatus: LlmStatus;
  openQuestionCount: number;
  pendingRuleCount: number;
  eventCount: number;
  onOpenPmRulesModal: () => void;
  onOpenMcpModal: () => void;
  onResetWorkspace: (profile: "real_repos" | "empty") => Promise<void>;
  isResetting: boolean;
}

export function TopCommandBar({
  globalContext,
  activeView,
  onChangeView,
  executionMode,
  onChangeMode,
  llmStatus,
  openQuestionCount,
  pendingRuleCount,
  eventCount,
  onOpenPmRulesModal,
  onOpenMcpModal,
  onResetWorkspace,
  isResetting,
}: TopCommandBarProps) {
  const [resetMenuOpen, setResetMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setResetMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <header className="h-14 shrink-0 bg-[#010101] border-b border-[#2F2F2F] px-3 xl:px-4 flex items-center justify-between gap-2 z-40 select-none overflow-visible">
      {/* Left: Baton Wordmark + Active Workspace */}
      <div className="flex items-center gap-2 min-w-0 shrink">
        <Link
          href="/"
          className="flex items-center gap-2 shrink-0 hover:opacity-90 transition-opacity"
          title="Back to Baton Landing Page"
        >
          <div className="relative w-7 h-7 rounded-lg bg-[#121212] border border-[#2F2F2F] flex items-center justify-center overflow-hidden">
            <span
              className="absolute inset-0 opacity-20"
              style={{
                background:
                  "linear-gradient(135deg, #25F4EE 0%, transparent 50%, #A855F7 100%)",
              }}
            />
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              className="relative z-10"
            >
              <path
                d="M14.5 2L5.5 13H12L10.5 22L19.5 11H13L14.5 2Z"
                stroke="#25F4EE"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M16 3.5L7 14.5H13.5L12 22.5"
                stroke="#A855F7"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.85"
              />
            </svg>
          </div>
          <span className="font-bold tracking-tight text-white text-[15px]">
            BATON
          </span>
        </Link>

        <span className="h-4 w-px bg-[#2F2F2F] shrink-0 hidden sm:inline" />

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[12.5px] font-medium text-white truncate max-w-[96px] lg:max-w-[140px] 2xl:max-w-[190px] hidden sm:inline">
            {globalContext.projectName}
          </span>
          <span className="px-1.5 py-0.5 text-[10.5px] font-mono rounded bg-[#161616] border border-[#2F2F2F] text-[#25F4EE] shrink-0">
            Rules v{globalContext.contextVersion}
          </span>
        </div>
      </div>

      {/* Center: View Switcher */}
      <nav
        aria-label="Workspace Views"
        className="flex items-center bg-[#121212] border border-[#2F2F2F] rounded-lg p-0.5 shrink-0"
      >
        <button
          type="button"
          onClick={() => onChangeView("graph")}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeView === "graph"
              ? "bg-[#222222] text-white shadow-sm"
              : "text-[#A3A3A3] hover:text-white"
          }`}
        >
          <Network className="w-3.5 h-3.5 text-[#25F4EE]" />
          <span>Parallel Graph</span>
          {pendingRuleCount > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-semibold bg-[#F59E0B]/20 text-[#F59E0B] border border-[#F59E0B]/40">
              {pendingRuleCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onChangeView("relay")}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeView === "relay"
              ? "bg-[#222222] text-white shadow-sm"
              : "text-[#A3A3A3] hover:text-white"
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#A855F7]" />
          <span>Agent Relay</span>
          {openQuestionCount > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-semibold bg-[#A855F7]/25 text-[#D8B4FE] border border-[#A855F7]/50">
              {openQuestionCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onChangeView("mermaid")}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeView === "mermaid"
              ? "bg-[#222222] text-white shadow-sm"
              : "text-[#A3A3A3] hover:text-white"
          }`}
        >
          <GitBranch className="w-3.5 h-3.5 text-[#25F4EE]" />
          <span>Mermaid</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeView("ledger")}
          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            activeView === "ledger"
              ? "bg-[#222222] text-white shadow-sm"
              : "text-[#A3A3A3] hover:text-white"
          }`}
        >
          <Activity className="w-3.5 h-3.5 text-[#25F4EE]" />
          <span>Ledger</span>
          <span className="ml-0.5 text-[10px] font-mono text-[#A3A3A3]">
            {eventCount}
          </span>
        </button>
      </nav>

      {/* Right: Mode Switcher + Connect MCP + Reset + PM Rules Admin CTA */}
      <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
        <div
          className="flex items-center bg-[#121212] border border-[#2F2F2F] rounded-lg p-0.5"
          title={
            llmStatus.configured
              ? `Live LLM Ready: ${llmStatus.provider}/${llmStatus.model}`
              : "No LLM API key set — Recorded Run works offline with zero setup"
          }
        >
          <button
            type="button"
            onClick={() => onChangeMode("live")}
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
              executionMode === "live"
                ? "bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40"
                : "text-[#A3A3A3] hover:text-white border border-transparent"
            }`}
          >
            <Radio className="w-3 h-3" />
            <span>Live API</span>
            {!llmStatus.configured && (
              <AlertTriangle className="w-3 h-3 text-[#F59E0B]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeMode("replay")}
            className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
              executionMode === "replay"
                ? "bg-[#222222] text-white border border-[#25F4EE]/35"
                : "text-[#A3A3A3] hover:text-white border border-transparent"
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#25F4EE]" />
            <span>Recorded Run</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenMcpModal}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#121212] hover:bg-[#222222] border border-[#2F2F2F] text-xs font-mono text-[#25F4EE] transition-colors cursor-pointer"
          title="Connect coding agents autonomously via MCP (baton init)"
          aria-label="Connect MCP Server"
        >
          <Cpu className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Connect MCP</span>
        </button>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            disabled={isResetting}
            onClick={() => setResetMenuOpen((v) => !v)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#121212] hover:bg-[#222222] border border-[#2F2F2F] text-xs text-[#A3A3A3] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            title="Reset Workspace"
            aria-label="Reset Workspace menu"
          >
            <RotateCcw
              className={`w-3.5 h-3.5 ${isResetting ? "animate-spin" : ""}`}
            />
            <ChevronDown className="w-3 h-3" />
          </button>

          {resetMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-60 rounded-xl bg-[#121212] border border-[#2F2F2F] shadow-2xl p-1.5 z-50">
              <div className="px-2.5 py-1.5 text-[10px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                Reset Workspace Baseline
              </div>
              <button
                type="button"
                onClick={() => {
                  setResetMenuOpen(false);
                  void onResetWorkspace("real_repos");
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-white hover:bg-[#222222] transition-colors cursor-pointer"
              >
                <div className="font-medium">5-Pod Parallel Baseline</div>
                <div className="text-[11px] text-[#A3A3A3]">
                  5 MCP pods, 3 PM rules, live peer Q&A
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetMenuOpen(false);
                  void onResetWorkspace("empty");
                }}
                className="w-full text-left px-2.5 py-2 rounded-lg text-xs text-white hover:bg-[#222222] transition-colors cursor-pointer"
              >
                <div className="font-medium">Clean Slate (Empty)</div>
                <div className="text-[11px] text-[#A3A3A3]">
                  Wire fresh repos with `baton init .`
                </div>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenPmRulesModal}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F59E0B] hover:bg-[#fbbf24] active:scale-[0.98] text-black text-xs font-bold whitespace-nowrap shadow-[0_0_18px_rgba(245,158,11,0.3)] transition-all cursor-pointer"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>
            PM Rules <span className="hidden lg:inline">(Admin)</span>
          </span>
        </button>
      </div>
    </header>
  );
}
