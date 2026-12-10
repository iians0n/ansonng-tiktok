"use client";

import React from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import type { GraphEdge } from "@/lib/types";

export interface BatonEdgeData extends Record<string, unknown> {
  kind: GraphEdge["kind"];
  status: GraphEdge["status"];
  direction: GraphEdge["direction"];
  label?: string;
  brainCenter?: { x: number; y: number };
}

export type BatonFlowEdge = Edge<BatonEdgeData, "batonEdge">;

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function BatonEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<BatonFlowEdge>) {
  const kind = data?.kind ?? "orchestrator";
  const status = data?.status ?? "active";
  const direction = data?.direction ?? "inward";
  const brainCenter = data?.brainCenter ?? { x: 152, y: 104 };

  let [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: kind === "peer_message" ? 0.36 : kind === "dependency" ? 0.32 : 0.22,
  });

  if (kind === "peer_message") {
    const distToBrain = pointToSegmentDistance(
      brainCenter.x,
      brainCenter.y,
      sourceX,
      sourceY,
      targetX,
      targetY
    );
    if (distToBrain < 185) {
      const midX = (sourceX + targetX) / 2;
      const midY = (sourceY + targetY) / 2;
      const goBelow = midY >= brainCenter.y - 20;
      const apexX = brainCenter.x;
      const apexY = goBelow ? brainCenter.y + 185 : brainCenter.y - 185;
      const ctrlX = 2 * apexX - midX;
      const ctrlY = 2 * apexY - midY;
      edgePath = `M ${sourceX} ${sourceY} Q ${ctrlX} ${ctrlY} ${targetX} ${targetY}`;
      labelX = apexX;
      labelY = apexY;
    }
  }

  const isRuleUpdate = status === "rule_update";
  const isPeerOpen = status === "peer_open";
  const isPeerAnswered = status === "peer_answered";
  const isPeer = kind === "peer_message";

  const strokeColor = isPeer
    ? isPeerOpen
      ? "#7C3AED"
      : "#10B981"
    : kind === "dependency"
      ? "#D4D4D8"
      : isRuleUpdate
        ? "#D97706"
        : "#2563EB";

  const strokeWidth = isPeer ? (isPeerOpen ? 2.4 : 2) : kind === "dependency" ? 1.4 : 1.8;

  const animClass = isPeer
    ? isPeerOpen
      ? "baton-edge-outward"
      : "baton-edge-inward"
    : kind === "dependency"
      ? ""
      : direction === "outward"
        ? "baton-edge-outward"
        : "baton-edge-inward";

  const showLabel =
    Boolean(data?.label) && (isRuleUpdate || isPeerOpen || isPeerAnswered);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        className={animClass}
        style={{
          stroke: strokeColor,
          strokeWidth,
          strokeOpacity: kind === "dependency" ? 0.7 : 0.9,
        }}
      />

      {showLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "none",
              zIndex: 40,
            }}
            className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border shadow-xs whitespace-nowrap ${
              isPeerOpen
                ? "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]"
                : isPeerAnswered
                  ? "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
                  : "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]"
            }`}
          >
            {data?.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
