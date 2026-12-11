/**
 * ============================================================================
 * FILE: src/lib/types.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Defines the shared TypeScript domain model for the entire Baton application —
 *   covering PM Global Rules, Human+Agent Domain Pods, Living ADRs, Ruled-Out Dead
 *   Ends, Peer Agent Q&A messages, Collaborative Spaces chat threads, Dual-Mode
 *   Handoffs, Graph edges, and API response contracts.
 *
 * KEY EXPORTS / SECTIONS:
 *   - Core Status / Mode Enums: `NodeStatus`, `ADRStatus`, `ExecutionMode`, `DataSource`
 *   - Global Governance: `GlobalConstraint`, `GlobalContext`, `PresetPmRule`
 *   - Pod & Repo Snapshots: `IntentSnapshot`, `ADR`, `RuledOutItem`, `DomainNode`, `OnboardSynthesisResult`
 *   - Peer Relay & Events: `PeerMessageKind`, `PeerMessageStatus`, `PeerMessage`, `ActivityEventType`, `ActivityEvent`
 *   - Collaborative Spaces: `SpaceKind`, `Space`, `ChatAuthorType`, `ChatReply`, `ChatMessage`
 *   - Handoff & Visualization: `HandoffPackage`, `GraphEdge`, `LlmStatus`, `LocalRuntimeStatus`, `WorkspaceStateResponse`
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding or evolving fields persisted in SQLite (`src/lib/db.ts`) or returned
 *     by API routes (`src/app/api/**`) and consumed by UI components (`src/components/**`).
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Keep this file 100% type-only (no runtime functions, constants, or Node/browser
 *     imports) so it can be imported safely by both Server Components/API routes and
 *     Client Components (`"use client"`).
 *   - Do not rename existing JSON fields without updating SQLite hydration in
 *     `src/lib/db.ts`, CLI/MCP payloads in `cli/baton*.mjs`, and `tests/baton.test.mjs`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Dependencies: None (zero imports; leaf type module).
 *   - Imported by: `src/lib/db.ts`, `src/lib/llm.ts`, `src/lib/mermaid.ts`,
 *     `src/lib/repo-reader.ts`, `src/lib/seed.ts`, nearly all `src/app/api/**`
 *     routes, and `src/components/**`.
 * ============================================================================
 */

/**
 * Operational lifecycle status of a DomainNode (Human + Coding Agent pod):
 * - `"active"`: Synced with latest PM Global Rules and idle/healthy.
 * - `"building"`: Actively implementing a task via MCP or local IDE.
 * - `"rule_update"`: Behind the latest `GlobalContext.contextVersion`; awaits MCP sync ACK.
 * - `"needs_input"`: Waiting on an open peer Q&A or human clarification.
 */
export type NodeStatus = "active" | "building" | "rule_update" | "needs_input";

/** Lifecycle state of a Living Architecture Decision Record (ADR). */
export type ADRStatus = "active" | "superseded";

/**
 * Dual-mode AI execution toggle surfaced in the dashboard and API routes:
 * - `"live"`: Invokes a real configured LLM provider (OpenAI / Gemini / Anthropic).
 * - `"replay"`: Uses deterministic local synthesis or `data/recorded-run.json` traces.
 */
export type ExecutionMode = "live" | "replay";

/**
 * Provenance of a pod record in SQLite:
 * - `"seeded"`: Baseline demo pod from `src/lib/seed.ts` (never mutated by disk scans).
 * - `"real_cli"`: Onboarded from a real local repository via `baton init` or `/api/repos/connect`.
 * - `"mcp_live"`: Seeded or connected pod that has received live MCP sync/publish updates.
 */
export type DataSource = "real_cli" | "mcp_live" | "seeded";

/**
 * Single workspace-wide engineering constraint managed by PMs / Admins and
 * broadcast to every parallel agent pod on their next `baton_sync_context` call.
 */
export interface GlobalConstraint {
  /** Unique rule identifier (e.g. `"c-idempotency"`, `"rule-..."`). */
  id: string;
  /** Human- and agent-readable rule statement enforced across pods. */
  rule: string;
  /** `"hard"` = mandatory compliance requirement; `"soft"` = advisory target/SLO. */
  severity: "hard" | "soft";
  /** Display name of the PM/Admin who created or edited this constraint. */
  updatedBy?: string;
  /** ISO-8601 timestamp when the constraint was created or updated. */
  createdAt: string;
}

