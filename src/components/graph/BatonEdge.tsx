"use client";

/**
 * ============================================================================
 * FILE: src/components/graph/BatonEdge.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Custom `@xyflow/react` edge component (`type: "batonEdge"`) rendering all
 *   connections in the Parallel Pods Graph: orchestrator-to-pod MCP links,
 *   static service dependency lines, and cross-pod peer Q&A message arcs.
 *   Includes geometric Brain-avoidance routing so peer-to-peer arcs curve
 *   cleanly around the central `OrchestratorBrainNode` card rather than cutting
 *   across its text.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - BatonEdgeData / BatonFlowEdge: Typed React Flow edge payload carrying
 *     `kind`, `status`, `direction`, optional `label`, and live `brainCenter`.
 *   - pointToSegmentDistance: Measures shortest distance from `brainCenter` to
 *     the straight chord between source and target handles.
 *   - Brain-avoidance detour: For `peer_message` edges passing within `185px`
 *     of `brainCenter`, replaces the default Bezier with a quadratic `Q` path
 *     whose midpoint apex clears the Brain card by `185px` above or below.
 *   - Stroke / animation mapping: Assigns color, width, and CSS dash animation
 *     classes (`.baton-edge-outward`, `.baton-edge-inward` in `globals.css`).
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adjusting edge colors, stroke widths, curve clearance radius (`185px`),
 *     animation direction rules, or floating edge badge styles.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing which edges exist in the workspace (computed server-side in
 *     `GET /api/state` and transformed in `DynamicGraphView.tsx`).
 *   - Modifying the dash keyframes themselves (defined in `src/app/globals.css`).
 *   - Keep fallback `brainCenter` (`{ x: 152, y: 104 }`) aligned with
 *     `OrchestratorBrainNode`'s dimensions (`304px` wide) in `DynamicGraphView`.
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/graph/DynamicGraphView.tsx` (registered in
 *     `edgeTypes.batonEdge`).
 *   - Calls: `@xyflow/react` (`BaseEdge`, `EdgeLabelRenderer`, `getBezierPath`);
 *     pure presentational component with no API calls.
 * ============================================================================
 */

import React from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import type { GraphEdge } from "@/lib/types";

/** Custom `data` payload attached to every `batonEdge` in `DynamicGraphView`. */
export interface BatonEdgeData extends Record<string, unknown> {
  /** Edge category: Brain hub link, service dependency, or cross-pod peer Q&A. */
  kind: GraphEdge["kind"];
  /** Live semantic state driving stroke color, pill badge, and animation speed. */
  status: GraphEdge["status"];
  /** Flow direction (`inward` toward Brain vs. `outward` broadcast/question). */
  direction: GraphEdge["direction"];
  /** Optional short badge label rendered at the curve midpoint for active events. */
  label?: string;
  /** Current center coordinate of `orchestrator-brain` for peer-arc obstacle avoidance. */
  brainCenter?: { x: number; y: number };
}

/** React Flow typed edge alias for `BatonEdge`. */
export type BatonFlowEdge = Edge<BatonEdgeData, "batonEdge">;

/**
 * Computes the shortest Euclidean distance from point `(px, py)` to the finite
 * line segment `(x1, y1) -> (x2, y2)` by clamping the scalar projection `t` to `[0, 1]`.
 */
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

/**
 * Custom animated React Flow edge with obstacle-avoiding peer arcs and
 * semantic pill labels for PM Rule broadcasts and Peer Q&A exchanges.
 */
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

  // Start with React Flow's standard cubic Bezier path and label midpoint.
  let [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: kind === "peer_message" ? 0.36 : kind === "dependency" ? 0.32 : 0.22,
  });

  // Obstacle avoidance: reroute cross-pod peer arcs around the central Brain card
  // whenever the direct chord would pass within 185px of `brainCenter`.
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
      // Bend below or above the Brain depending on which side the chord midpoint already favors.
      const goBelow = midY >= brainCenter.y - 20;
      const apexX = brainCenter.x;
      const apexY = goBelow ? brainCenter.y + 185 : brainCenter.y - 185;
      // Solve quadratic Bezier control point so curve midpoint B(0.5) passes exactly through (apexX, apexY).
      const ctrlX = 2 * apexX - midX;
      const ctrlY = 2 * apexY - midY;
      edgePath = `M ${sourceX} ${sourceY} Q ${ctrlX} ${ctrlY} ${targetX} ${targetY}`;
      labelX = apexX;
      labelY = apexY;
    }
  }

  // Derive semantic flags controlling stroke color, width, dash animation, and label visibility.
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

  // CSS dash-offset animations defined in `src/app/globals.css` (static dependencies stay solid).
  const animClass = isPeer
    ? isPeerOpen
      ? "baton-edge-outward"
      : "baton-edge-inward"
    : kind === "dependency"
      ? ""
      : direction === "outward"
        ? "baton-edge-outward"
        : "baton-edge-inward";

  // Keep canvas uncluttered: only render floating pill labels for active rule broadcasts or peer Q&As.
  const showLabel =
    Boolean(data?.label) && (isRuleUpdate || isPeerOpen || isPeerAnswered);

  return (
    <>
      {/* Animated SVG Edge Path */}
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

      {/* Optional Midpoint Status Pill Badge */}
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
