# Baton architecture

Use this page to trace a feature through the implementation. [Start the app](../README.md#quick-start), [find any tracked file](CODEBASE_GUIDE.md), or [run the reviewer walkthrough](REVIEWER_WALKTHROUGH.md).

## 1. A message becomes a peer handoff

Example: a teammate asks one pod to get a second pod to verify an interface. Baton can capture that request, its owner, the peer's response, and the tool trace in one thread.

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
4. The browser refreshes its workspace snapshot to show the resulting thread and pod state. The [two-hop regression test](../tests/agent-collaboration.test.mjs) checks what is actually persisted; the offline planner is not proof of a live model or a newly written code change.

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

```mermaid
flowchart TD
  Request["UI / CLI / MCP requests a handoff"] --> Handoff["Handoff route"]
  Handoff --> Cache{"Cached package still valid?"}
  Cache -->|"Yes"| Render["Return saved package"]
  Cache -->|"No, or forced"| Read["Read pod, rules, neighbors and relevant peer messages"]
  Read --> Mode{"Compile mode"}
  Mode -->|"Replay"| Offline["Synthesize from current state with optional fixture context"]
  Mode -->|"Live"| Live["Call configured provider"]
  Offline --> Package["Return Human Brief and Agent Context Payload"]
  Live --> Package
  Package --> Persist[("Cache package and record activity")]
  Persist --> Render
```

- [`handoff/route.ts`](../src/app/api/handoff/route.ts) accepts a pod and mode. It compares the cached mode, rule version, and timestamp against current pod state, unless a fresh compile was requested. Relevant workspace mutations invalidate the cache through the DB helpers.
- [`compileHandoffPackage`](../src/lib/llm.ts) uses pod ownership, exposed interfaces, active decisions, rejected approaches and unresolved questions. The **Human Brief** explains what is fixed, what is blocked and what to do next. The **Agent Context Payload** supplies file boundaries, active constraints, what not to repeat and a copyable next-action prompt.
- [`ContextHandoffTab.tsx`](../src/components/chat/ContextHandoffTab.tsx) displays the two outputs; the CLI can print, copy or write the payload. It is a context package, not a permission grant or a code patch. [`replay-fallback.test.mjs`](../tests/replay-fallback.test.mjs) verifies that a missing fixture still produces a handoff and that the saved package survives a restart.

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

The **Graph** uses structured node and edge data to let the reviewer inspect pods. **Mermaid** renders generated diagram text and offers copy/export. Both come from [`db.ts`](../src/lib/db.ts) and [`mermaid.ts`](../src/lib/mermaid.ts) via the [state route](../src/app/api/state/route.ts); the client renderers are [`DynamicGraphView.tsx`](../src/components/graph/DynamicGraphView.tsx) and [`MermaidView.tsx`](../src/components/MermaidView.tsx). The Mermaid blocks in these docs are static explanations; the in-app diagram is rebuilt from workspace state.

## Execution modes

| Mode | What runs | How to read the trace |
| --- | --- | --- |
| Replay / local synthesis | Deterministic rules, data already in SQLite and available local repo evidence. The sample can reference a recorded trace. | Shows the workflow without a fresh model call. A replayed label belongs to the fixture, not this session. |
| Live API | A configured provider can compile a handoff or answer. Native tool-calling turns are implemented for Gemini and OpenAI; the general LLM wrapper also supports Anthropic. An agent turn can fall back; check the trace. | Requires configuration for live handoffs. Check the recorded mode and provenance before describing a result as live. |
| Local CLI | Optional server-side invocation of a supported installed agent CLI for a bound repo. A failed or unavailable CLI can fall back to another reply path. | Requires the executable, access to the correct directory and any vendor sign-in. A detected executable is not a completed agent run. |
| External stdio MCP | An agent launches the bridge and chooses tools; the bridge calls the Baton API. | This is a transport, not an execution mode or a model. A tool call records a workspace action, not necessarily a code edit. |

## State and deployment

- **Data model.** [`types.ts`](../src/lib/types.ts) defines the contracts. [`db.ts`](../src/lib/db.ts) owns the schema and transactions: shared rules and pods; spaces, messages and threaded replies; peer questions and delegated tasks; activity and handoff cache.
- **Persistence.** Default data path is `data/baton.db`, with an override via `BATON_DB_PATH`. SQLite uses write-ahead logging. Tests isolate their databases; load/reset demo data only in a disposable workspace.
- **Trust boundary.** [`middleware.ts`](../src/middleware.ts) and [`auth.ts`](../src/lib/auth.ts) implement a shared token gate for the dashboard and API when configured. This is not multi-tenant authorization. Repo reads are bounded to resolved paths within the configured repo, and remote hosting does not mount the client's filesystem.
- **Hosting.** The [Dockerfile](../Dockerfile) and [Railway config](../railway.json) describe how to build and run the app with a low-data health endpoint. They are not proof of an active deployment, multi-instance scaling or cross-device testing.