/**
 * Singleton top-level workspace state stored in `global_context`.
 * Every rule mutation increments `contextVersion`, causing pods whose
 * `ackedContextVersion < contextVersion` to enter `"rule_update"` until they sync.
 */
export interface GlobalContext {
  /** Singleton primary key (typically `"global-default"`). */
  id: string;
  /** Workspace/product display name shown in the dashboard and Mermaid header. */
  projectName: string;
  /** North-star engineering objective injected into every pod's context and handoff. */
  globalGoal: string;
  /** Monotonically increasing version counter bumped on every PM rule add/edit/delete. */
  contextVersion: number;
  /** Active ordered list of workspace-wide PM/Admin constraints. */
  constraints: GlobalConstraint[];
  /** ISO-8601 timestamp of the latest global context modification. */
  updatedAt: string;
}

/**
 * Lightweight, bounded repository harvest produced by `cli/baton.mjs init` or
 * `scanLocalRepository()` in `src/lib/repo-reader.ts` and posted to `POST /api/onboard`.
 */
export interface IntentSnapshot {
  /** Basename of the onboarded repository directory (used to derive pod slug/title). */
  repoName: string;
  /** Optional absolute local filesystem path enabling live disk reads & code search. */
  repoPath?: string;
  /** Human engineer paired with the repo (from `--owner`, `git config user.name`, or OS user). */
  owner: string;
  /** Current Git branch name captured at harvest time (defaults to `"main"`). */
  branch: string;
  /** Bounded list of relative file/directory paths up to tree depth 3. */
  directoryTree: string[];
  /** Map of detected manifest filenames (e.g. `package.json`, `go.mod`) to truncated UTF-8 text. */
  manifests: Record<string, string>;
  /** Harvested Markdown documentation files with Baton auto-managed blocks stripped. */
  docs: { filename: string; content: string }[];
  /** Extracted inline/line architectural comment annotations (intent/contract/constraint/ruled-out tags). */
  intentComments: { file: string; line: number; tag: string; text: string }[];
  /** Up to 8 recent Git commits (`%h`, `%s`, `%ai`) used to infer active task context. */
  recentCommits: { hash: string; message: string; date: string }[];
  /** ISO-8601 timestamp when the snapshot was captured. */
  capturedAt: string;
  /** Coding agent label paired with this repository (e.g. `"Claude Code (MCP)"`). */
  activeAgent?: string;
}

/**
 * Living Architecture Decision Record owned by a specific DomainNode.
 * Surfaced in `CURRENT_CONTEXT.md`, Dual-Mode Handoffs, and grounded agent replies.
 */
export interface ADR {
  /** Unique ADR identifier within the pod. */
  id: string;
  /** Concise title summarizing the locked architectural decision. */
  title: string;
  /** Concrete decision statement detailing what was chosen. */
  decision: string;
  /** Engineering rationale explaining why this decision was made. */
  rationale: string;
  /** Guardrails or interface invariants derived from this ADR. */
  constraints: string[];
  /** Whether the ADR is currently active or superseded by a newer revision. */
  status: ADRStatus;
  /** Revision number (starts at 1 and increments on updates). */
  version: number;
  /** ISO-8601 timestamp of the latest revision. */
  updatedAt?: string;
}

/**
 * Persisted "DO NOT REPEAT" dead-end memory item preventing future humans or
 * coding agents from retrying approaches already proven unworkable.
 */
export interface RuledOutItem {
  /** Unique dead-end record identifier. */
  id: string;
  /** Short description of the rejected design, library, or implementation attempt. */
  approach: string;
  /** Concrete failure mode, benchmark, or policy constraint explaining rejection. */
  reasonRejected: string;
  /** Human engineer or coding agent who recorded the dead end. */
  author: string;
  /** ISO-8601 timestamp when the dead end was logged. */
  createdAt?: string;
}

/**
 * Semantic category for cross-pod messages in the Agent Relay (`peer_messages` table):
 * - `"question"`: Direct contract/schema inquiry from one pod to another.
 * - `"contract_update"`: Broadcast or targeted notice of a new/changed API or event contract.
 * - `"rule_broadcast"`: System broadcast triggered whenever a PM/Admin updates Global Rules.
 * - `"handoff_note"`: Transition notice posted during pod handoff.
 */
