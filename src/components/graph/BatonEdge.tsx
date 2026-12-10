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
  const brainCenter = data?.brainCenter ?? { x: 154, y: 108 };

  let [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: kind === "peer_message" ? 0.36 : kind === "dependency" ? 0.32 : 0.22,
  });

  // Route cross-pod peer_message arcs gracefully around the central Brain card so labels are never occluded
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
      // Bow cleanly into the open corridor below (or above) the Brain card
      const goBelow = midY >= brainCenter.y - 20;
      const apexX = brainCenter.x;
      const apexY = goBelow ? brainCenter.y + 185 : brainCenter.y - 185;
      // Quadratic Bezier control point so the curve passes through (apexX, apexY) at t=0.5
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
      ? "#A855F7"
      : "#25F4EE"
    : kind === "dependency"
      ? "#3B3B3B"
      : isRuleUpdate
        ? "#F59E0B"
        : "#25F4EE";

  const strokeWidth = isPeer
    ? isPeerOpen
      ? 2.8
      : 2.1
    : kind === "dependency"
      ? 1.4
      : isRuleUpdate
        ? 2.4
        : 1.8;

  const animClass = isPeer
    ? isPeerOpen
      ? "baton-edge-outward"
      : "baton-edge-inward"
    : kind === "dependency"
      ? ""
      : direction === "outward"
        ? "baton-edge-outward"
        : "baton-edge-inward";

  const showPacket = kind === "orchestrator" || isPeer;
  const showLabel =
    Boolean(data?.label) && (isRuleUpdate || isPeerOpen || isPeerAnswered);

  return (
    <>
      {(kind === "orchestrator" || isPeer) && (
        <path
          d={edgePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={isPeerOpen ? 8 : isRuleUpdate ? 6 : 5}
          strokeOpacity={isPeerOpen ? 0.2 : isRuleUpdate ? 0.14 : 0.08}
          className="pointer-events-none"
        />
      )}

      <BaseEdge
        id={id}
        path={edgePath}
        className={animClass}
        style={{
          stroke: strokeColor,
          strokeWidth,
          strokeOpacity: kind === "dependency" ? 0.6 : 0.95,
        }}
      />

      {showPacket && (
        <circle
          r={isPeerOpen ? 4 : 3}
          fill={strokeColor}
          className="pointer-events-none"
        >
          <animateMotion
            dur={isPeerOpen ? "1.3s" : isRuleUpdate ? "1.5s" : "2.4s"}
            repeatCount="indefinite"
            path={edgePath}
          />
        </circle>
      )}

      {showLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "none",
              zIndex: 40,
            }}
            className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold tracking-wide border shadow-lg whitespace-nowrap ${
              isPeerOpen
                ? "bg-[#1e0f2d] text-[#D8B4FE] border-[#A855F7]/70"
                : isPeerAnswered
                  ? "bg-[#0d1f1f] text-[#25F4EE] border-[#25F4EE]/50"
                  : "bg-[#221909] text-[#F59E0B] border-[#F59E0B]/55"
            }`}
          >
            {data?.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
