"use client";

/**
 * ============================================================================
 * FILE: src/components/chat/SpacesSidebar.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Left-side dual-column navigation shell (Panes 1 & 2 of the dashboard):
 *   1. Far-left slim icon rail (`52px`) for switching top-level center views
 *      (`spaces` | `graph` | `mermaid`), opening the PM Rules or MCP modals,
 *      returning to `/`, and switching the active human posting persona.
 *   2. Spaces channel list (`208px`) showing Pinned and Recent Spaces, an
 *      inline `+` Space creator form, and a bottom MCP Live sync status card
 *      with a 1-click "Connect Local Agent" trigger.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - spaces / activeSpaceId / onSelectSpace / onCreateSpace: Manage channel
 *     list selection and creation (`POST /api/spaces` via `BatonApp`).
 *   - activeRailMode / onChangeRailMode: Switch center stage between Spaces,
 *     React Flow Graph, and Mermaid SVG.
 *   - currentPersona / personas / onChangePersona: Controls the bottom-left
 *     human teammate identity switcher popover.
 *   - globalContext / nodes / onOpenMcpModal / onOpenPmRulesModal: Drive the
 *     bottom MCP synced-pod counter and quick modal launchers.
 *   - handleCreate / renderSpaceIcon: Form submission for new Spaces and
 *     kind/id-based Space icon selection.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding new icon-rail views, customizing Space channel grouping or icons,
 *     or updating the persona switcher / bottom MCP status card.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing the list of demo personas (`PERSONAS` is defined in `BatonApp.tsx`).
 *   - Changing Space creation persistence (`POST /api/spaces`).
 *   - Preserve the fixed sidebar width invariants (`w-[52px]` icon rail +
 *     `w-[208px]` Spaces column, `bg-[#F7F7F8]`, `border-[#E8E8EC]`) so the
 *     center chat column retains stable geometry.
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/BatonApp.tsx` (Panes 1 & 2).
 *   - Calls: `AgentAvatar` from `./AgentAvatar`, Next.js `<Link href="/">`, and
 *     parent callbacks in `BatonApp`; no direct `fetch`.
 * ============================================================================
 */

