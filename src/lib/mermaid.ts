import type { DomainNode, GlobalContext, GraphEdge } from "./types";

function sanitizeMermaidId(raw: string): string {
  return "svc_" + raw.replace(/[^a-zA-Z0-9_]/g, "_");
}

function escapeMermaidLabel(raw: string): string {
  return raw
    .replace(/"/g, "'")
    .replace(/\[/g, "(")
    .replace(/\]/g, ")")
    .replace(/\n/g, " ")
    .trim();
}

export function buildGraphEdges(nodes: DomainNode[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  for (const node of nodes) {
    const isConflicted = node.status === "conflict" || node.status === "paused";
    const isPending = node.status === "pending_review";

    edges.push({
      id: `brain-${node.id}`,
      source: isConflicted ? "orchestrator-brain" : node.id,
      target: isConflicted ? node.id : "orchestrator-brain",
      kind: "orchestrator",
      label: isConflicted
        ? "BLAST RADIUS • PAUSED"
        : isPending
          ? "PENDING REVIEW"
          : "INTENT SYNC",
      status: isConflicted ? "conflict" : isPending ? "pending" : "synced",
      direction: isConflicted ? "outward" : "inward",
    });

    for (const depId of node.dependencies) {
      if (!nodeMap.has(depId) || depId === node.id) continue;
      const targetNode = nodeMap.get(depId)!;
      const edgeConflicted =
        isConflicted ||
        targetNode.status === "conflict" ||
        targetNode.status === "paused";

      edges.push({
        id: `dep-${node.id}-to-${depId}`,
        source: node.id,
        target: depId,
        kind: "dependency",
        label: "contract",
        status: edgeConflicted ? "conflict" : "synced",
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
    `  classDef pending fill:#241D0D,stroke:#F59E0B,stroke-width:2px,color:#FFFFFF`,
    "",
  ];

  const hardCount = globalContext.constraints.filter(
    (c) => c.severity === "hard"
  ).length;
  const conflictCount = nodes.filter(
    (n) => n.status === "conflict" || n.status === "paused"
  ).length;

  const brainLabel = [
    `Orchestrator Brain`,
    `${escapeMermaidLabel(globalContext.projectName)} (v${globalContext.contextVersion})`,
    `${globalContext.constraints.length} Constraints (${hardCount} Hard) • ${conflictCount} Conflicts`,
  ].join("<br/>");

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
          ? "CONFLICT"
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
      `${escapeMermaidLabel(node.name)} [${statusBadge}]`,
      `Pod: ${escapeMermaidLabel(node.humanOwner)} + ${escapeMermaidLabel(node.activeAgent)}`,
      `ADRs: ${activeAdrs} active${conflictedAdrs > 0 ? `, ${conflictedAdrs} conflicted` : ""} • Dead-ends: ${node.ruledOut.length} • ${sourceTag}`,
    ].join("<br/>");

    const styleClass =
      node.status === "paused" || node.status === "conflict"
        ? "paused"
        : node.status === "pending_review"
          ? "pending"
          : "synced";

    lines.push(`  ${mid}["${nodeLabel}"]:::${styleClass}`);
  }

  lines.push("");

  // Brain <-> Domain edges
  let edgeIndex = 0;
  const redEdgeIndices: number[] = [];
  const cyanEdgeIndices: number[] = [];
  const amberEdgeIndices: number[] = [];

  for (const node of nodes) {
    const mid = sanitizeMermaidId(node.id);
    if (node.status === "paused" || node.status === "conflict") {
      lines.push(`  BRAIN ==>|"BLAST RADIUS • PAUSED"| ${mid}`);
      redEdgeIndices.push(edgeIndex++);
    } else if (node.status === "pending_review") {
      lines.push(`  ${mid} -.->|"pending review"| BRAIN`);
      amberEdgeIndices.push(edgeIndex++);
    } else {
      lines.push(`  ${mid} -.->|"intent sync"| BRAIN`);
      cyanEdgeIndices.push(edgeIndex++);
    }
  }

  // Service-to-service dependency edges
  for (const node of nodes) {
    const fromId = sanitizeMermaidId(node.id);
    for (const depId of node.dependencies) {
      if (!nodeIdSet.has(depId) || depId === node.id) continue;
      const toId = sanitizeMermaidId(depId);
      const target = nodes.find((n) => n.id === depId);
      const isAffected =
        node.status === "paused" ||
        node.status === "conflict" ||
        target?.status === "paused" ||
        target?.status === "conflict";

      if (isAffected) {
        lines.push(`  ${fromId} ==>|"impacted contract"| ${toId}`);
        redEdgeIndices.push(edgeIndex++);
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
      `  linkStyle ${amberEdgeIndices.join(",")} stroke:#F59E0B,stroke-width:1.8px`
    );
  }

  return lines.join("\n");
}
