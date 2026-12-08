export type NodeStatus = "synced" | "conflict" | "paused" | "pending_review";
export type ADRStatus = "active" | "conflicted" | "superseded";
export type ExecutionMode = "live" | "replay";
export type DataSource = "real_cli" | "seeded" | "replayed";

export interface GlobalConstraint {
  id: string;
  rule: string;
  severity: "hard" | "soft";
  createdAt: string;
}

export interface GlobalContext {
  id: string;
  projectName: string;
  globalGoal: string;
  contextVersion: number;
  constraints: GlobalConstraint[];
  updatedAt: string;
}

export interface IntentSnapshot {
  repoName: string;
  owner: string;
  branch: string;
  directoryTree: string[];
  manifests: Record<string, string>;
  docs: { filename: string; content: string }[];
  intentComments: { file: string; line: number; tag: string; text: string }[];
  recentCommits: { hash: string; message: string; date: string }[];
  capturedAt: string;
  activeAgent?: string;
}

export interface ADR {
  id: string;
  title: string;
  decision: string;
  rationale: string;
  constraints: string[];
  status: ADRStatus;
  version: number;
  conflictReason?: string;
  proposedResolution?: string;
  rejectedNote?: string;
  conflictTraceLabel?: string;
  conflictReplayed?: boolean;
  updatedAt?: string;
}

export interface RuledOutItem {
  id: string;
  approach: string;
  reasonRejected: string;
  author: string;
  createdAt?: string;
}

export interface DomainNode {
  id: string;
  name: string;
  summary: string;
  status: NodeStatus;
  humanOwner: string;
  activeAgent: string;
  ownedFiles: string[];
  dependencies: string[];
  adrs: ADR[];
  ruledOut: RuledOutItem[];
  latestSnapshot?: IntentSnapshot;
  dataSource: DataSource;
  contextVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface HandoffPackage {
  nodeId: string;
  generatedAt: string;
  contextVersion: number;
  executionMode: ExecutionMode;
  replayed: boolean;
  traceLabel?: string;
  humanBrief: {
    currentGoal: string;
    whatIsLocked: string[];
    activeBlockers: string[];
    doNotRepeat: string[];
    immediateNextStep: string;
  };
  agentPayload: {
    systemPromptMarkdown: string;
    ownedFileGlobs: string[];
    activeConstraints: string[];
    forbiddenApproaches: string[];
    nextActionTask: string;
  };
}

export type ActivityEventType =
  | "onboard"
  | "conflict_injected"
  | "agent_paused"
  | "reconciled"
  | "handoff_compiled"
  | "workspace_reset"
  | "node_approved"
  | "ruled_out_added";

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  title: string;
  detail: string;
  nodeIds: string[];
  actor: string;
  executionMode: ExecutionMode;
  replayed: boolean;
  createdAt: string;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: "orchestrator" | "dependency";
  label?: string;
  status: "synced" | "paused" | "conflict" | "pending";
  direction: "inward" | "outward" | "lateral";
}

export interface LlmStatus {
  configured: boolean;
  provider: "openai" | "gemini" | "anthropic" | null;
  model: string | null;
}

export interface WorkspaceStateResponse {
  globalContext: GlobalContext;
  nodes: DomainNode[];
  edges: GraphEdge[];
  mermaidDiagram: string;
  recentEvents: ActivityEvent[];
  llmStatus: LlmStatus;
}

export interface OnboardSynthesisResult {
  name: string;
  summary: string;
  ownedFiles: string[];
  dependencies: string[];
  inferredADRs: Omit<ADR, "id">[];
  inferredRuledOut: Omit<RuledOutItem, "id">[];
  detectedConflicts: {
    adrTitle: string;
    conflictReason: string;
    proposedResolution: string;
  }[];
  localContextMarkdown: string;
}

export interface BlastRadiusItem {
  nodeId: string;
  affectedAdrIds: string[];
  conflictReason: string;
  proposedResolution: string;
  shouldPauseAgent: boolean;
}

export interface PresetRequirementPivot {
  id: string;
  label: string;
  rule: string;
  severity: "hard" | "soft";
  description: string;
}
