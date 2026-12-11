/**
 * ============================================================================
 * FILE: src/lib/mermaid.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Pure, deterministic visualization builders that project Baton's live workspace
 *   state (GlobalContext, DomainNodes, and PeerMessages) into:
 *     1. Structured `GraphEdge[]` for the interactive React Flow canvas.
 *     2. An XSS-safe `flowchart TD` Mermaid diagram string for the Mermaid tab.
 *
 * KEY EXPORTS / SECTIONS:
 *   - `escapeMermaidLabel`: Strict security/syntax sanitizer for untrusted label text.
 *   - `buildGraphEdges`: Computes Brain<->Pod sync, live peer Q&A, and contract edges.
 *   - `generateMermaidDiagram`: Emits styled Mermaid DSL with synced `linkStyle` indices.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing edge precedence, badge text, node styling, or link colors across the
 *     React Flow graph and Mermaid architecture diagram.
 *   - Hardening Mermaid label escaping when supporting new label characters.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Never relax `escapeMermaidLabel` (security boundary tested by XSS regression
 *     tests in `tests/baton.test.mjs` — `<script>`, `<img onerror="...">`, brackets,
 *     semicolons, and backticks MUST remain stripped or neutralized).
 *   - Never emit raw `node.id` directly into Mermaid node definitions without
 *     `sanitizeMermaidId` (prevents syntax collisions with Mermaid keywords like `end`).
 *   - Do not import browser-only Mermaid rendering APIs here; SVG rendering belongs
 *     in `src/components/MermaidView.tsx`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Dependencies: `src/lib/types.ts` (type-only).
 *   - Called by: `src/lib/db.ts` (`getWorkspaceState()`), whose output is rendered by
 *     `src/components/graph/DynamicGraphView.tsx` and `src/components/MermaidView.tsx`.
 * ============================================================================
 */
import type {
  DomainNode,
  GlobalContext,
  GraphEdge,
  PeerMessage,
} from "./types";

/**
 * Converts an arbitrary pod slug into a Mermaid-safe node identifier.
 * Prefixing `svc_` prevents collisions with Mermaid reserved keywords (`end`,
 * `subgraph`, `class`, `style`, etc.) and invalid leading digits or hyphens.
 */
