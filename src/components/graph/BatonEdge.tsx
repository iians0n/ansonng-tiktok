"use client";

import React from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";

export interface BatonEdgeData extends Record<string, unknown> {
  kind: "orchestrator" | "dependency";
  status: "synced" | "conflict" | "pending";
  direction: "inward" | "outward" | "lateral";
  label?: string;
}

export type BatonFlowEdge = Edge<BatonEdgeData, "batonEdge">;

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
  const status = data?.status ?? "synced";
  const direction = data?.direction ?? "inward";

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: kind === "dependency" ? 0.35 : 0.22,
  });

  const isConflict = status === "conflict";
  const isPending = status === "pending";

  const strokeColor =
    kind === "dependency"
      ? isConflict
        ? "#FE2C55"
        : "#3B3B3B"
      : isConflict
        ? "#FE2C55"
        : isPending
          ? "#F59E0B"
          : "#25F4EE";

  const strokeWidth =
    kind === "dependency"
      ? isConflict
        ? 2
        : 1.4
      : isConflict
        ? 2.8
        : 1.8;

  const animClass =
    kind === "dependency"
      ? isConflict
        ? "baton-edge-outward"
        : ""
      : direction === "outward"
        ? "baton-edge-outward"
        : isPending
          ? "baton-edge-pending"
          : "baton-edge-inward";

  return (
    <>
      {/* Ambient glow underlay for conflict or active sync edges */}
      {kind === "orchestrator" && (
        <path
          d={edgePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={isConflict ? 8 : 5}
          strokeOpacity={isConflict ? 0.18 : 0.08}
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
          strokeOpacity: kind === "dependency" && !isConflict ? 0.65 : 0.95,
        }}
      />

      {/* Animated telemetry particle along orchestrator edges */}
      {kind === "orchestrator" && (
        <circle
          r={isConflict ? 4 : 3}
          fill={strokeColor}
          className="pointer-events-none"
        >
          <animateMotion
            dur={isConflict ? "1.1s" : "2.4s"}
            repeatCount="indefinite"
            path={edgePath}
          />
        </circle>
      )}

      {/* Prominent pill badge on blast-radius or pending edges */}
      {kind === "orchestrator" && (isConflict || isPending) && data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "none",
            }}
            className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold tracking-wide border shadow-lg ${
              isConflict
                ? "bg-[#240a10] text-[#FE2C55] border-[#FE2C55]/60"
                : "bg-[#221909] text-[#F59E0B] border-[#F59E0B]/55"
            }`}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
