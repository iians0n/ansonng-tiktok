"use client";

import React, { useMemo } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  type Node,
  type Edge,
} from "@xyflow/react";
import {
  AlertOctagon,
  Terminal,
  Copy,
  Check,
  Database,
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
  onSelectNode: (nodeId: string, initialTab?: "overview" | "handoff" | "snapshot") => void;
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

export function DynamicGraphView({
  globalContext,
  domainNodes,
  graphEdges,
  selectedNodeId,
  onSelectNode,
  onResetToSeeded,
}: DynamicGraphViewProps) {
  const [copiedCli, setCopiedCli] = React.useState(false);

  const syncedCount = domainNodes.filter((n) => n.status === "synced").length;
  const conflictedNodes = domainNodes.filter(
    (n) => n.status === "paused" || n.status === "conflict"
  );
  const pendingCount = domainNodes.filter(
    (n) => n.status === "pending_review"
  ).length;

  const { flowNodes, flowEdges } = useMemo(() => {
    const centerPos = { x: 0, y: 0 };
    const brainCenter = { x: 150, y: 105 };

    const positions = new Map<string, { x: number; y: number }>();
    positions.set("orchestrator-brain", brainCenter);

    const count = domainNodes.length;
    const radiusX = count <= 4 ? 410 : count <= 6 ? 450 : 510;
    const radiusY = count <= 4 ? 275 : count <= 6 ? 305 : 345;

    const nodes: Node[] = [
      {
        id: "orchestrator-brain",
        type: "orchestratorBrain",
        position: centerPos,
        draggable: true,
        data: {
          globalContext,
          totalNodes: count,
          syncedCount,
          conflictCount: conflictedNodes.length,
          pendingCount,
          selected: selectedNodeId === "orchestrator-brain",
        } satisfies OrchestratorBrainData,
      },
    ];

    domainNodes.forEach((dNode, index) => {
      // Start slightly left of top-center for balanced radial visual weight
      const angle = (index / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;
      const cx = brainCenter.x + Math.cos(angle) * radiusX;
      const cy = brainCenter.y + Math.sin(angle) * radiusY;
      // Offset by half of card dimensions (272 x 186)
      const x = Math.round(cx - 136);
      const y = Math.round(cy - 93);
      positions.set(dNode.id, { x: cx, y: cy });

      nodes.push({
        id: dNode.id,
        type: "domainService",
        position: { x, y },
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

    const edges: Edge[] = graphEdges.map((edge) => {
      const sPos = positions.get(edge.source) || brainCenter;
      const tPos = positions.get(edge.target) || brainCenter;
      const { sourceHandle, targetHandle } = pickHandles(sPos, tPos);

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        sourceHandle,
        targetHandle,
        type: "batonEdge",
        zIndex: edge.status === "conflict" ? 20 : edge.kind === "orchestrator" ? 10 : 5,
        data: {
          kind: edge.kind,
          status: edge.status,
          direction: edge.direction,
          label: edge.label,
        } satisfies BatonEdgeData,
      };
    });

    return { flowNodes: nodes, flowEdges: edges };
  }, [
    globalContext,
    domainNodes,
    graphEdges,
    selectedNodeId,
    syncedCount,
    conflictedNodes.length,
    pendingCount,
    onSelectNode,
  ]);

  const handleCopyCli = () => {
    void navigator.clipboard.writeText("npm run join -- ./path/to/your-repo");
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1800);
  };

  return (
    <div className="relative w-full h-full bg-[#010101]">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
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
            if (d.status === "paused" || d.status === "conflict") return "#FE2C55";
            if (d.status === "pending_review") return "#F59E0B";
            return "#25F4EE";
          }}
          maskColor="rgba(1, 1, 1, 0.72)"
        />
      </ReactFlow>

      {/* Active Blast-Radius Alert HUD (Slim Top-Center Banner) */}
      {conflictedNodes.length > 0 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 max-w-[82vw] rounded-xl bg-[#1a0b0e]/95 backdrop-blur-md border border-[#FE2C55]/65 px-3.5 py-2 shadow-[0_8px_28px_rgba(254,44,85,0.3)] flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-[11.5px] font-mono font-bold text-[#FE2C55] whitespace-nowrap">
            <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
            <span>
              BLAST RADIUS: {conflictedNodes.length}/{domainNodes.length} AUTO-PAUSED
            </span>
          </div>
          <span className="h-3.5 w-px bg-[#FE2C55]/35 hidden sm:inline" />
          <div className="flex flex-wrap items-center gap-1.5">
            {conflictedNodes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNode(n.id, "overview")}
                className="px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[#FE2C55]/20 hover:bg-[#FE2C55]/35 text-white border border-[#FE2C55]/50 transition-colors cursor-pointer"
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

      {/* Compact Telemetry Legend (Bottom-Center) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-4 px-3.5 py-1.5 rounded-full bg-[#121212]/90 border border-[#2F2F2F] backdrop-blur-md text-[11px] font-mono text-[#A3A3A3]">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#25F4EE]" />
          <span>Synced (Inward Intent)</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#FE2C55]" />
          <span>Blast Radius (Outward Pause)</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#F59E0B]" />
          <span>Pending Review</span>
        </span>
      </div>
    </div>
  );
}
