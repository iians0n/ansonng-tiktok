import type {
  DomainNode,
  GlobalContext,
  GraphEdge,
  PeerMessage,
} from "./types";

function sanitizeMermaidId(raw: string): string {
  return "svc_" + raw.replace(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * Strictly sanitize user/CLI/MCP text before embedding inside Mermaid quoted labels.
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

export function buildGraphEdges(
  globalContext: GlobalContext,
  nodes: DomainNode[],
  messages: PeerMessage[]
): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Brain <-> Pod MCP sync / PM Rule broadcast edges
  for (const node of nodes) {
    const needsRuleSync =
      node.status === "rule_update" ||
      node.ackedContextVersion < globalContext.contextVersion;

    edges.push({
      id: `brain-${node.id}`,
      source: needsRuleSync ? "orchestrator-brain" : node.id,
      target: needsRuleSync ? node.id : "orchestrator-brain",
      kind: "orchestrator",
      label: needsRuleSync
        ? `PM RULE v${globalContext.contextVersion} SYNC`
        : node.status === "building"
          ? "MCP LIVE BUILD"
          : "MCP SYNCED",
      status: needsRuleSync ? "rule_update" : "active",
      direction: needsRuleSync ? "outward" : "inward",
    });
  }

  // Track active peer-to-peer messages per pair so lateral edges highlight live agent comms
  const pairMessages = new Map<string, PeerMessage[]>();
  for (const msg of messages) {
    if (msg.toNodeId === "all") continue;
    if (!nodeMap.has(msg.fromNodeId) || !nodeMap.has(msg.toNodeId)) continue;
    const key = `${msg.fromNodeId}::${msg.toNodeId}`;
    const list = pairMessages.get(key) || [];
    list.push(msg);
    pairMessages.set(key, list);
  }

  const emittedPairs = new Set<string>();

  // Emit live agent-to-agent communication edges first (violet when open, cyan when answered)
  for (const [key, list] of pairMessages.entries()) {
    const [fromId, toId] = key.split("::");
    const openCount = list.filter((m) => m.status === "open").length;
    emittedPairs.add(key);
    edges.push({
      id: `peer-${fromId}-to-${toId}`,
      source: fromId,
      target: toId,
      kind: "peer_message",
      label:
        openCount > 0
          ? `AGENT Q&A • ${openCount} OPEN`
          : `PEER SYNCED (${list.length})`,
      status: openCount > 0 ? "peer_open" : "peer_answered",
      direction: "lateral",
    });
  }

  // Emit structural dependency edges if not already represented by a live peer message edge
  for (const node of nodes) {
    for (const depId of node.dependencies) {
      if (!nodeMap.has(depId) || depId === node.id) continue;
      const key = `${node.id}::${depId}`;
      const revKey = `${depId}::${node.id}`;
      if (emittedPairs.has(key) || emittedPairs.has(revKey)) continue;

      edges.push({
        id: `dep-${node.id}-to-${depId}`,
        source: node.id,
        target: depId,
        kind: "dependency",
        label: "contract",
        status: "active",
        direction: "lateral",
      });
    }
  }

  return edges;
}

export function generateMermaidDiagram(
  globalContext: GlobalContext,
  nodes: DomainNode[],
  messages: PeerMessage[] = []
): string {
  const lines: string[] = [
    "flowchart TD",
    "  %% Auto-generated live parallel multi-agent architecture from Baton Brain",
    `  classDef brain fill:#121212,stroke:#25F4EE,stroke-width:2.5px,color:#FFFFFF`,
    `  classDef active fill:#181818,stroke:#25F4EE,stroke-width:1.8px,color:#FFFFFF`,
    `  classDef building fill:#0E1F1F,stroke:#25F4EE,stroke-width:2.4px,color:#FFFFFF`,
    `  classDef ruleUpdate fill:#241D0D,stroke:#F59E0B,stroke-width:2.2px,color:#FFFFFF`,
    `  classDef needsInput fill:#1D1229,stroke:#A855F7,stroke-width:2.2px,color:#FFFFFF`,
    "",
  ];

  const syncedCount = nodes.filter(
    (n) => n.ackedContextVersion >= globalContext.contextVersion
  ).length;
  const openQuestions = messages.filter((m) => m.status === "open").length;

  const brainLabel = [
    `Orchestrator Brain (MCP Hub)`,
    `${escapeMermaidLabel(globalContext.projectName)} (Rules v${globalContext.contextVersion})`,
    `${globalContext.constraints.length} PM Rules | ${syncedCount}/${nodes.length} Pods ACKed | ${openQuestions} Open Q&A`,
  ].join("\\n");

  lines.push(`  BRAIN{{"${brainLabel}"}}:::brain`);
  lines.push("");

  const nodeIdSet = new Set(nodes.map((n) => n.id));

  for (const node of nodes) {
    const mid = sanitizeMermaidId(node.id);
    const needsSync =
      node.status === "rule_update" ||
      node.ackedContextVersion < globalContext.contextVersion;

    const statusBadge = needsSync
      ? `SYNCING v${globalContext.contextVersion}`
      : node.status === "needs_input"
        ? "PEER Q&A"
        : node.status === "building"
          ? "BUILDING"
          : `MCP v${node.ackedContextVersion}`;

    const nodeLabel = [
      `${escapeMermaidLabel(node.name)} (${statusBadge})`,
      `Pod: ${escapeMermaidLabel(node.humanOwner)} + ${escapeMermaidLabel(node.activeAgent)}`,
      `Contracts: ${node.exposedContracts.length} | ADRs: ${node.adrs.filter((a) => a.status === "active").length} | Dead-ends: ${node.ruledOut.length}`,
    ].join("\\n");

    const styleClass = needsSync
      ? "ruleUpdate"
      : node.status === "needs_input"
        ? "needsInput"
        : node.status === "building"
          ? "building"
          : "active";

    lines.push(`  ${mid}["${nodeLabel}"]:::${styleClass}`);
  }

  lines.push("");

  let edgeIndex = 0;
  const cyanEdges: number[] = [];
  const amberEdges: number[] = [];
  const purpleEdges: number[] = [];

  for (const node of nodes) {
    const mid = sanitizeMermaidId(node.id);
    const needsSync =
      node.status === "rule_update" ||
      node.ackedContextVersion < globalContext.contextVersion;
    if (needsSync) {
      lines.push(`  BRAIN ==>|"PM RULE v${globalContext.contextVersion}"| ${mid}`);
      amberEdges.push(edgeIndex++);
    } else {
      lines.push(`  ${mid} -.->|"MCP live sync"| BRAIN`);
      cyanEdges.push(edgeIndex++);
    }
  }

  // Peer agent messages between pods
  const emittedPairs = new Set<string>();
  for (const msg of messages) {
    if (msg.toNodeId === "all") continue;
    if (!nodeIdSet.has(msg.fromNodeId) || !nodeIdSet.has(msg.toNodeId)) continue;
    const key = `${msg.fromNodeId}::${msg.toNodeId}`;
    if (emittedPairs.has(key)) continue;
    emittedPairs.add(key);

    const fromId = sanitizeMermaidId(msg.fromNodeId);
    const toId = sanitizeMermaidId(msg.toNodeId);
    if (msg.status === "open") {
      lines.push(`  ${fromId} ==>|"agent Q&A (open)"| ${toId}`);
      purpleEdges.push(edgeIndex++);
    } else {
      lines.push(`  ${fromId} -->|"peer synced"| ${toId}`);
      cyanEdges.push(edgeIndex++);
    }
  }

  for (const node of nodes) {
    const fromId = sanitizeMermaidId(node.id);
    for (const depId of node.dependencies) {
      if (!nodeIdSet.has(depId) || depId === node.id) continue;
      if (
        emittedPairs.has(`${node.id}::${depId}`) ||
        emittedPairs.has(`${depId}::${node.id}`)
      ) {
        continue;
      }
      const toId = sanitizeMermaidId(depId);
      lines.push(`  ${fromId} -->|"contract"| ${toId}`);
      edgeIndex++;
    }
  }

  lines.push("");
  if (cyanEdges.length > 0) {
    lines.push(
      `  linkStyle ${cyanEdges.join(",")} stroke:#25F4EE,stroke-width:1.7px`
    );
  }
  if (amberEdges.length > 0) {
    lines.push(
      `  linkStyle ${amberEdges.join(",")} stroke:#F59E0B,stroke-width:2.2px`
    );
  }
  if (purpleEdges.length > 0) {
    lines.push(
      `  linkStyle ${purpleEdges.join(",")} stroke:#A855F7,stroke-width:2.4px`
    );
  }

  return lines.join("\n");
}
