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
  AlertOctagon,
  AlertTriangle,
  Check,
  Copy,
  Database,
  LayoutGrid,
  Terminal,
} from "lucide-react";
import type { DomainNode, GlobalContext, GraphEdge } from "@/lib/types";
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
  selectedNodeId: string | null;
  onSelectNode: (
    nodeId: string,
    initialTab?: "overview" | "handoff" | "snapshot"
  ) => void;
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
  const brainCenter = { x: 150, y: 105 };
  const radiusX = totalCount <= 4 ? 410 : totalCount <= 6 ? 450 : 510;
  const radiusY = totalCount <= 4 ? 275 : totalCount <= 6 ? 305 : 345;
  const angle = (index / Math.max(totalCount, 1)) * Math.PI * 2 - Math.PI / 2;
  const cx = brainCenter.x + Math.cos(angle) * radiusX;
  const cy = brainCenter.y + Math.sin(angle) * radiusY;
  return { x: Math.round(cx - 136), y: Math.round(cy - 93) };
}

function getNodeCenter(nodeId: string, pos: { x: number; y: number }) {
  return nodeId === "orchestrator-brain"
    ? { x: pos.x + 150, y: pos.y + 105 }
    : { x: pos.x + 136, y: pos.y + 93 };
}

export function DynamicGraphView({
  globalContext,
  domainNodes,
  graphEdges,
  selectedNodeId,
  onSelectNode,
  onResetToSeeded,
}: DynamicGraphViewProps) {
  const [copiedCli, setCopiedCli] = useState(false);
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

  const syncedCount = domainNodes.filter((n) => n.status === "synced").length;
  const pausedNodes = domainNodes.filter((n) => n.status === "paused");
  const softConflictNodes = domainNodes.filter((n) => n.status === "conflict");
  const impactedNodes = [...pausedNodes, ...softConflictNodes];
  const pendingCount = domainNodes.filter(
    (n) => n.status === "pending_review"
  ).length;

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
          pausedCount: pausedNodes.length,
          softConflictCount: softConflictNodes.length,
          pendingCount,
          selected: selectedNodeId === "orchestrator-brain",
        } satisfies OrchestratorBrainData,
      },
    ];

    domainNodes.forEach((dNode, index) => {
      const pos =
        draggedPositionsRef.current.get(dNode.id) ||
        getDefaultPosition(dNode.id, index, count);

      nodes.push({
        id: dNode.id,
        type: "domainService",
        position: pos,
        draggable: true,
        data: {
          domainNode: dNode,
          selected: selectedNodeId === dNode.id,
          onQuickHandoff: (id: string) =>
            onSelectNode(
              id,
              dNode.status === "paused" || dNode.status === "conflict"
                ? "overview"
                : "handoff"
            ),
        } satisfies DomainServiceNodeData,
      });
    });

    return nodes;
  }, [
    globalContext,
    domainNodes,
    selectedNodeId,
    syncedCount,
    pausedNodes.length,
    softConflictNodes.length,
    pendingCount,
    onSelectNode,
  ]);

  const [flowNodes, setFlowNodes] = useState<Node[]>(() => buildNodes());

  // Sync server data & selection into React Flow nodes while preserving dragged positions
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
    const fallbackCenter = { x: 150, y: 105 };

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
          edge.status === "paused"
            ? 25
            : edge.status === "conflict"
              ? 20
              : edge.kind === "orchestrator"
                ? 10
                : 5,
        data: {
          kind: edge.kind,
          status: edge.status,
          direction: edge.direction,
          label: edge.label,
        } satisfies BatonEdgeData,
      };
    });
  }, [flowNodes, graphEdges]);

  const handleCopyCli = () => {
    navigator.clipboard
      ?.writeText("npm run join -- ./path/to/your-repo")
      .then(() => {
        setCopiedCli(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedCli(false), 1800);
      })
      .catch(() => {
        // clipboard unavailable
      });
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
        fitViewOptions={{ padding: 0.28, maxZoom: 1.0 }}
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
            if (d.status === "paused") return "#FE2C55";
            if (d.status === "conflict" || d.status === "pending_review")
              return "#F59E0B";
            return "#25F4EE";
          }}
          maskColor="rgba(1, 1, 1, 0.72)"
        />
      </ReactFlow>

      {/* Active Blast-Radius / Advisory Conflict HUD (Slim Top-Center Banner) */}
      {impactedNodes.length > 0 && (
        <div
          className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[82vw] rounded-xl backdrop-blur-md border px-3.5 py-2 flex flex-wrap items-center gap-2.5 ${
            pausedNodes.length > 0
              ? "bg-[#1a0b0e]/95 border-[#FE2C55]/65 shadow-[0_8px_28px_rgba(254,44,85,0.3)]"
              : "bg-[#1f1709]/95 border-[#F59E0B]/65 shadow-[0_8px_28px_rgba(245,158,11,0.22)]"
          }`}
        >
          <div
            className={`flex items-center gap-1.5 text-[11.5px] font-mono font-bold whitespace-nowrap ${
              pausedNodes.length > 0 ? "text-[#FE2C55]" : "text-[#F59E0B]"
            }`}
          >
            {pausedNodes.length > 0 ? (
              <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {pausedNodes.length > 0
                ? `BLAST RADIUS: ${pausedNodes.length}/${domainNodes.length} AUTO-PAUSED`
                : `SOFT CONFLICTS: ${softConflictNodes.length}/${domainNodes.length} FLAGGED`}
            </span>
          </div>
          <span
            className={`h-3.5 w-px hidden sm:inline ${
              pausedNodes.length > 0 ? "bg-[#FE2C55]/35" : "bg-[#F59E0B]/35"
            }`}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {impactedNodes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNode(n.id, "overview")}
                className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold text-white border transition-colors cursor-pointer ${
                  n.status === "paused"
                    ? "bg-[#FE2C55]/20 hover:bg-[#FE2C55]/35 border-[#FE2C55]/50"
                    : "bg-[#F59E0B]/20 hover:bg-[#F59E0B]/35 border-[#F59E0B]/50"
                }`}
              >
                Reconcile {n.name} →
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Empty Clean-Slate Onboarding Overlay */}
      {domainNodes.length === 0 && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-20 w-[460px] max-w-[92vw] rounded-2xl bg-[#121212]/95 border border-[#2F2F2F] p-5 shadow-2xl backdrop-blur-md">
          <div className="flex items-center gap-2 text-sm font-semibold text-white mb-1.5">
            <Terminal className="w-4 h-4 text-[#25F4EE]" />
            <span>Clean Slate — Ready for Real CLI Onboarding</span>
          </div>
          <p className="text-xs text-[#A3A3A3] leading-relaxed mb-3">
            Run this command from the Baton directory pointing at any local
            repository. A live node will materialize around the Brain within 2
            seconds.
          </p>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-[#080808] border border-[#2F2F2F] px-3 py-2 font-mono text-xs text-[#25F4EE] mb-3">
            <span className="truncate">npm run join -- ./path/to/your-repo</span>
            <button
              type="button"
              onClick={handleCopyCli}
              className="shrink-0 p-1 rounded hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
              title="Copy command"
              aria-label="Copy CLI join command"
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
            <span>Or Load 5-Service Seeded Baseline</span>
          </button>
        </div>
      )}

      {/* Compact Telemetry Legend + Optional Reset Layout Button (Bottom-Center) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-4 px-3.5 py-1.5 rounded-full bg-[#121212]/90 border border-[#2F2F2F] backdrop-blur-md text-[11px] font-mono text-[#A3A3A3]">
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#25F4EE]" />
          <span>Synced (Inward)</span>
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#FE2C55]" />
          <span>Paused (Hard Blast)</span>
        </span>
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
          <span>Review / Soft Conflict</span>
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
