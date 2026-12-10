"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  applyNodeChanges,
  type Node,
  type Edge,
  type NodeChange,
} from "@xyflow/react";
import {
  Check,
  Copy,
  Database,
  LayoutGrid,
  MessageSquare,
  Radio,
  RefreshCw,
  Terminal,
} from "lucide-react";
import type {
  DomainNode,
  GlobalContext,
  GraphEdge,
  PeerMessage,
} from "@/lib/types";
import {
  OrchestratorBrainNode,
  type OrchestratorBrainData,
} from "./OrchestratorBrainNode";
import {
  DomainServiceNode,
  type DomainServiceNodeData,
} from "./DomainServiceNode";
import { BatonEdge, type BatonEdgeData } from "./BatonEdge";

interface DynamicGraphViewProps {
  globalContext: GlobalContext;
  domainNodes: DomainNode[];
  graphEdges: GraphEdge[];
  messages: PeerMessage[];
  selectedNodeId: string | null;
  onSelectNode: (
    nodeId: string,
    initialTab?: "overview" | "comms" | "handoff"
  ) => void;
  onOpenRelay: () => void;
  onSyncAllPodsViaMcp: () => Promise<void>;
  onResetToSeeded: () => void;
}

const nodeTypes = {
  orchestratorBrain: OrchestratorBrainNode,
  domainService: DomainServiceNode,
};

const edgeTypes = {
  batonEdge: BatonEdge,
};

function pickHandles(
  sourcePos: { x: number; y: number },
  targetPos: { x: number; y: number }
): { sourceHandle: string; targetHandle: string } {
  const dx = targetPos.x - sourcePos.x;
  const dy = targetPos.y - sourcePos.y;
  if (Math.abs(dx) > Math.abs(dy)) {
    return dx >= 0
      ? { sourceHandle: "s-right", targetHandle: "t-left" }
      : { sourceHandle: "s-left", targetHandle: "t-right" };
  }
  return dy >= 0
    ? { sourceHandle: "s-bottom", targetHandle: "t-top" }
    : { sourceHandle: "s-top", targetHandle: "t-bottom" };
}

function getDefaultPosition(
  nodeId: string,
  index: number,
  totalCount: number
): { x: number; y: number } {
  if (nodeId === "orchestrator-brain") {
    return { x: 0, y: 0 };
  }
  const brainCenter = { x: 154, y: 108 };
  const radiusX = totalCount <= 4 ? 430 : totalCount <= 6 ? 470 : 530;
  const radiusY = totalCount <= 4 ? 285 : totalCount <= 6 ? 315 : 355;
  const angle = (index / Math.max(totalCount, 1)) * Math.PI * 2 - Math.PI / 2;
  const cx = brainCenter.x + Math.cos(angle) * radiusX;
  const cy = brainCenter.y + Math.sin(angle) * radiusY;
  return { x: Math.round(cx - 141), y: Math.round(cy - 98) };
}

function getNodeCenter(nodeId: string, pos: { x: number; y: number }) {
  return nodeId === "orchestrator-brain"
    ? { x: pos.x + 154, y: pos.y + 108 }
    : { x: pos.x + 141, y: pos.y + 98 };
}

