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
import { LayoutGrid, Radio, RefreshCw } from "lucide-react";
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
  const brainCenter = { x: 152, y: 104 };
  const radiusX = totalCount <= 4 ? 420 : 460;
  const radiusY = totalCount <= 4 ? 275 : 305;
  const angle = (index / Math.max(totalCount, 1)) * Math.PI * 2 - Math.PI / 2;
  const cx = brainCenter.x + Math.cos(angle) * radiusX;
  const cy = brainCenter.y + Math.sin(angle) * radiusY;
  return { x: Math.round(cx - 139), y: Math.round(cy - 92) };
}

function getNodeCenter(nodeId: string, pos: { x: number; y: number }) {
  return nodeId === "orchestrator-brain"
    ? { x: pos.x + 152, y: pos.y + 104 }
    : { x: pos.x + 139, y: pos.y + 92 };
}

export function DynamicGraphView({
  globalContext,
  domainNodes,
  graphEdges,
  messages,
  selectedNodeId,
  onSelectNode,
  onSyncAllPodsViaMcp,
}: DynamicGraphViewProps) {
  const [syncingAll, setSyncingAll] = useState(false);
  const [hasCustomLayout, setHasCustomLayout] = useState(false);
  const draggedPositionsRef = useRef<Map<string, { x: number; y: number }>>(
    new Map()
  );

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
    setFlowNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]));
      return buildNodes().map((next) => {
        const existing = prevMap.get(next.id);
        return existing?.measured ? { ...next, measured: existing.measured } : next;
      });
    });
  }, [buildNodes]);

  const onNodesChange = useCallback((changes: NodeChange[]) => {
    let dragged = false;
    for (const change of changes) {
      if (change.type === "position" && change.position) {
        draggedPositionsRef.current.set(change.id, change.position);
        dragged = true;
      }
    }
    if (dragged) setHasCustomLayout(true);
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
    const fallbackCenter = { x: 152, y: 104 };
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
        zIndex: edge.status === "peer_open" ? 25 : 10,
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

  return (
    <div className="relative w-full h-full bg-[#FAFAFA]">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => onSelectNode(node.id, "handoff")}
        fitView
        fitViewOptions={{ padding: 0.32, maxZoom: 0.96 }}
        minZoom={0.35}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.2}
          color="#D4D4D8"
        />
        <Controls position="top-left" showInteractive={false} />
        <MiniMap
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(node) => {
            if (node.id === "orchestrator-brain") return "#2563EB";
            const d = (node.data as unknown as DomainServiceNodeData)?.domainNode;
            if (!d) return "#D4D4D8";
            if (d.ackedContextVersion < globalContext.contextVersion) return "#D97706";
            if (d.status === "needs_input") return "#7C3AED";
            return "#10B981";
          }}
        />
      </ReactFlow>

      {pendingRuleNodes.length > 0 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-full bg-[#FFFBEB] border border-[#F59E0B]/50 shadow-sm px-3.5 py-1.5 flex items-center gap-2.5 text-xs">
          <Radio className="w-3.5 h-3.5 text-[#D97706]" />
          <span className="font-medium text-[#92400E]">
            PM Rules v{globalContext.contextVersion} broadcast —{" "}
            {pendingRuleNodes.length}/{domainNodes.length} pods awaiting MCP sync
          </span>
          <button
            type="button"
            disabled={syncingAll}
            onClick={async () => {
              setSyncingAll(true);
              try {
                await onSyncAllPodsViaMcp();
              } finally {
                setSyncingAll(false);
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#18181B] text-white text-[11px] font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${syncingAll ? "animate-spin" : ""}`} />
            <span>Sync All via MCP</span>
          </button>
        </div>
      )}

      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-4 px-3.5 py-1.5 rounded-full bg-white/95 border border-black/[0.08] shadow-xs text-[11px] font-medium text-[#52525B]">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
          MCP Synced
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#7C3AED]" />
          Peer Agent Q&amp;A
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#D97706]" />
          PM Rule Broadcast
        </span>
        {hasCustomLayout && (
          <button
            type="button"
            onClick={handleResetLayout}
            className="inline-flex items-center gap-1 text-[#2563EB] hover:underline cursor-pointer"
          >
            <LayoutGrid className="w-3 h-3" />
            <span>Reset Layout</span>
          </button>
        )}
      </div>
    </div>
  );
}
