export type NodeStatus = "active" | "building" | "rule_update" | "needs_input";
export type ADRStatus = "active" | "superseded";
export type ExecutionMode = "live" | "replay";
export type DataSource = "real_cli" | "mcp_live" | "seeded";

export interface GlobalConstraint {
  id: string;
  rule: string;
  severity: "hard" | "soft";
  updatedBy?: string;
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
  updatedAt?: string;
}

export interface RuledOutItem {
  id: string;
  approach: string;
  reasonRejected: string;
  author: string;
  createdAt?: string;
}

export type PeerMessageKind =
  | "question"
  | "contract_update"
  | "rule_broadcast"
  | "handoff_note";

export type PeerMessageStatus = "open" | "answered" | "broadcast";

export interface PeerMessage {
  id: string;
  fromNodeId: string;
  fromPodLabel: string;
  toNodeId: string; // specific nodeId or "all"
  toPodLabel: string;
  kind: PeerMessageKind;
  subject: string;
  body: string;
  reply?: string;
  repliedBy?: string;
  repliedAt?: string;
  status: PeerMessageStatus;
  createdAt: string;
}

export interface DomainNode {
  id: string;
  name: string;
  summary: string;
  status: NodeStatus;
  humanOwner: string;
  activeAgent: string;
  currentTask: string;
  exposedContracts: string[];
  ownedFiles: string[];
  dependencies: string[];
  adrs: ADR[];
  ruledOut: RuledOutItem[];
  latestSnapshot?: IntentSnapshot;
  dataSource: DataSource;
  ackedContextVersion: number;
  lastMcpSyncAt?: string;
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
  | "mcp_sync"
  | "agent_update"
  | "peer_question"
  | "peer_reply"
  | "rule_updated"
  | "handoff_compiled"
  | "workspace_reset"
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
  kind: "orchestrator" | "dependency" | "peer_message";
  label?: string;
  status: "active" | "rule_update" | "peer_open" | "peer_answered";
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
  messages: PeerMessage[];
  mermaidDiagram: string;
  recentEvents: ActivityEvent[];
  llmStatus: LlmStatus;
}

export interface OnboardSynthesisResult {
  name: string;
  summary: string;
  currentTask: string;
  exposedContracts: string[];
  ownedFiles: string[];
  dependencies: string[];
  inferredADRs: Omit<ADR, "id">[];
  inferredRuledOut: Omit<RuledOutItem, "id">[];
  localContextMarkdown: string;
}

export interface PresetPmRule {
  id: string;
  label: string;
  rule: string;
  severity: "hard" | "soft";
  description: string;
}