export function DynamicGraphView({
  globalContext,
  domainNodes,
  graphEdges,
  messages,
  selectedNodeId,
  onSelectNode,
  onOpenRelay,
  onSyncAllPodsViaMcp,
  onResetToSeeded,
}: DynamicGraphViewProps) {
  const [copiedCli, setCopiedCli] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [hasCustomLayout, setHasCustomLayout] = useState(false);
  const draggedPositionsRef = useRef<Map<string, { x: number; y: number }>>(
    new Map()
  );
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const openQuestions = useMemo(
    () => messages.filter((m) => m.status === "open"),
    [messages]
  );

  const pendingRuleNodes = useMemo(
    () =>
      domainNodes.filter(
        (n) =>
          n.status === "rule_update" ||
          n.ackedContextVersion < globalContext.contextVersion
      ),
    [domainNodes, globalContext.contextVersion]
  );

  const syncedCount = domainNodes.length - pendingRuleNodes.length;

  const buildNodes = useCallback((): Node[] => {
    const count = domainNodes.length;
    const brainPos =
      draggedPositionsRef.current.get("orchestrator-brain") ||
      getDefaultPosition("orchestrator-brain", 0, count);

    const nodes: Node[] = [
      {
        id: "orchestrator-brain",
        type: "orchestratorBrain",
        position: brainPos,
        draggable: true,
        data: {
          globalContext,
          totalNodes: count,
          syncedCount,
          pendingRuleCount: pendingRuleNodes.length,
          openQuestionsCount: openQuestions.length,
          selected: selectedNodeId === "orchestrator-brain",
        } satisfies OrchestratorBrainData,
      },
    ];

    domainNodes.forEach((dNode, index) => {
      const pos =
        draggedPositionsRef.current.get(dNode.id) ||
        getDefaultPosition(dNode.id, index, count);
      const openPeerCount = openQuestions.filter(
        (m) => m.toNodeId === dNode.id || m.fromNodeId === dNode.id
      ).length;

      nodes.push({
        id: dNode.id,
        type: "domainService",
        position: pos,
        draggable: true,
        data: {
          domainNode: dNode,
          latestRuleVersion: globalContext.contextVersion,
          openPeerCount,
          selected: selectedNodeId === dNode.id,
          onQuickAction: (id, tab) => onSelectNode(id, tab),
        } satisfies DomainServiceNodeData,
      });
    });

    return nodes;
  }, [
    globalContext,
    domainNodes,
    selectedNodeId,
    syncedCount,
    pendingRuleNodes.length,
    openQuestions,
    onSelectNode,
  ]);

  const [flowNodes, setFlowNodes] = useState<Node[]>(() => buildNodes());

  useEffect(() => {
    const validIds = new Set([
      "orchestrator-brain",
      ...domainNodes.map((n) => n.id),
    ]);
    for (const key of Array.from(draggedPositionsRef.current.keys())) {
      if (!validIds.has(key)) {
        draggedPositionsRef.current.delete(key);
      }
    }
    setFlowNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]));
      return buildNodes().map((next) => {
        const existing = prevMap.get(next.id);
        return existing?.measured ? { ...next, measured: existing.measured } : next;
      });
    });
  }, [buildNodes, domainNodes]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    let dragged = false;
    for (const change of changes) {
      if (change.type === "position" && change.position) {
        draggedPositionsRef.current.set(change.id, change.position);
        dragged = true;
      }
    }
    if (dragged) {
      setHasCustomLayout(true);
    }
    setFlowNodes((currentNodes) => applyNodeChanges(changes, currentNodes));
  }, []);

  const handleResetLayout = useCallback(() => {
    draggedPositionsRef.current.clear();
    setHasCustomLayout(false);
    setFlowNodes(buildNodes());
  }, [buildNodes]);

  const flowEdges = useMemo<Edge[]>(() => {
    const centerMap = new Map<string, { x: number; y: number }>();
    for (const n of flowNodes) {
      centerMap.set(n.id, getNodeCenter(n.id, n.position));
    }
    const fallbackCenter = { x: 154, y: 108 };
    const brainCenter = centerMap.get("orchestrator-brain") || fallbackCenter;

    return graphEdges.map((edge) => {
      const sPos = centerMap.get(edge.source) || fallbackCenter;
      const tPos = centerMap.get(edge.target) || fallbackCenter;
      const { sourceHandle, targetHandle } = pickHandles(sPos, tPos);

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceHandle,
        targetHandle,
        type: "batonEdge",
        zIndex:
          edge.status === "peer_open"
            ? 25
            : edge.status === "rule_update"
              ? 20
              : edge.kind === "peer_message"
                ? 15
                : edge.kind === "orchestrator"
                  ? 10
                  : 5,
        data: {
          kind: edge.kind,
          status: edge.status,
          direction: edge.direction,
          label: edge.label,
          brainCenter,
        } satisfies BatonEdgeData,
      };
    });
  }, [flowNodes, graphEdges]);

  const handleCopyCli = () => {
    navigator.clipboard
      ?.writeText("baton init .")
      .then(() => {
        setCopiedCli(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedCli(false), 1800);
      })
      .catch(() => {
        // clipboard unavailable
      });
  };

  const handleTriggerSyncAll = async () => {
    setSyncingAll(true);
    try {
      await onSyncAllPodsViaMcp();
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <div className="relative w-full h-full bg-[#010101]">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => onSelectNode(node.id, "overview")}
        fitView
        fitViewOptions={{ padding: 0.34, maxZoom: 0.96 }}
        minZoom={0.35}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1.2}
          color="#242424"
        />
        <Controls position="top-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(node) => {
            if (node.id === "orchestrator-brain") return "#25F4EE";
            const d = (node.data as unknown as DomainServiceNodeData)?.domainNode;
            if (!d) return "#2F2F2F";
            if (
              d.status === "rule_update" ||
              d.ackedContextVersion < globalContext.contextVersion
            ) {
              return "#F59E0B";
            }
            if (d.status === "needs_input") return "#A855F7";
            return "#25F4EE";
          }}
          maskColor="rgba(1, 1, 1, 0.72)"
        />
      </ReactFlow>

      {/* Live Top-Center HUD: PM Rule Broadcast Sync OR Open Peer Q&A */}
      {pendingRuleNodes.length > 0 ? (
        <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[90vw] rounded-full backdrop-blur-md border bg-[#1f1709]/95 border-[#F59E0B]/65 shadow-[0_8px_28px_rgba(245,158,11,0.22)] px-3.5 py-1.5 flex items-center gap-2.5 whitespace-nowrap">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#F59E0B] shrink-0">
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>
              PM RULES v{globalContext.contextVersion} BROADCAST —{" "}
              {pendingRuleNodes.length}/{domainNodes.length} AWAITING MCP SYNC
            </span>
          </div>
          <span className="h-3.5 w-px bg-[#F59E0B]/35 shrink-0 hidden sm:inline" />
          <button
            type="button"
            disabled={syncingAll}
            onClick={() => void handleTriggerSyncAll()}
            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F59E0B] hover:bg-[#fbbf24] text-black text-[11px] font-mono font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${syncingAll ? "animate-spin" : ""}`} />
            <span>Simulate Autonomous MCP Sync (ACK All)</span>
          </button>
        </div>
      ) : openQuestions.length > 0 ? (
        <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[90vw] rounded-full backdrop-blur-md border bg-[#190f24]/95 border-[#A855F7]/60 shadow-[0_8px_28px_rgba(168,85,247,0.24)] px-3.5 py-1.5 flex items-center gap-2.5 whitespace-nowrap">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#D8B4FE] shrink-0">
            <MessageSquare className="w-3.5 h-3.5 shrink-0 text-[#A855F7]" />
            <span>
              {openQuestions.length} OPEN PEER Q&amp;A
            </span>
          </div>
          <span className="h-3.5 w-px bg-[#A855F7]/35 shrink-0 hidden sm:inline" />
          <span className="text-[11px] text-[#E9D5FF] truncate max-w-[260px] md:max-w-[340px]">
            {openQuestions[0].subject.replace(/`/g, "")}
          </span>
          <button
            type="button"
            onClick={onOpenRelay}
            className="shrink-0 px-2.5 py-0.5 rounded-full bg-[#A855F7]/25 hover:bg-[#A855F7]/40 border border-[#A855F7]/60 text-[11px] font-mono font-bold text-white cursor-pointer"
          >
            Open Agent Relay →
          </button>
        </div>
      ) : null}

      {/* Empty Clean-Slate Onboarding Overlay */}
      {domainNodes.length === 0 && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-20 w-[460px] max-w-[92vw] rounded-2xl bg-[#121212]/95 border border-[#2F2F2F] p-5 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2 text-sm font-semibold text-white mb-1.5">
            <Terminal className="w-4 h-4 text-[#25F4EE]" />
            <span>Clean Slate — Wire Any Repo in One Command</span>
          </div>
          <p className="text-xs text-[#A3A3A3] leading-relaxed mb-3">
            Run <code className="font-mono text-[#25F4EE]">baton init .</code>{" "}
            inside any repository to auto-wire{" "}
            <code className="font-mono">.mcp.json</code> and install the
            autonomous Baton Agent Skill. No further CLI commands needed.
          </p>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#080808] border border-[#2F2F2F] px-3 py-2 font-mono text-xs text-[#25F4EE] mb-3">
            <span className="truncate">baton init .</span>
            <button
              type="button"
              onClick={handleCopyCli}
              className="shrink-0 p-1 rounded hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
              title="Copy command"
              aria-label="Copy baton init command"
            >
              {copiedCli ? (
                <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={onResetToSeeded}
            className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#222222] hover:bg-[#2c2c2c] border border-[#2F2F2F] text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-[#25F4EE]" />
            <span>Or Load 5-Pod Parallel Baseline</span>
          </button>
        </div>
      )}

      {/* Bottom Legend */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-4 px-3.5 py-1.5 rounded-full bg-[#121212]/90 border border-[#2F2F2F] backdrop-blur-md text-[11px] font-mono text-[#A3A3A3]">
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#25F4EE]" />
          <span>MCP Synced</span>
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#A855F7]" />
          <span>Peer Agent Q&A</span>
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
          <span>PM Rule Broadcast</span>
        </span>
        {hasCustomLayout && (
          <>
            <span className="h-3 w-px bg-[#2F2F2F]" />
            <button
              type="button"
              onClick={handleResetLayout}
              className="inline-flex items-center gap-1 text-[#25F4EE] hover:underline cursor-pointer whitespace-nowrap"
            >
              <LayoutGrid className="w-3 h-3" />
              <span>Reset Layout</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