export type PeerMessageKind =
  | "question"
  | "contract_update"
  | "rule_broadcast"
  | "handoff_note";

/** Resolution state of a `PeerMessage` (`"open"` awaits `baton_reply_peer`, `"broadcast"` needs no reply). */
export type PeerMessageStatus = "open" | "answered" | "broadcast";

/**
 * Asynchronous cross-pod message stored in `peer_messages` and delivered to target
 * pods via `baton_sync_context` (or displayed in the dashboard Agent Relay & graph edges).
 */
export interface PeerMessage {
  /** Unique message identifier (passed to `baton_reply_peer` to resolve open questions). */
  id: string;
  /** Sender pod ID (or `"orchestrator-brain"` for system/PM broadcasts). */
  fromNodeId: string;
  /** Human-readable sender label (e.g. `"Priya Nair + Cursor Composer (MCP)"`). */
  fromPodLabel: string;
  /** Target pod ID, or `"all"` for workspace-wide broadcasts. */
  toNodeId: string; // specific nodeId or "all"
  /** Human-readable recipient label (e.g. `"All Connected Pods"` or target pod pair). */
  toPodLabel: string;
  /** Category determining UI badge styling and inbox filtering. */
  kind: PeerMessageKind;
  /** Short headline summarizing the question or broadcast. */
  subject: string;
  /** Full technical question or broadcast payload. */
  body: string;
  /** Grounded answer text once a peer pod resolves the question via `baton_reply_peer`. */
  reply?: string;
  /** Label of the agent or engineer who supplied `reply`. */
  repliedBy?: string;
  /** ISO-8601 timestamp when `reply` was recorded. */
  repliedAt?: string;
  /** Current resolution state (`"open"`, `"answered"`, or `"broadcast"`). */
  status: PeerMessageStatus;
  /** ISO-8601 timestamp when the message was created. */
  createdAt: string;
}

/* =========================================================================
   OpenMeld-Modeled Collaborative Spaces & Threaded Human-Agent Chat
   ========================================================================= */

/**
 * Functional role of a collaborative Space channel in the left rail:
 * - `"channel"`: Standard multi-human + multi-agent engineering channel.
 * - `"brain"`: Direct channel to `@Baton Brain` for rules, pod status, and coordination.
 * - `"handoff"`: Dedicated stream for compiled release/takeover handoffs.
 */
export type SpaceKind = "channel" | "brain" | "handoff";

/**
 * Collaborative workspace channel persisted in the `spaces` SQLite table.
 */
export interface Space {
  /** Unique Space identifier (e.g. `"space-core"`, `"space-brain"`). */
  id: string;
  /** Channel display name shown in the sidebar and header. */
  name: string;
  /** One-line topic/purpose description shown in the Space header. */
  description: string;
  /** Channel classification controlling icon and special routing behavior. */
  kind: SpaceKind;
  /** Pinned spaces sort to the top of `listSpaces()` in `src/lib/db.ts`. */
  pinned: boolean;
  /** Access/display badge shown in the Space header. */
  visibility: "Team" | "Invite only" | "MCP Hub" | "Workspace";
  /** ISO-8601 creation timestamp. */
  createdAt: string;
}

/** Distinguishes who authored a Space chat message or thread reply for avatar/badge styling. */
export type ChatAuthorType = "human" | "agent" | "brain" | "system";

/**
 * Trace record of a single MCP tool invoked by an agent during reasoning & collaboration.
 */
export interface ToolTraceEntry {
  /** MCP tool name invoked (e.g. `"baton_delegate_task"`, `"baton_sync_context"`). */
  tool: string;
  /** Short 1-line human-readable summary of what the tool call did. */
  summary: string;
  /** Whether the tool execution succeeded. */
  ok: boolean;
}

/** Lifecycle state for an agent-to-agent or human-to-agent delegated task. */
export type AgentTaskStatus = "pending" | "in_progress" | "completed" | "blocked";

/**
 * Concrete work item delegated between humans and coding agents across pods
 * (`agent_tasks` SQLite table; managed via `baton_delegate_task` & `baton_complete_task`).
 */
