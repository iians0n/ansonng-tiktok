import type { DomainNode, GlobalContext, GraphEdge } from "./types";

function sanitizeMermaidId(raw: string): string {
  return "svc_" + raw.replace(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * Strictly sanitize user/CLI text before embedding inside Mermaid quoted labels.
 * Strips HTML-active characters and Mermaid syntax delimiters so rendering under
 * `securityLevel: "strict"` and `htmlLabels: false` is immune to XSS and broken SVG XML.
 */
export function escapeMermaidLabel(raw: string): string {
  return String(raw ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/\\/g, "/")
    .replace(/&/g, "and")
    .replace(/[<>]/g, "")
    .replace(/["`]/g, "'")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/;/g, ",")
    .replace(/#/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildGraphEdges(nodes: DomainNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  for (const node of nodes) {
    const isPaused = node.status === "paused";
    const isSoftConflict = node.status === "conflict";
    const isOutward = isPaused || isSoftConflict;
    const isPending = node.status === "pending_review";

    edges.push({
      id: `brain-${node.id}`,
      source: isOutward ? "orchestrator-brain" : node.id,
      target: isOutward ? node.id : "orchestrator-brain",
      kind: "orchestrator",
      label: isPaused
        ? "BLAST RADIUS • PAUSED"
        : isSoftConflict
          ? "SOFT CONFLICT"
          : isPending
            ? "PENDING REVIEW"
            : "INTENT SYNC",
      status: isPaused
        ? "paused"
        : isSoftConflict
          ? "conflict"
          : isPending
            ? "pending"
            : "synced",
      direction: isOutward ? "outward" : "inward",
    });

    for (const depId of node.dependencies) {
      if (!nodeMap.has(depId) || depId === node.id) continue;
      const targetNode = nodeMap.get(depId)!;
      const edgePaused =
        isPaused || targetNode.status === "paused";
      const edgeConflict =
        isSoftConflict || targetNode.status === "conflict";

      edges.push({
        id: `dep-${node.id}-to-${depId}`,
        source: node.id,
        target: depId,
        kind: "dependency",
        label: "contract",
        status: edgePaused ? "paused" : edgeConflict ? "conflict" : "synced",
        direction: "lateral",
      });
    }
  }

  return edges;
}

export function generateMermaidDiagram(
  globalContext: GlobalContext,
  nodes: DomainNode[]
): string {
  const lines: string[] = [
    "flowchart TD",
    "  %% Auto-generated live architecture from Baton Orchestrator Brain",
    `  classDef brain fill:#121212,stroke:#25F4EE,stroke-width:2.5px,color:#FFFFFF`,
    `  classDef synced fill:#181818,stroke:#25F4EE,stroke-width:1.8px,color:#FFFFFF`,
    `  classDef paused fill:#2A1016,stroke:#FE2C55,stroke-width:2.5px,color:#FFFFFF`,
    `  classDef conflict fill:#261510,stroke:#F59E0B,stroke-width:2.2px,color:#FFFFFF`,
    `  classDef pending fill:#241D0D,stroke:#F59E0B,stroke-width:2px,color:#FFFFFF`,
    "",
  ];

  const hardCount = globalContext.constraints.filter(
    (c) => c.severity === "hard"
  ).length;
  const pausedCount = nodes.filter((n) => n.status === "paused").length;
  const softConflictCount = nodes.filter((n) => n.status === "conflict").length;

  const brainSummary =
    pausedCount > 0
      ? `${pausedCount} Paused${softConflictCount > 0 ? `, ${softConflictCount} Flagged` : ""}`
      : softConflictCount > 0
        ? `${softConflictCount} Advisory Flagged`
        : "0 Conflicts";

  const brainLabel = [
    `Orchestrator Brain`,
    `${escapeMermaidLabel(globalContext.projectName)} (v${globalContext.contextVersion})`,
    `${globalContext.constraints.length} Constraints (${hardCount} Hard) | ${brainSummary}`,
  ].join("\\n");

  lines.push(`  BRAIN{{"${brainLabel}"}}:::brain`);
  lines.push("");

  const nodeIdSet = new Set(nodes.map((n) => n.id));

  for (const node of nodes) {
    const mid = sanitizeMermaidId(node.id);
    const activeAdrs = node.adrs.filter((a) => a.status === "active").length;
    const conflictedAdrs = node.adrs.filter(
      (a) => a.status === "conflicted"
    ).length;

    const statusBadge =
      node.status === "paused"
        ? "PAUSED"
        : node.status === "conflict"
          ? "SOFT CONFLICT"
          : node.status === "pending_review"
            ? "PENDING REVIEW"
            : "SYNCED";

    const sourceTag =
      node.dataSource === "real_cli"
        ? "CLI"
        : node.dataSource === "replayed"
          ? "REPLAY"
          : "SEEDED";

    const nodeLabel = [
      `${escapeMermaidLabel(node.name)} (${statusBadge})`,
      `Pod: ${escapeMermaidLabel(node.humanOwner)} + ${escapeMermaidLabel(node.activeAgent)}`,
      `ADRs: ${activeAdrs} active${conflictedAdrs > 0 ? `, ${conflictedAdrs} conflicted` : ""} | Dead-ends: ${node.ruledOut.length} | ${sourceTag}`,
    ].join("\\n");

    const styleClass =
      node.status === "paused"
        ? "paused"
        : node.status === "conflict"
          ? "conflict"
          : node.status === "pending_review"
            ? "pending"
            : "synced";

    lines.push(`  ${mid}["${nodeLabel}"]:::${styleClass}`);
  }

  lines.push("");

  let edgeIndex = 0;
  const redEdgeIndices: number[] = [];
  const cyanEdgeIndices: number[] = [];
  const amberEdgeIndices: number[] = [];

  for (const node of nodes) {
    const mid = sanitizeMermaidId(node.id);
    if (node.status === "paused") {
      lines.push(`  BRAIN ==>|"BLAST RADIUS - PAUSED"| ${mid}`);
      redEdgeIndices.push(edgeIndex++);
    } else if (node.status === "conflict") {
      lines.push(`  BRAIN ==>|"SOFT CONFLICT"| ${mid}`);
      amberEdgeIndices.push(edgeIndex++);
    } else if (node.status === "pending_review") {
      lines.push(`  ${mid} -.->|"pending review"| BRAIN`);
      amberEdgeIndices.push(edgeIndex++);
    } else {
      lines.push(`  ${mid} -.->|"intent sync"| BRAIN`);
      cyanEdgeIndices.push(edgeIndex++);
    }
  }

  for (const node of nodes) {
    const fromId = sanitizeMermaidId(node.id);
    for (const depId of node.dependencies) {
      if (!nodeIdSet.has(depId) || depId === node.id) continue;
      const toId = sanitizeMermaidId(depId);
      const target = nodes.find((n) => n.id === depId);
      const isPausedImpact =
        node.status === "paused" || target?.status === "paused";
      const isSoftImpact =
        node.status === "conflict" || target?.status === "conflict";

      if (isPausedImpact) {
        lines.push(`  ${fromId} ==>|"impacted contract"| ${toId}`);
        redEdgeIndices.push(edgeIndex++);
      } else if (isSoftImpact) {
        lines.push(`  ${fromId} -.->|"flagged contract"| ${toId}`);
        amberEdgeIndices.push(edgeIndex++);
      } else {
        lines.push(`  ${fromId} -->|"contract"| ${toId}`);
        edgeIndex++;
      }
    }
  }

  lines.push("");
  if (cyanEdgeIndices.length > 0) {
    lines.push(
      `  linkStyle ${cyanEdgeIndices.join(",")} stroke:#25F4EE,stroke-width:1.6px`
    );
  }
  if (redEdgeIndices.length > 0) {
    lines.push(
      `  linkStyle ${redEdgeIndices.join(",")} stroke:#FE2C55,stroke-width:2.5px`
    );
  }
  if (amberEdgeIndices.length > 0) {
    lines.push(
      `  linkStyle ${amberEdgeIndices.join(",")} stroke:#F59E0B,stroke-width:2px`
    );
  }

  return lines.join("\n");
}