import React, { useState } from "react";
import Link from "next/link";
import {
  BookOpen,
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
import { AgentAvatar, BatonLogoMark } from "./AgentAvatar";

/** Props passed from `BatonApp` into the dual-column left navigation sidebar. */
interface SpacesSidebarProps {
  /** All workspace Spaces partitioned into Pinned and Recent sections. */
  spaces: Space[];
  /** Currently selected Space ID highlighted in the list. */
  activeSpaceId: string;
  /** Selects a Space and switches the center stage to its Messages tab. */
  onSelectSpace: (spaceId: string) => void;
  /** Creates a new Space channel via `POST /api/spaces`. */
  onCreateSpace: (name: string) => Promise<void>;
  /** Active top-level view controlled by the slim left icon rail. */
  activeRailMode: "spaces" | "graph" | "mermaid";
  /** Updates the top-level center view mode in `BatonApp`. */
  onChangeRailMode: (mode: "spaces" | "graph" | "mermaid") => void;
  /** Brain global rules version used to compute `syncedCount`. */
  globalContext: GlobalContext;
  /** Connected agent pods used to calculate the live MCP sync counter. */
  nodes: DomainNode[];
  /** Active human teammate identity used when sending chat messages. */
  currentPersona: { name: string; role: string };
  /** Full selectable persona catalog from `BatonApp`. */
  personas: { name: string; role: string }[];
  /** Switches the active human persona. */
  onChangePersona: (persona: { name: string; role: string }) => void;
  /** Opens `CliQuickstartModal` to connect local folders/agents. */
  onOpenMcpModal: () => void;
  /** Opens `PmAdminRulesModal` to edit/broadcast PM Global Rules. */
  onOpenPmRulesModal: () => void;
}

/**
 * Dual-column OpenMeld-inspired left navigation: `52px` icon rail + `208px`
 * Spaces list with inline creation, persona switcher, and MCP status footer.
 */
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
  /** Toggles the inline new-Space text input beneath the "Spaces" header. */
  const [creatingSpace, setCreatingSpace] = useState(false);
  /** Controlled draft name for creating a new Space. */
  const [newSpaceName, setNewSpaceName] = useState("");
  /** Toggles the bottom-left human persona switcher popover. */
  const [personaOpen, setPersonaOpen] = useState(false);

  // Partition Spaces into pinned (top) vs. recent (bottom) groups.
  const pinnedSpaces = spaces.filter((s) => s.pinned);
  const recentSpaces = spaces.filter((s) => !s.pinned);

  // Count pods whose ACKed rules version matches or exceeds the Brain's active version.
  const syncedCount = nodes.filter(
    (n) =>
      n.status !== "rule_update" &&
      n.ackedContextVersion >= globalContext.contextVersion
  ).length;

  /** Submits the inline new-Space form and collapses the input on completion. */
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSpaceName.trim()) return;
    await onCreateSpace(newSpaceName.trim());
    setNewSpaceName("");
    setCreatingSpace(false);
  };

  /** Picks a contextual 24px icon badge for each Space row based on `kind` or `id`. */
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
      <span className="w-6 h-6 rounded-lg bg-[#111114] border border-black/[0.12] inline-flex items-center justify-center shrink-0 relative">
        <span className="w-2.5 h-2.5 rounded-full bg-[#25F4EE] absolute top-1 left-1" />
        <span className="w-2.5 h-2.5 rounded-full bg-[#FE2C55] absolute bottom-1 right-1 mix-blend-screen" />
      </span>
    );
  };

  return (
    <div className="flex h-full shrink-0 select-none">
      {/* Pane 1: Far-Left Slim Icon Rail (52px fixed width) */}
      <aside className="w-[52px] bg-[#F7F7F8] border-r border-[#E8E8EC] flex flex-col items-center py-3 justify-between">
        {/* Top Navigation Icons: View Mode Switchers & Modal Triggers (Brand Home is `[⚡] Baton` in header) */}
        <div className="flex flex-col items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => onChangeRailMode("spaces")}
            title="Baton Channels (Human + Agent Chat)"
            aria-label="Baton Channels"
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

          <Link
            href="/docs"
            target="_blank"
            rel="noreferrer"
            title="Baton Docs & Real-Project Playbook"
            aria-label="Baton Docs and Playbook"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#6E6E77] hover:bg-black/[0.04] hover:text-[#00A8A3] transition-colors"
          >
            <BookOpen className="w-[18px] h-[18px]" />
          </Link>
        </div>

        {/* Bottom Active Human Persona Switcher & Popover */}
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
                Post in Baton as…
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

      {/* Pane 2: Baton Channel Column (208px fixed width) */}
      <aside className="w-[208px] bg-[#F7F7F8] border-r border-[#E8E8EC] flex flex-col">
        {/* Baton Brand Header (Logo + Wordmark) + New Channel Toggle */}
        <div className="h-[52px] px-3.5 flex items-center justify-between border-b border-transparent">
          <Link
            href="/"
            title="Baton — Human + Local Agent Hub"
            className="flex items-center gap-2 hover:opacity-85 transition-opacity min-w-0"
          >
            <BatonLogoMark size="sm" />
            <span className="text-[14.5px] font-semibold text-[#111114] tracking-[-0.015em] truncate">
              Baton
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setCreatingSpace((v) => !v)}
            title="New Channel"
            aria-label="New Channel"
            className="w-6 h-6 rounded-md text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Inline New Channel Input Form */}
        {creatingSpace && (
          <form onSubmit={handleCreate} className="px-2.5 pb-2">
            <input
              type="text"
              autoFocus
              value={newSpaceName}
              onChange={(e) => setNewSpaceName(e.target.value)}
              placeholder="New channel name..."
              className="w-full rounded-lg bg-white border border-black/[0.12] px-2.5 py-1.5 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
            />
          </form>
        )}

        {/* Scrollable Space Channel Lists (Pinned + Recent) */}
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

        {/* Bottom MCP Live Sync Card + Connect Local Agent CTA */}
        <div className="p-2.5 border-t border-[#E8E8EC]">
          <div className="rounded-xl bg-white border border-black/[0.07] p-2.5 space-y-2 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#111114]">
                <span className="w-2 h-2 rounded-full bg-[#00C2BC] ring-2 ring-[#25F4EE]/35" />
                MCP Live
              </span>
              <span className="font-mono text-[10.5px] text-[#6E6E77]">
                {syncedCount}/{nodes.length} · v{globalContext.contextVersion}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenMcpModal}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg bg-[#111114] hover:bg-[#FE2C55] text-white text-[11.5px] font-medium transition-colors cursor-pointer"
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