function sanitizeMermaidId(raw: string): string {
  return "svc_" + raw.replace(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * Strictly sanitize user/CLI/MCP text before embedding inside Mermaid quoted labels.
 *
 * SECURITY BOUNDARY (XSS & Mermaid DSL injection):
 *   - Strips HTML angle brackets (`<`, `>`) so `<script>` / `<img>` payloads cannot
 *     pass into Mermaid's SVG/HTML label renderer.
 *   - Replaces quotes/backticks (`"`, `` ` ``) with `'` so attackers cannot break out
 *     of Mermaid `"..."` quoted labels or inject event-handler attributes.
 *   - Neutralizes Mermaid shape/directive metacharacters (`[`, `]`, `{`, `}`, `;`, `#`,
 *     `\`, `&`) and collapses newlines so every label renders as safe plain text.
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

/**
 * Builds the directed edge list consumed by React Flow (`DynamicGraphView.tsx`).
 *
 * Edge precedence & direction rules:
 *   1. Hub-and-spoke Orchestrator edges (`brain-<nodeId>`):
 *      - Outward amber edge (`orchestrator-brain` -> pod) when the pod lags behind
 *        `globalContext.contextVersion` or is in `"rule_update"`.
 *      - Inward active edge (pod -> `orchestrator-brain`) when synced over MCP.
 *   2. Lateral peer-message edges (`peer-<from>-to-<to>`):
 *      - Aggregated per directed pod pair (ignoring `"all"` broadcasts and stale IDs).
 *      - Highlighted as `"peer_open"` (violet) if any question is still open, else `"peer_answered"`.
 *   3. Lateral structural dependency edges (`dep-<from>-to-<to>`):
 *      - Emitted only when neither direction of that pod pair already has a live
 *        peer-message edge, avoiding overlapping duplicate lines in the graph.
 */
export function buildGraphEdges(
  globalContext: GlobalContext,
  nodes: DomainNode[],
  messages: PeerMessage[]
): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // Step 1: Brain <-> Pod MCP sync / PM Rule broadcast edges
  for (const node of nodes) {
    const needsRuleSync =
      node.status === "rule_update" ||
      node.ackedContextVersion < globalContext.contextVersion;

    edges.push({
      id: `brain-${node.id}`,
      // Flip edge direction outward when the Brain is pushing a newer PM rule version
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

  // Step 2: Group directed pod-to-pod messages so multiple Q&As between the same
  // pair collapse into one high-signal lateral edge with an open-question counter.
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

  // Step 3: Emit structural dependency edges if not already represented by a live peer message edge
  for (const node of nodes) {
    for (const depId of node.dependencies) {
      if (!nodeMap.has(depId) || depId === node.id) continue;
      const key = `${node.id}::${depId}`;
      const revKey = `${depId}::${node.id}`;
      // Skip if a peer Q&A edge already links these two pods in either direction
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

/**
 * Generates a complete, XSS-safe `flowchart TD` Mermaid diagram representing the
 * live Baton Orchestrator Brain, all connected pods, PM rule sync status, open peer
 * Q&A threads, and contract dependencies.
 *
 * Mirrors `buildGraphEdges()` semantics and tracks a 0-based `edgeIndex` counter as
 * arrows are emitted so trailing `linkStyle` rules target the exact edge indices.
 */
export function generateMermaidDiagram(
  globalContext: GlobalContext,
  nodes: DomainNode[],
  messages: PeerMessage[] = []
): string {
  // Step 1: Flowchart header and semantic CSS class definitions for light-mode clarity
  const lines: string[] = [
    "flowchart TD",
    "  %% Auto-generated live parallel multi-agent architecture from Baton Brain",
    `  classDef brain fill:#EFF6FF,stroke:#2563EB,stroke-width:2.2px,color:#111114`,
    `  classDef active fill:#FFFFFF,stroke:#10B981,stroke-width:1.8px,color:#111114`,
    `  classDef building fill:#F0FDF4,stroke:#059669,stroke-width:2.2px,color:#111114`,
    `  classDef ruleUpdate fill:#FFFBEB,stroke:#D97706,stroke-width:2.2px,color:#111114`,
    `  classDef needsInput fill:#F5F3FF,stroke:#7C3AED,stroke-width:2.2px,color:#111114`,
    "",
  ];

  // Step 2: Central hexagonal Orchestrator Brain hub node with live rule & Q&A counts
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

  // Step 3: Emit each connected pod node with sanitized labels and status-mapped class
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

  // Step 4: Emit edges in deterministic order while bucketing their 0-based indices
  // so Mermaid `linkStyle` directives color each edge category accurately.
  let edgeIndex = 0;
  const cyanEdges: number[] = [];
  const amberEdges: number[] = [];
  const purpleEdges: number[] = [];

  // 4a. Brain <-> Pod edges (bold outward amber for pending rule sync; dashed inward blue when synced)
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

  // 4b. Peer agent messages between pods (deduplicated per directed pair; latest-first from DB query)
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

  // 4c. Structural contract dependencies (left uncolored / default neutral stroke;
  // skipped if already linked by a live peer message edge in either direction)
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

  // Step 5: Emit batched `linkStyle` statements referencing exact emitted edge indices
  lines.push("");
  if (cyanEdges.length > 0) {
    lines.push(
      `  linkStyle ${cyanEdges.join(",")} stroke:#2563EB,stroke-width:1.7px`
    );
  }
  if (amberEdges.length > 0) {
    lines.push(
      `  linkStyle ${amberEdges.join(",")} stroke:#D97706,stroke-width:2.2px`
    );
  }
  if (purpleEdges.length > 0) {
    lines.push(
      `  linkStyle ${purpleEdges.join(",")} stroke:#7C3AED,stroke-width:2.4px`
    );
  }

  return lines.join("\n");
}
