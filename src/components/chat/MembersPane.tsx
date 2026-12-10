"use client";

import React, { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { DomainNode, GlobalContext } from "@/lib/types";
import { AgentAvatar, inferAgentKind } from "./AgentAvatar";

interface MembersPaneProps {
  globalContext: GlobalContext;
  nodes: DomainNode[];
  onClose: () => void;
  onMentionInChat: (label: string) => void;
  onSelectPodForHandoff: (nodeId: string) => void;
  onSyncPodViaMcp: (nodeId: string) => Promise<void>;
  onOpenBrainSpace: () => void;
  onOpenMcpModal: () => void;
}

export function MembersPane({
  globalContext,
  nodes,
  onClose,
  onMentionInChat,
  onSelectPodForHandoff,
  onSyncPodViaMcp,
  onOpenBrainSpace,
  onOpenMcpModal,
}: MembersPaneProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [collapsedOwners, setCollapsedOwners] = useState<Record<string, boolean>>({});
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const groupedByOwner = useMemo(() => {
    const map = new Map<string, DomainNode[]>();
    const q = query.trim().toLowerCase();
    for (const node of nodes) {
      if (
        q &&
        !node.humanOwner.toLowerCase().includes(q) &&
        !node.activeAgent.toLowerCase().includes(q) &&
        !node.name.toLowerCase().includes(q)
      ) {
        continue;
      }
      const list = map.get(node.humanOwner) || [];
      list.push(node);
      map.set(node.humanOwner, list);
    }
    return Array.from(map.entries());
  }, [nodes, query]);

  const totalMembersCount = 1 + nodes.length * 2;

  const toggleOwner = (owner: string) => {
    setCollapsedOwners((prev) => ({ ...prev, [owner]: !prev[owner] }));
  };

  const handleSync = async (nodeId: string) => {
    setSyncingId(nodeId);
    try {
      await onSyncPodViaMcp(nodeId);
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <aside className="w-[232px] shrink-0 bg-white border-l border-[#E8E8EC] flex flex-col h-full select-none">
      {/* Header matching OpenMeld's "Members 5  🔍  ×" */}
      <div className="h-[52px] px-4 border-b border-[#E8E8EC] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[14px] font-semibold text-[#111114]">
            Members
          </span>
          <span className="text-[12.5px] text-[#6E6E77] tabular-nums">
            {totalMembersCount}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search members"
            className="w-7 h-7 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.04] flex items-center justify-center cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close members pane"
            className="w-7 h-7 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.04] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="px-3 py-2 border-b border-[#F0F0F3]">
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter people or agents..."
            className="w-full rounded-lg bg-[#F7F7F8] border border-black/[0.08] px-2.5 py-1.5 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {/* Organization: Baton Brain */}
        <div>
          <div className="px-1.5 pb-1.5 text-[11px] font-medium text-[#6E6E77]">
            Organization
          </div>
          <button
            type="button"
            onClick={onOpenBrainSpace}
            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-[#F4F4F5] transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AgentAvatar name="Baton Brain" type="brain" size="sm" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-medium text-[#111114] truncate">
                    Baton Brain
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] shrink-0" />
                </div>
                <div className="text-[10.5px] font-mono text-[#6E6E77]">
                  Rules v{globalContext.contextVersion} · MCP Hub
                </div>
              </div>
            </div>
          </button>
        </div>

        {/* People & Agents Tree (OpenMeld Signature Hierarchy!) */}
        <div>
          <div className="px-1.5 pb-1.5 text-[11px] font-medium text-[#6E6E77]">
            People &amp; Agents
          </div>

          <div className="space-y-1.5">
            {groupedByOwner.map(([owner, ownerNodes]) => {
              const isCollapsed = Boolean(collapsedOwners[owner]);
              return (
                <div key={owner} className="space-y-0.5">
                  {/* Human Row */}
                  <button
                    type="button"
                    onClick={() => toggleOwner(owner)}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl hover:bg-[#F4F4F5] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AgentAvatar name={owner} type="human" size="sm" />
                      <span className="text-[13px] font-medium text-[#111114] truncate">
                        {owner}
                      </span>
                    </div>
                    <span className="w-5 h-5 rounded-md bg-[#F4F4F5] flex items-center justify-center text-[#6E6E77] shrink-0">
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {/* Indented Local Coding Agents under their paired Human */}
                  {!isCollapsed &&
                    ownerNodes.map((node) => {
                      const shortAgent = node.activeAgent.replace(
                        /\s*\(MCP\)$/i,
                        ""
                      );
                      const sharedAgentCount = nodes.filter(
                        (x) =>
                          x.activeAgent
                            .replace(/\s*\(MCP\)$/i, "")
                            .toLowerCase() === shortAgent.toLowerCase()
                      ).length;
                      const mentionLabel =
                        sharedAgentCount > 1 ? node.name : shortAgent;
                      const needsSync =
                        node.status === "rule_update" ||
                        node.ackedContextVersion < globalContext.contextVersion;

                      return (
                        <div
                          key={node.id}
                          className="ml-5 rounded-xl px-2 py-1.5 hover:bg-[#F4F4F5] transition-colors group"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => onMentionInChat(mentionLabel)}
                              title={`Click to @mention ${mentionLabel} in chat`}
                              className="flex items-center gap-2 min-w-0 text-left cursor-pointer flex-1"
                            >
                              <AgentAvatar
                                name={shortAgent}
                                type="agent"
                                agentKind={inferAgentKind(shortAgent)}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[12.5px] font-medium text-[#111114] truncate">
                                    {shortAgent}
                                  </span>
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      needsSync ? "bg-[#D97706]" : "bg-[#10B981]"
                                    }`}
                                  />
                                </div>
                                <div className="flex items-center gap-1 text-[10.5px] text-[#6E6E77] truncate">
                                  <span className="truncate">
                                    {node.name} · v{node.ackedContextVersion}
                                  </span>
                                  {node.repoPath && (
                                    <span
                                      title={`Connected on disk: ${node.repoPath}`}
                                      className="px-1 py-[0.5px] rounded bg-[#ECFDF5] text-[#047857] font-mono text-[9.5px] shrink-0"
                                    >
                                      disk
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>

                            <div className="flex items-center gap-0.5 shrink-0">
                              {needsSync && (
                                <button
                                  type="button"
                                  disabled={syncingId === node.id}
                                  onClick={() => void handleSync(node.id)}
                                  title={`Sync PM Rules v${globalContext.contextVersion} via MCP`}
                                  className="p-1 rounded-md text-[#B45309] hover:bg-[#FEF3C7] cursor-pointer"
                                >
                                  <RefreshCw
                                    className={`w-3 h-3 ${
                                      syncingId === node.id ? "animate-spin" : ""
                                    }`}
                                  />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onSelectPodForHandoff(node.id)}
                                title={`Open Context & Handoff for ${node.name}`}
                                className="p-1 rounded-md text-[#6E6E77] hover:text-[#2563EB] hover:bg-white opacity-70 group-hover:opacity-100 cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Quick Add Local Agent Button */}
      <div className="p-3 border-t border-[#E8E8EC]">
        <button
          type="button"
          onClick={onOpenMcpModal}
          className="w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#F4F4F5] hover:bg-[#EBEBEF] text-[#111114] text-[11.5px] font-medium whitespace-nowrap transition-colors cursor-pointer"
        >
          <Cpu className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
          <span>Add Agent</span>
          <code className="font-mono text-[10px] text-[#6E6E77] bg-white px-1.5 py-0.5 rounded border border-black/[0.07]">
            baton init
          </code>
        </button>
      </div>
    </aside>
  );
}