export interface AgentTask {
  id: string;
  /** Requester pod ID or `"human"` when delegated directly by a person. */
  fromNodeId: string;
  /** Human-readable requester label (e.g. `"Claude Code • Session Vault"` or `"Anson Ng"`). */
  fromLabel: string;
  /** Target pod ID assigned to execute the work. */
  toNodeId: string;
  /** Human-readable assignee label (e.g. `"Codex • Realtime Notifier"`). */
  toLabel: string;
  /** Short imperative task title. */
  title: string;
  /** Detailed instructions, constraints, or schema requirements for the receiving agent. */
  instructions: string;
  /** Optional API/event contract expected upon completion. */
  expectedContract?: string;
  /** Task priority (`"normal"` | `"high"`). */
  priority: "normal" | "high";
  /** Current lifecycle status (`pending` -> `in_progress` -> `completed` | `blocked`). */
  status: AgentTaskStatus;
  /** Summary of completed work or blocker explanation supplied by the assignee agent. */
  resultSummary?: string;
  /** Optional list of files/contracts touched when completing the task. */
  artifacts?: string[];
  /** Space channel ID where task updates are posted (default `"space-core"`). */
  spaceId?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Single threaded reply attached to a parent `ChatMessage` (persisted in `chat_replies`).
 */
export interface ChatReply {
  /** Unique reply identifier. */
  id: string;
  /** Foreign-key reference to the parent `ChatMessage.id`. */
  parentMessageId: string;
  /** Author category (`human`, `agent`, `brain`, or `system`). */
  authorType: ChatAuthorType;
  /** Display name of the human or coding agent (e.g. `"Claude Code"`, `"Anson Ng"`). */
  authorName: string;
  /** For agents: paired human owner's name; for humans: team role (e.g. `"PM / Admin"`). */
  authorRole?: string;
  /** Visual icon/theme hint for coding agent or brain avatars. */
  agentKind?: "claude" | "cursor" | "codex" | "antigravity" | "brain";
  /** Associated `DomainNode.id` if this reply was posted on behalf of a pod. */
  nodeId?: string;
  /** Markdown message text rendered inside the thread pane. */
  body: string;
  /** Optional MCP tool pill shown on agent messages (e.g. `"baton_reply_peer"`). */
  mcpTool?: string;
  /** Ordered trace of MCP tools invoked while generating this reply. */
  toolCalls?: ToolTraceEntry[];
  /** ISO-8601 timestamp when the reply was posted. */
  createdAt: string;
}

/**
 * Top-level message posted inside a Space (`chat_messages` table), hydrated with
 * its ordered `replies` array from `chat_replies`.
 */
export interface ChatMessage {
  /** Unique message identifier. */
  id: string;
  /** Foreign-key reference to the containing `Space.id`. */
  spaceId: string;
  /** Author category (`human`, `agent`, `brain`, or `system`). */
  authorType: ChatAuthorType;
  /** Display name of the message author. */
  authorName: string;
  /** For agents: paired human's name (e.g. `"Anson Ng"`); for humans: role title. */
  authorRole?: string;
  /** Visual icon/theme hint for coding agent or brain avatars. */
  agentKind?: "claude" | "cursor" | "codex" | "antigravity" | "brain";
  /** Optional pod ID linked to this message (used for click-to-inspect and mention routing). */
  nodeId?: string;
  /** Markdown message body; may contain `@mentions` parsed by the Spaces API routes. */
  body: string;
  /** Parsed list of mentioned agent/brain/human names (e.g. `["Baton Brain", "Claude Code"]`). */
  mentions: string[];
  /** Optional MCP/system action badge displayed beside the message header. */
  mcpTool?: string;
  /** Ordered trace of MCP tools invoked while reasoning/producing this message. */
  toolCalls?: ToolTraceEntry[];
  /** Optional visual callout treatment (`"self"`, `"rule"`, `"handoff"`, or `"task"`). */
  highlight?: "self" | "rule" | "handoff" | "task";
  /** Chronologically ordered thread replies joined in `listChatMessages()`. */
  replies: ChatReply[];
  /** ISO-8601 creation timestamp. */
  createdAt: string;
}

/**
 * Represents one parallel Human + Coding Agent pod (typically 1 service or repository)
 * registered in the Baton Orchestrator Brain (`domain_nodes` table).
 */
export interface DomainNode {
  /** URL-safe unique pod slug (e.g. `"auth-service"`, `"session-vault"`). */
  id: string;
  /** Human-friendly service/pod display name. */
  name: string;
  /** Concise 1-sentence description of the service boundary and responsibilities. */
  summary: string;
  /** Live pod health/sync status used by graph nodes, badges, and Mermaid classes. */
  status: NodeStatus;
  /** Human engineer paired with the coding agent on this pod. */
  humanOwner: string;
  /** Active coding agent label (e.g. `"Claude Code (MCP)"`, `"Cursor Composer (MCP)"`). */
  activeAgent: string;
  /** Absolute local repo path on disk when connected locally (enables live file browsing & code scan). */
  repoPath?: string;
  /** 1-line description of the subtask the pod is actively implementing. */
  currentTask: string;
  /** Published API endpoints, JWT claims, headers, or event schemas exposed to peer pods. */
  exposedContracts: string[];
  /** Key file paths/globs owned by this pod (used for scoping handoffs and file boundaries). */
  ownedFiles: string[];
  /** Peer `DomainNode.id`s this pod depends on (rendered as lateral contract edges). */
  dependencies: string[];
  /** Living Architecture Decision Records scoped to this pod. */
  adrs: ADR[];
  /** "DO NOT REPEAT" dead ends recorded for this pod. */
  ruledOut: RuledOutItem[];
  /** Most recent harvested repository `IntentSnapshot`, if onboarded from a real repo. */
  latestSnapshot?: IntentSnapshot;
  /** Origin of this pod (`"seeded"`, `"real_cli"`, or `"mcp_live"`). */
  dataSource: DataSource;
  /** Highest `GlobalContext.contextVersion` acknowledged by this pod via MCP sync. */
  ackedContextVersion: number;
  /** ISO-8601 timestamp of the pod's last `baton_sync_context` or `baton_publish_update` call. */
  lastMcpSyncAt?: string;
  /** ISO-8601 creation timestamp (used for stable ordering so graph nodes never teleport). */
  createdAt: string;
  /** ISO-8601 timestamp of the latest pod mutation. */
  updatedAt: string;
}

/**
 * Dual-Mode Handoff package compiled by `compileHandoffPackage()` in `src/lib/llm.ts`
 * and cached per pod in `handoff_cache`. Pairs a <30-second Human Takeover Brief with
 * a copy-pasteable strict Agent Context Payload.
 */
export interface HandoffPackage {
  /** Pod ID this handoff was compiled for. */
  nodeId: string;
  /** ISO-8601 compilation timestamp. */
  generatedAt: string;
  /** `GlobalContext.contextVersion` active when this package was compiled. */
  contextVersion: number;
  /** Whether compiled via live LLM API or deterministic/recorded replay mode. */
  executionMode: ExecutionMode;
  /** True when produced offline/replayed rather than from a live model call. */
  replayed: boolean;
  /** Human-readable provenance badge (e.g. `"LIVE API • openai/gpt-4o-mini"` or replay trace ID). */
  traceLabel?: string;
  /** Scannable structured brief optimized for a human engineer taking over in <30s. */
  humanBrief: {
    currentGoal: string;
    whatIsLocked: string[];
    activeBlockers: string[];
    doNotRepeat: string[];
    immediateNextStep: string;
  };
  /** Structured + Markdown system-prompt payload ready to feed to a fresh coding agent. */
  agentPayload: {
    /** Full Markdown prompt assembled by `formatAgentSystemPromptMarkdown()`. */
    systemPromptMarkdown: string;
    /** File paths/globs the incoming agent is permitted to edit. */
    ownedFileGlobs: string[];
    /** Deduplicated PM Global Rules + local ADR constraints. */
    activeConstraints: string[];
    /** Formatted list of ruled-out dead ends the incoming agent must avoid. */
    forbiddenApproaches: string[];
    /** Concrete first instruction (starts with calling `baton_sync_context`). */
    nextActionTask: string;
  };
}

/** Event taxonomy recorded in the `activity_events` audit/timeline log. */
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

/**
 * Immutable timeline record persisted in `activity_events` to show live orchestration
 * activity in the dashboard feed and audit trail.
 */
export interface ActivityEvent {
  /** Unique activity event identifier. */
  id: string;
  /** Event category driving UI icon and color accents. */
  type: ActivityEventType;
  /** Concise headline shown in the timeline. */
  title: string;
  /** Supporting details (contracts changed, rules bumped, etc.). */
  detail: string;
  /** Affected `DomainNode.id`s (empty array for workspace-wide resets). */
  nodeIds: string[];
  /** Human, coding agent, or system component that triggered the event. */
  actor: string;
  /** Execution mode active when the event occurred. */
  executionMode: ExecutionMode;
  /** True if generated via offline replay/deterministic mode. */
  replayed: boolean;
  /** ISO-8601 timestamp when the event occurred. */
  createdAt: string;
}

/**
 * Directed edge in the interactive React Flow architecture graph, built deterministically
 * by `buildGraphEdges()` in `src/lib/mermaid.ts`.
 */
export interface GraphEdge {
  /** Stable edge ID (`brain-<id>`, `peer-<from>-to-<to>`, or `dep-<from>-to-<to>`). */
  id: string;
  /** Source React Flow node ID (`"orchestrator-brain"` or a `DomainNode.id`). */
  source: string;
  /** Target React Flow node ID (`"orchestrator-brain"` or a `DomainNode.id`). */
  target: string;
  /** Edge category controlling stroke style and priority. */
  kind: "orchestrator" | "dependency" | "peer_message";
  /** Optional pill label rendered along the edge path. */
  label?: string;
  /** Semantic edge color state (blue/green active, amber rule sync, violet open Q&A, cyan answered). */
  status: "active" | "rule_update" | "peer_open" | "peer_answered";
  /** Flow direction relative to the central hub (`inward`, `outward`, or `lateral` pod-to-pod). */
  direction: "inward" | "outward" | "lateral";
}

/**
 * Server-side LLM provider configuration summary returned by `detectLlmStatus()`
 * (never exposes raw API keys to the client).
 */
export interface LlmStatus {
  /** True if a supported provider API key is configured in server environment variables. */
  configured: boolean;
  /** Active LLM provider selected via `BATON_LLM_PROVIDER` or env-var priority order. */
  provider: "openai" | "gemini" | "anthropic" | null;
  /** Resolved model identifier (from env override or provider default). */
  model: string | null;
}

/**
 * Cached availability of real local coding-agent CLIs discovered via `which`
 * in `detectLocalRuntimeStatus()` (`src/lib/repo-reader.ts`).
 */
export interface LocalRuntimeStatus {
  /** True if `claude` CLI binary was found on `PATH`. */
  claudeCli: boolean;
  /** True if `codex` CLI binary was found on `PATH`. */
  codexCli: boolean;
  /** True if `gemini` CLI binary was found on `PATH`. */
  geminiCli: boolean;
  /** Resolved absolute path to `claude` binary, when installed. */
  claudePath?: string;
  /** Resolved absolute path to `codex` binary, when installed. */
  codexPath?: string;
  /** Resolved absolute path to `gemini` binary, when installed. */
  geminiPath?: string;
}

/**
 * Full hydrated workspace snapshot returned by `GET /api/state` and assembled by
 * `getWorkspaceState()` in `src/lib/db.ts`. Drives the entire Baton web dashboard.
 */
export interface WorkspaceStateResponse {
  globalContext: GlobalContext;
  nodes: DomainNode[];
  edges: GraphEdge[];
  messages: PeerMessage[];
  tasks: AgentTask[];
  spaces: Space[];
  chatMessages: ChatMessage[];
  mermaidDiagram: string;
  recentEvents: ActivityEvent[];
  llmStatus: LlmStatus;
  runtimeStatus: LocalRuntimeStatus;
}

/**
 * Intermediate synthesis output returned by `synthesizeOnboardSnapshot()` in `src/lib/llm.ts`
 * before `/api/onboard` or `/api/repos/connect` assigns IDs and persists the `DomainNode`.
 */
export interface OnboardSynthesisResult {
  name: string;
  summary: string;
  currentTask: string;
  exposedContracts: string[];
  ownedFiles: string[];
  dependencies: string[];
  /** Newly inferred ADRs without IDs (assigned at persistence time). */
  inferredADRs: Omit<ADR, "id">[];
  /** Newly inferred dead ends without IDs (assigned at persistence time). */
  inferredRuledOut: Omit<RuledOutItem, "id">[];
  /** Placeholder populated by route handlers via `buildLocalContextMarkdown()`. */
  localContextMarkdown: string;
}

/**
 * One-click PM/Admin rule preset rendered in `PmAdminRulesModal.tsx` and defined
 * in `PRESET_PM_RULES` (`src/lib/seed.ts`).
 */
export interface PresetPmRule {
  id: string;
  label: string;
  rule: string;
  severity: "hard" | "soft";
  description: string;
}
