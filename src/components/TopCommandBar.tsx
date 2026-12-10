"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  GitBranch,
  Network,
  Radio,
  RotateCcw,
  Terminal,
  Zap,
} from "lucide-react";
import type { ExecutionMode, GlobalContext, LlmStatus } from "@/lib/types";

export type ActiveView = "graph" | "mermaid" | "ledger";

interface TopCommandBarProps {
  globalContext: GlobalContext;
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  executionMode: ExecutionMode;
  onChangeMode: (mode: ExecutionMode) => void;
  llmStatus: LlmStatus;
  conflictCount: number;
  eventCount: number;
  onOpenInjectModal: () => void;
  onOpenCliModal: () => void;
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
  conflictCount,
  eventCount,
  onOpenInjectModal,
  onOpenCliModal,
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
    <header className="h-14 shrink-0 bg-[#010101] border-b border-[#2F2F2F] px-3 xl:px-4 flex items-center justify-between gap-2 z-30 select-none overflow-x-auto">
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
                  "linear-gradient(135deg, #25F4EE 0%, transparent 50%, #FE2C55 100%)",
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
                stroke="#FE2C55"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.75"
              />
            </svg>
          </div>
          <span className="font-bold tracking-tight text-white text-[15px]">
            BATON
          </span>
        </Link>

        <span className="h-4 w-px bg-[#2F2F2F] shrink-0 hidden sm:inline" />

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[12.5px] font-medium text-white truncate max-w-[100px] lg:max-w-[140px] 2xl:max-w-[190px] hidden sm:inline">
            {globalContext.projectName}
          </span>
          <span className="px-1.5 py-0.5 text-[10.5px] font-mono rounded bg-[#161616] border border-[#2F2F2F] text-[#25F4EE] shrink-0">
            v{globalContext.contextVersion}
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
          <span>Graph</span>
          <span className="hidden xl:inline">View</span>
          {conflictCount > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono font-semibold bg-[#FE2C55]/20 text-[#FE2C55] border border-[#FE2C55]/40">
              {conflictCount}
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
          <span className="hidden 2xl:inline">Architecture</span>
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

      {/* Right: Mode Switcher + CLI + Reset + Primary CTA */}
      <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
        <div
          className="flex items-center bg-[#121212] border border-[#2F2F2F] rounded-lg p-0.5"
          title={
            llmStatus.configured
              ? `Live LLM Ready: ${llmStatus.provider}/${llmStatus.model}`
              : "No API key set on server — Recorded Real Run works offline with zero setup"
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
            <span>
              Recorded <span className="hidden 2xl:inline">Real </span>Run
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenCliModal}
          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#121212] hover:bg-[#222222] border border-[#2F2F2F] text-xs font-mono text-[#A3A3A3] hover:text-[#25F4EE] transition-colors cursor-pointer"
          title="Onboard a real local repo with npm run join"
          aria-label="Open CLI Join instructions"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span className="hidden 2xl:inline">CLI Join</span>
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
            <div className="absolute right-0 mt-1.5 w-56 rounded-xl bg-[#121212] border border-[#2F2F2F] shadow-2xl p-1.5 z-50">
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
                <div className="font-medium">Seeded Demo Topology</div>
                <div className="text-[11px] text-[#A3A3A3]">
                  5 services, 10 ADRs, 10 dead-ends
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
                  Onboard fresh local repos via CLI
                </div>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenInjectModal}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FE2C55] hover:bg-[#ff3e64] active:scale-[0.98] text-white text-xs font-semibold whitespace-nowrap shadow-[0_0_18px_rgba(254,44,85,0.35)] transition-all cursor-pointer"
        >
          <Zap className="w-3.5 h-3.5 fill-current" />
          <span>
            Inject <span className="hidden lg:inline">Requirement </span>Change
          </span>
        </button>
      </div>
    </header>
  );
}
