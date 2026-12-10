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
  repoPath?: string;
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

/* =========================================================================
   OpenMeld-Modeled Collaborative Spaces & Threaded Human-Agent Chat
   ========================================================================= */

export type SpaceKind = "channel" | "brain" | "handoff";

export interface Space {
  id: string;
  name: string;
  description: string;
  kind: SpaceKind;
  pinned: boolean;
  visibility: "Team" | "Invite only" | "MCP Hub";
  createdAt: string;
}

export type ChatAuthorType = "human" | "agent" | "brain" | "system";

export interface ChatReply {
  id: string;
  parentMessageId: string;
  authorType: ChatAuthorType;
  authorName: string;
  authorRole?: string; // e.g. "Maya Lin" (owner of agent) or "PM / Admin"
  agentKind?: "claude" | "cursor" | "codex" | "antigravity" | "brain";
  nodeId?: string;
  body: string;
  mcpTool?: string; // e.g. "baton_reply_peer"
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  spaceId: string;
  authorType: ChatAuthorType;
  authorName: string;
  authorRole?: string; // For agents: paired human's name (e.g. "Maya Lin")
  agentKind?: "claude" | "cursor" | "codex" | "antigravity" | "brain";
  nodeId?: string;
  body: string;
  mentions: string[]; // e.g. ["Baton Brain", "Claude Code", "Cursor"]
  mcpTool?: string; // e.g. "baton_ask_peer", "baton_publish_update", "pm_rule_broadcast"
  highlight?: "self" | "rule" | "handoff";
  replies: ChatReply[];
  createdAt: string;
}

export interface DomainNode {
  id: string;
  name: string;
  summary: string;
  status: NodeStatus;
  humanOwner: string;
  activeAgent: string;
  repoPath?: string;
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

export interface LocalRuntimeStatus {
  claudeCli: boolean;
  codexCli: boolean;
  geminiCli: boolean;
  claudePath?: string;
  codexPath?: string;
  geminiPath?: string;
}

export interface WorkspaceStateResponse {
  globalContext: GlobalContext;
  nodes: DomainNode[];
  edges: GraphEdge[];
  messages: PeerMessage[];
  spaces: Space[];
  chatMessages: ChatMessage[];
  mermaidDiagram: string;
  recentEvents: ActivityEvent[];
  llmStatus: LlmStatus;
  runtimeStatus: LocalRuntimeStatus;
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
