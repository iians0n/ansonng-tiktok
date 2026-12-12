# Baton architecture

[System overview](../README.md#architecture) · [Handoff cache](#3-one-snapshot-two-kinds-of-handoff) · [Tool catalog](#which-tools-run-where) · [File index](CODEBASE_GUIDE.md)

The [sample](SETUP.md#a-run-the-offline-reviewer-demo) starts with a question. Telemetry needs to confirm a field type before consuming Sync's event. The system has to preserve the request, the team responsible and the next action without confusing a plausible answer with tested code.

## What Baton owns

A **pod** is a developer, an agent and a code boundary. The dashboard, CLI and MCP bridge work against one workspace. Baton owns coordination records, not Git repositories, model accounts or independent verification of a patch.

| A teammate needs to… | Baton records or returns | Evidence and limit |
| --- | --- | --- |
| Ask who owns an interface | Pod identity, exposed contracts and a peer question | [Peer messages](../src/app/api/messages/route.ts) carry their own status. A field list need not specify its type. |
| Delegate a check | Task ID, recipient, status, result and thread replies | [Two-pod assertions](../tests/agent-collaboration.test.mjs) check persisted results, not a source change. |
| Know who received new rules | Global rule version and each pod's acknowledged version | [Sync](../src/app/api/mcp/sync/route.ts) records receipt, not compliance. |
| Take over without repeating a failure | Human brief, scoped Markdown and rejected approaches | [Handoff](../src/app/api/handoff/route.ts) compiles stored context. A changed dependency can require a forced refresh. |

These are behaviors of the current implementation, not claims about user interviews or production scale.

## Reading the data model

The names below are [TypeScript interfaces](../src/lib/types.ts), not database tables. A channel thread, a peer question and a delegated task are distinct records. They need not all exist for one interaction.

```mermaid
classDiagram
  class DomainNode {
    id
    humanOwner
    activeAgent
    ownedFiles
    ackedContextVersion
  }
  class AgentTask {
    fromNodeId
    toNodeId
    status
    resultSummary
  }
  class PeerMessage {
    fromNodeId
    toNodeId
    kind
    status
  }
  class HandoffPackage {
    nodeId
    contextVersion
    humanBrief
    agentPayload
  }
  DomainNode "1" --> "0..*" AgentTask : receives
  DomainNode --> PeerMessage : sends or receives
  DomainNode "1" --> "0..1" HandoffPackage : cached copy
  Space "1" --> "0..*" ChatMessage : contains
  ChatMessage "1" --> "0..*" ChatReply : replies
  ChatReply --> "0..*" ToolTraceEntry : reports
```

A task uses `fromNodeId` and `toNodeId` to identify its two sides. A peer message can also target everyone. A thread reply points back to a post via `parentMessageId`. [SQLite](../src/lib/db.ts) holds at most one cached handoff per pod, so switching the compilation mode can replace that entry.

## 1. A message becomes a peer handoff

In [the walkthrough](REVIEWER_WALKTHROUGH.md#start-with-the-offline-path), Auth delegates a token check to Sync. Posting the message and running the first turn are separate HTTP requests. A saved message can therefore exist without a reply.

```mermaid
sequenceDiagram
  actor Human
  participant UI as BatonApp
  participant Chat as Spaces messages route
  participant Run as Agent respond route
  participant Logic as Agent runtime
  participant DB as SQLite

  Human->>UI: Post a message mentioning a pod
  UI->>Chat: POST /api/spaces/messages
  Chat->>DB: Persist post and route mentions
  Chat-->>UI: Message ID and mentioned pod IDs
  opt Auto-reply enabled, or human runs agent
    UI->>Run: POST /api/spaces/agent-respond
    Run->>Logic: Run first pod with prompt and thread history
    Logic->>DB: Sync context and apply recorded tool actions
    Logic-->>Run: Reply, trace and optional peer work
    Run->>DB: Save first reply or post
    opt A peer is queued and relay is enabled
      Run->>Logic: Run peer, passing task ID when present
      Logic->>DB: Update task or peer question
      Run->>DB: Save peer reply with tool trace
    end
    Run-->>UI: Reply, provenance and peer results
  end
```

1. [`spaces/messages/route.ts`](../src/app/api/spaces/messages/route.ts) creates the channel post and resolves mentions. [`BatonApp.tsx`](../src/components/BatonApp.tsx) decides whether to call the agent response route or leave work in an MCP inbox.
2. [`spaces/agent-respond/route.ts`](../src/app/api/spaces/agent-respond/route.ts) chooses the target and mode, sends the prompt and thread history to [`runAutonomousAgentTurn`](../src/lib/agent-runtime.ts), then persists the resulting message/reply and tool trace.
3. The runtime can ask a peer a question or delegate a task. A question lives in the peer relay; a task has its own status and result. When a tool queues a peer follow-up, the response route can run **one additional hop**, with a maximum of two peers in that hop. The route does not recursively run follow-ups from the peers. [Task collection](../src/app/api/tasks/route.ts) and [task update](../src/app/api/tasks/%5Bid%5D/update/route.ts) also support an external MCP client.
4. The browser fetches the resulting thread and pod state. While the page is visible it also polls every two seconds, skips overlapping polls and compares the raw response with the previous snapshot before updating. The [two-hop regression test](../tests/agent-collaboration.test.mjs) checks what is actually persisted; the offline planner is not proof of a live model or a newly written code change.

**When an answer matters:** the [response handler](../src/app/api/spaces/agent-respond/route.ts) can attach the primary pod's reply to its latest open inbox question. Check the actual question and answer before treating an “answered” flag as confirmation of a contract.

## 2. A rule goes from the dashboard into a repo

```mermaid
sequenceDiagram
  actor Human
  participant API as Baton API
  participant DB as SQLite
  participant Client as Daemon, hook or MCP client
  participant Repo as Local repo

  Human->>API: Add, edit or retire a PM rule
  API->>DB: Increment rules version and record broadcast
  Client->>API: POST /api/mcp/sync for a pod
  API->>DB: Read current rules and record the pod's ACK
  API-->>Client: Version, inbox and context Markdown
  opt Daemon or native hook
    Client->>Repo: Refresh local Baton context
  end
  opt External agent publishes an update
    Client->>API: POST /api/mcp/publish
    API->>DB: Save update and eligible chat or relay records
  end
```

- [`admin/rules/route.ts`](../src/app/api/admin/rules/route.ts) changes the shared rules version and marks pods for update. [`mcp/sync/route.ts`](../src/app/api/mcp/sync/route.ts) returns rules, assigned work and relevant inbox context while recording an acknowledgement.
- [`baton.mjs`](../cli/baton.mjs) registers a repo via [`onboard/route.ts`](../src/app/api/onboard/route.ts). Its daemon polls, and its optional native hooks pull fresh context at supported client lifecycle events. The hook can return context to the agent and refresh local files; the [stdio bridge](../cli/baton-mcp.mjs) lets a client call tools directly.
- Acknowledgement means a client fetched the current version. It does **not** establish that the agent followed the rule, modified code, or passed a test. Inspect the change and its verification separately.

## 3. One snapshot, two kinds of handoff

In the sample, the Sync brief asks the human to answer Telemetry. The Markdown gives the agent the same question plus `services/sync/src/events/doc-publisher.ts`, a rule against direct cross-service database reads and the rejected merge strategy. This diagram follows the HTTP handoff route.

```mermaid
flowchart TD
  Request["UI / CLI / MCP requests a handoff"] --> Handoff["Handoff route"]
  Handoff --> Cache{"Cached package still valid?"}
  Cache -->|"Yes"| Render["Return saved package"]
  Cache -->|"No, or forced"| Read["Read pod, rules, neighbors and relevant peer messages"]
  Read --> Mode{"Compile mode"}
  Mode -->|"Local Synthesis"| Offline["Synthesize from current state with optional fixture context"]
  Mode -->|"Live"| Live["Call configured provider"]
  Offline --> Package["Return Human Brief and Agent Context Payload"]
  Live --> Package
  Package --> Persist[("Cache package and record activity")]
  Persist --> Render
```

- [`handoff/route.ts`](../src/app/api/handoff/route.ts) accepts a pod and mode. It compares the cached mode, rule version, and timestamp against current pod state, unless a fresh compile was requested. On a miss, it selects dependencies in either direction and filters the latest 80 peer messages to those involving the pod or broadcast to all. It does not summarize the entire chat history.
- [`compileHandoffPackage`](../src/lib/llm.ts) uses pod ownership, exposed interfaces, active decisions, rejected approaches and unresolved questions. The **Human Brief** explains what is fixed, what is blocked and what to do next. The **Agent Context Payload** supplies file boundaries, active constraints, what not to repeat and a copyable next-action prompt.
- [`ContextHandoffTab.tsx`](../src/components/chat/ContextHandoffTab.tsx) displays the two outputs; the CLI can print, copy or write the payload. It is a context package, not a permission grant or a code patch. [`replay-fallback.test.mjs`](../tests/replay-fallback.test.mjs) verifies that a missing fixture still produces a handoff and that the saved package survives a restart.

### When to recompile

[The database helpers](../src/lib/db.ts) clear all handoff entries for a global context or task write, both participants' entries for a peer message, and the changed pod's own entry for a pod update. A **neighbor-only** update can leave a consumer's cache intact. For example, after Auth publishes a contract, Sync's next cached handoff can still show Auth's previous contract.

- In the dashboard, use **Recompile** before passing on a handoff after a dependency changes.
- The CLI's `handoff` command sends `force: true`. The external `baton_get_handoff` tool calls the same HTTP route **without** forcing a refresh.
- The server's [in-process tool](../src/lib/agent-runtime.ts) is a separate path. It calls the compiler directly in replay mode with the other pods and relevant messages from the latest 40, then returns the brief. It does not use the HTTP handoff cache.

## 4. How the diagrams are built

```mermaid
flowchart LR
  DB[("Pods, rule version and peer messages")] --> Snapshot["getWorkspaceState"]
  Snapshot --> Convert["mermaid.ts derives edges and Mermaid text"]
  Convert --> API["GET /api/state"]
  API --> UI["BatonApp"]
  UI --> Flow["DynamicGraphView: clickable React Flow nodes"]
  UI --> Diagram["MermaidView: strict-mode SVG rendering"]
```

On the far-left rail, **Parallel Pods Graph** uses structured node and edge data to inspect pods. **Mermaid Architecture** renders generated diagram text and offers copy/export. Both come from [`db.ts`](../src/lib/db.ts) and [`mermaid.ts`](../src/lib/mermaid.ts) via the [state route](../src/app/api/state/route.ts); the client renderers are [`DynamicGraphView.tsx`](../src/components/graph/DynamicGraphView.tsx) and [`MermaidView.tsx`](../src/components/MermaidView.tsx). The Mermaid blocks in these docs are static explanations; the in-app diagram is rebuilt from workspace state.

## Which tools run where

[The external bridge](../cli/baton-mcp.mjs) advertises **ten** tools via `tools/list`. [The server runtime](../src/lib/agent-runtime.ts) declares **eight** tool specifications. A tool name in the dashboard's thread is not evidence that an external process launched.

| Purpose | Shared names |
| --- | --- |
| Find pods and sync rules | `baton_list_pods`, `baton_sync_context` |
| Request work and record a result | `baton_delegate_task`, `baton_complete_task` |
| Request a contract or publish progress | `baton_ask_peer`, `baton_publish_update` |
| Preserve a failed approach or request a handoff | `baton_log_dead_end`, `baton_get_handoff` |

The two extra stdio tools are `baton_reply_peer` and `baton_post_space_message`. The response route can persist a reply or post directly. [The collaboration test](../tests/agent-collaboration.test.mjs) checks the external count and task pair.

## Execution modes

| Mode | What runs | How to read the trace |
| --- | --- | --- |
| Local Synthesis (API `replay`) | Deterministic rules, data already in SQLite and available local repo evidence. The sample can reference a recorded trace. | Shows the workflow without a fresh model call. A replayed label belongs to the fixture, not this session. |
| Live API | A configured provider can compile a handoff or answer. Native tool-calling turns are implemented for Gemini and OpenAI; the general LLM wrapper also supports Anthropic. An agent turn can fall back; check the trace. | Requires configuration for live handoffs. Check the recorded mode and provenance before describing a result as live. |
| Local CLI | Optional server-side invocation of a supported installed agent CLI for a bound repo. A failed or unavailable CLI can fall back to another reply path. | Requires the executable, access to the correct directory and any vendor sign-in. A detected executable is not a completed agent run. |
| External stdio MCP | An agent launches the bridge and chooses tools; the bridge calls the Baton API. | This is a transport, not an execution mode or a model. A tool call records a workspace action, not necessarily a code edit. |

**Defaults matter.** The dashboard can start in live mode when keys are configured. `init --mode replay` applies to onboarding, not every future call. A `connect` request can omit the mode and let the server choose based on its environment. See [isolated setup](SETUP.md#a-run-the-offline-reviewer-demo).

## State and deployment

- **Data model.** [`types.ts`](../src/lib/types.ts) defines the contracts. [`db.ts`](../src/lib/db.ts) owns the schema and transactions: shared rules and pods; spaces, messages and threaded replies; peer questions and delegated tasks; activity and handoff cache.
- **Persistence.** Default data path is `data/baton.db`, with an override via `BATON_DB_PATH`. SQLite uses write-ahead logging. Sample loading and reset replace workspace data. Separate database paths do not isolate the [fixed demo folders used in tests](TESTING_GUIDE.md#1-quick-commands).
- **Trust boundary.** [`middleware.ts`](../src/middleware.ts) and [`auth.ts`](../src/lib/auth.ts) implement a shared token gate for the dashboard and API when configured. This is not multi-tenant authorization. The [file route](../src/app/api/repos/files/route.ts) checks paths inside the bound repo. Cloud mode restricts that route to demo paths and disables direct arbitrary folder binding in [the connect route](../src/app/api/repos/connect/route.ts). Remote hosting does not mount the client's filesystem.
- **Hosting.** Use HTTPS, set `BATON_ACCESS_TOKEN` and keep the database on persistent storage. Generated client state may contain the token. The [Dockerfile](../Dockerfile) and [Railway config](../railway.json) describe how to build and run the app with a low-data health endpoint. They are not proof of an active deployment, multi-instance scaling or cross-device testing.
