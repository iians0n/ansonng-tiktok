"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  Cpu,
  FileCode2,
  GitBranch,
  MessageSquare,
  Network,
  Plus,
  Shield,
  Sparkles,
} from "lucide-react";
import type { DomainNode, GlobalContext, Space } from "@/lib/types";
import { AgentAvatar } from "./AgentAvatar";

interface SpacesSidebarProps {
  spaces: Space[];
  activeSpaceId: string;
  onSelectSpace: (spaceId: string) => void;
  onCreateSpace: (name: string) => Promise<void>;
  activeRailMode: "spaces" | "graph" | "mermaid";
  onChangeRailMode: (mode: "spaces" | "graph" | "mermaid") => void;
  globalContext: GlobalContext;
  nodes: DomainNode[];
  currentPersona: { name: string; role: string };
  personas: { name: string; role: string }[];
  onChangePersona: (persona: { name: string; role: string }) => void;
  onOpenMcpModal: () => void;
  onOpenPmRulesModal: () => void;
}

export function SpacesSidebar({
  spaces,
  activeSpaceId,
  onSelectSpace,
  onCreateSpace,
  activeRailMode,
  onChangeRailMode,
  globalContext,
  nodes,
  currentPersona,
  personas,
  onChangePersona,
  onOpenMcpModal,
  onOpenPmRulesModal,
}: SpacesSidebarProps) {
  const [creatingSpace, setCreatingSpace] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [personaOpen, setPersonaOpen] = useState(false);

  const pinnedSpaces = spaces.filter((s) => s.pinned);
  const recentSpaces = spaces.filter((s) => !s.pinned);

  const syncedCount = nodes.filter(
    (n) =>
      n.status !== "rule_update" &&
      n.ackedContextVersion >= globalContext.contextVersion
  ).length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSpaceName.trim()) return;
    await onCreateSpace(newSpaceName.trim());
    setNewSpaceName("");
    setCreatingSpace(false);
  };

  const renderSpaceIcon = (space: Space) => {
    if (space.kind === "brain") {
      return <AgentAvatar name="Baton Brain" type="brain" size="sm" />;
    }
    if (space.kind === "handoff") {
      return (
        <span className="w-6 h-6 rounded-lg bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] inline-flex items-center justify-center shrink-0">
          <Sparkles className="w-3.5 h-3.5" />
        </span>
      );
    }
    if (space.id.includes("contract")) {
      return (
        <span className="w-6 h-6 rounded-lg bg-[#F5F3FF] border border-[#EDE9FE] text-[#7C3AED] inline-flex items-center justify-center shrink-0">
          <FileCode2 className="w-3.5 h-3.5" />
        </span>
      );
    }
    return (
      <span className="w-6 h-6 rounded-lg bg-white border border-black/[0.08] inline-flex items-center justify-center shrink-0 relative">
        <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] absolute top-1 left-1" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#D97757] absolute bottom-1 right-1" />
      </span>
    );
  };

  return (
    <div className="flex h-full shrink-0 select-none">
      {/* Far-Left Slim Icon Rail (Modeled on OpenMeld) */}
      <aside className="w-[52px] bg-[#F7F7F8] border-r border-[#E8E8EC] flex flex-col items-center py-3 justify-between">
        <div className="flex flex-col items-center gap-2">
          <Link
            href="/"
            title="Back to Baton Overview"
            className="w-8 h-8 rounded-[10px] bg-[#18181B] text-white flex items-center justify-center shadow-sm hover:opacity-90 transition-opacity mb-2"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M14.5 2L5.5 13H12L10.5 22L19.5 11H13L14.5 2Z"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </Link>

          <button
            type="button"
            onClick={() => onChangeRailMode("spaces")}
            title="Spaces (Human + Agent Chat)"
            aria-label="Spaces"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              activeRailMode === "spaces"
                ? "bg-white text-[#111114] shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-black/[0.06]"
                : "text-[#6E6E77] hover:bg-black/[0.04] hover:text-[#111114]"
            }`}
          >
            <MessageSquare className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => onChangeRailMode("graph")}
            title="Parallel Pods Graph"
            aria-label="Parallel Pods Graph"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              activeRailMode === "graph"
                ? "bg-white text-[#111114] shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-black/[0.06]"
                : "text-[#6E6E77] hover:bg-black/[0.04] hover:text-[#111114]"
            }`}
          >
            <Network className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onClick={() => onChangeRailMode("mermaid")}
            title="Mermaid Architecture"
            aria-label="Mermaid Architecture"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              activeRailMode === "mermaid"
                ? "bg-white text-[#111114] shadow-[0_1px_3px_rgba(0,0,0,0.08)] border border-black/[0.06]"
                : "text-[#6E6E77] hover:bg-black/[0.04] hover:text-[#111114]"
            }`}
          >
            <GitBranch className="w-[18px] h-[18px]" />
          </button>

          <div className="w-6 h-px bg-[#E5E5EA] my-1" />

          <button
            type="button"
            onClick={onOpenPmRulesModal}
            title="PM / Admin Global Rules"
            aria-label="PM Global Rules"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#6E6E77] hover:bg-black/[0.04] hover:text-[#111114] transition-colors cursor-pointer"
          >
            <Shield className="w-[18px] h-[18px]" />
          </button>

          <button
            type="button"
            onClick={onOpenMcpModal}
            title="Effortless MCP Onboarding (baton init)"
            aria-label="Connect Local Agent via MCP"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#6E6E77] hover:bg-black/[0.04] hover:text-[#2563EB] transition-colors cursor-pointer"
          >
            <Cpu className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Bottom Active Human Persona Switcher */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setPersonaOpen((v) => !v)}
            title={`Posting as ${currentPersona.name} (click to switch teammate)`}
            className="p-0.5 rounded-full hover:ring-2 hover:ring-[#2563EB]/30 transition-all cursor-pointer"
          >
            <AgentAvatar name={currentPersona.name} type="human" size="md" />
          </button>

          {personaOpen && (
            <div className="absolute bottom-10 left-1 w-56 rounded-2xl bg-white border border-black/[0.09] shadow-[0_12px_36px_rgba(0,0,0,0.12)] p-1.5 z-50">
              <div className="px-2.5 py-1.5 text-[10.5px] font-medium text-[#6E6E77]">
                Post in Spaces as…
              </div>
              {personas.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => {
                    onChangePersona(p);
                    setPersonaOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                    currentPersona.name === p.name
                      ? "bg-[#EFF6FF] text-[#1D4ED8] font-semibold"
                      : "text-[#111114] hover:bg-[#F4F4F5]"
                  }`}
                >
                  <AgentAvatar name={p.name} type="human" size="sm" />
                  <div className="min-w-0">
                    <div className="truncate">{p.name}</div>
                    <div className="text-[10.5px] text-[#6E6E77] font-normal truncate">
                      {p.role}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* Spaces Column (Modeled on OpenMeld) */}
      <aside className="w-[208px] bg-[#F7F7F8] border-r border-[#E8E8EC] flex flex-col">
        <div className="h-[52px] px-3.5 flex items-center justify-between border-b border-transparent">
          <span className="text-[14px] font-semibold text-[#111114] tracking-[-0.01em]">
            Spaces
          </span>
          <button
            type="button"
            onClick={() => setCreatingSpace((v) => !v)}
            title="New Space"
            aria-label="New Space"
            className="w-6 h-6 rounded-md text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] flex items-center justify-center transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {creatingSpace && (
          <form onSubmit={handleCreate} className="px-2.5 pb-2">
            <input
              type="text"
              autoFocus
              value={newSpaceName}
              onChange={(e) => setNewSpaceName(e.target.value)}
              placeholder="New space name..."
              className="w-full rounded-lg bg-white border border-black/[0.12] px-2.5 py-1.5 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
            />
          </form>
        )}

        <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-4">
          {/* Pinned Spaces */}
          <div>
            <div className="px-2 py-1 flex items-center gap-1 text-[11px] font-medium text-[#6E6E77]">
              <span>Pinned</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </div>
            <div className="space-y-0.5 mt-0.5">
              {pinnedSpaces.map((s) => {
                const isActive =
                  activeRailMode === "spaces" && activeSpaceId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onChangeRailMode("spaces");
                      onSelectSpace(s.id);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-all cursor-pointer ${
                      isActive
                        ? "bg-[#EBEBEF] text-[#111114] font-semibold"
                        : "text-[#3F3F46] hover:bg-black/[0.04] font-medium"
                    }`}
                  >
                    {renderSpaceIcon(s)}
                    <span className="truncate">{s.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent Spaces */}
          {recentSpaces.length > 0 && (
            <div>
              <div className="px-2 py-1 flex items-center gap-1 text-[11px] font-medium text-[#6E6E77]">
                <span>Recent</span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </div>
              <div className="space-y-0.5 mt-0.5">
                {recentSpaces.map((s) => {
                  const isActive =
                    activeRailMode === "spaces" && activeSpaceId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onChangeRailMode("spaces");
                        onSelectSpace(s.id);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] transition-all cursor-pointer ${
                        isActive
                          ? "bg-[#EBEBEF] text-[#111114] font-semibold"
                          : "text-[#52525B] hover:bg-black/[0.04] font-medium"
                      }`}
                    >
                      {renderSpaceIcon(s)}
                      <span className="truncate">{s.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Effortless MCP Onboarding Card */}
        <div className="p-2.5 border-t border-[#E8E8EC]">
          <div className="rounded-xl bg-white border border-black/[0.07] p-2.5 space-y-2 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#111114]">
                <span className="w-2 h-2 rounded-full bg-[#10B981]" />
                MCP Live
              </span>
              <span className="font-mono text-[10.5px] text-[#6E6E77]">
                {syncedCount}/{nodes.length} · v{globalContext.contextVersion}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenMcpModal}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-[11.5px] font-medium transition-colors cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>Connect Local Agent</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
