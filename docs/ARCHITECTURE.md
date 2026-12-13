# 2 · How Baton works

[All guides](README.md) · [Previous · product](REVIEWER_WALKTHROUGH.md) → **Architecture** → [One request in detail](TRACE.md)

For the reasoning, alternatives and interview framing behind these boundaries, see [Design decisions](DESIGN_DECISIONS.md).

## One workspace, several clients

A Next.js process owns the application logic. A local SQLite database holds the shared records. The dashboard, terminal and editor integrations use the same HTTP routes. Inside the server, a planner can also invoke a smaller set of tools directly. A handoff is a derived view of this state.

```mermaid
flowchart TB
  subgraph Clients
    UI[Browser dashboard]
    CLI[Baton CLI]
    Editor[Coding agent]
    Adapter[Local stdio MCP adapter]
    RemoteMCP[Remote Streamable HTTP MCP]
    Editor -->|JSON RPC| Adapter
  end
  subgraph Server
    HTTP[Next.js App Router]
    Runtime[Agent runtime]
    Compiler[Handoff compiler]
    Inputs[Snapshot reader]
    DB[(SQLite)]
    HTTP --> Runtime
    HTTP --> Inputs
    Runtime --> Inputs
    HTTP <--> DB
    Runtime <--> DB
    Inputs -->|one read transaction| DB
    Inputs --> Compiler
    Compiler -->|save if revision matches| HTTP
  end
  UI <-->|JSON| HTTP
  CLI <-->|JSON| HTTP
  Adapter <-->|JSON| HTTP
  RemoteMCP <-->|MCP session + updates| HTTP
  CLI --> Local[Developer checkout]
  HTTP -. server folder only .-> Disk[Server-visible files]
  Runtime -. optional .-> LLM[Model provider or local CLI]
  Compiler -. optional goal summary .-> LLM
```

**Where the files are matters.** A CLI can scan the machine it runs on. An HTTP server can read only files available to its own process. A client-supplied path is not a file transfer. Use [setup](SETUP.md) to choose the right path. The browser can inspect a connected server folder when permitted. The sample contains displayed paths and fixtures.

## A message becomes a peer handoff

A chat mention routes a conversation. A peer question is a separate record, created by an explicit request for a fact. In the sample, the question already exists. When someone answers it, the dashboard posts to the [direct reply route](../src/app/api/messages/%5Bid%5D/reply/route.ts). The handler updates the question, posts a Space notification, revisits affected pod states and appends an activity event in one transaction. The next handoff reads the answer. A stale answer cannot overwrite a question already closed through this route.

See the [request-by-request trace](TRACE.md) for concrete bodies, column names, expected outputs and a reproducible before/after check.

## What belongs where

| Concern | Authoritative record | Derived views or side effects |
| --- | --- | --- |
| Goal and PM rules | `global_context` | Version and outstanding acknowledgements |
| Ownership and decisions | `domain_nodes` | Service cards, boundaries, contracts, active ADRs and rejected paths |
| Formal Q&A | `peer_messages` | Inbox, blockers, recent answers, peer graph edges |
| Delegation | `agent_tasks` | Work queue, report, acceptance and requester updates |
| Conversation | `spaces`, `chat_messages`, `chat_replies` | Threads, mention delivery, tool traces and labels |
| History | `activity_events` | Recent activity for the dashboard |
| Derived state | `workspace_versions`, `handoff_cache` | Conditional responses and reusable compiled packages |
| Source code and tests | Connected Git checkout | Snapshot, searchable snippets, local context and hook files |

The DB uses write-ahead logging and a five-second busy timeout. Repeated fields such as ownership lists and decisions live in JSON columns. That keeps a small pod compact. The cost is rewriting those aggregates when a single element changes. [Database code](../src/lib/db.ts) creates the tables, runs additive compatibility changes and seeds missing workspace data on first use.

The familiar dashboard is the browser workspace. **Connect MCP** opens the remote Streamable HTTP endpoint at `/api/mcp`. MCP messages are stored with the existing shared workspace data and appear in the pinned **Baton Brain** space. The compatibility `/team` routes redirect to the dashboard. The underlying `/api/team` route remains available to the three team MCP tools. `baton_join_team` registers a path-free pod identity. MCP session state is temporary per client; messages and membership live in SQLite. Subscribe to `baton://team/updates` for revision-change notifications, then read the resource to catch up. See the [MCP guide](TEAM.md).

## How the handoff stays current

There are three independent counters. They answer different questions.

| Value | Changes when | Who uses it |
| --- | --- | --- |
| `contextVersion` | A rule or project goal changes | People see the rules version. A pod compares it with `ackedContextVersion`. |
| `handoffRevision` | A pod’s content, global context, peer message or task changes | Compiler and dashboard check whether an existing handoff is current. |
| State ETag | Visible records change, including chat or activity | A visible dashboard polls periodically with `If-None-Match`. A match returns `304` without rebuilding graph and chat. |

SQLite triggers update the counters with each relevant write. One user operation can increase a counter several times. Pure sync timestamps are excluded. A new chat message can change the ETag without forcing every handoff to regenerate. A dependency publishing a contract changes the handoff revision even when the selected pod itself was untouched.

The [snapshot reader](../src/lib/handoff-inputs.ts) reads the pod, rules, direct and reverse dependencies, incoming open questions, recent related messages and active assignments in one transaction. [The HTTP handler](../src/app/api/handoff/route.ts) checks mode and revision before using the per-pod cached package. On a miss, it compiles outside the transaction, then checks the revision again in the transaction that saves the result. Local compilation may retry once. A stale live result returns `409` to avoid a second unrequested model call. The revision is workspace-wide. This favors correctness over fine-grained reuse when unrelated pods change.

A browser’s downloaded Markdown is static. Recompile or sync to get later changes. The state API presents recent history plus outstanding work. It is not an unlimited conversation archive.

## Lifecycle of an assignment

```mermaid
stateDiagram-v2
  [*] --> pending: delegate
  pending --> in_progress: report or start
  pending --> blocked: obstacle
  in_progress --> blocked: obstacle
  blocked --> in_progress: resume
  in_progress --> completed: explicit reviewed update
  completed --> [*]
```

An assignment carries its requester, target pod, instructions, priority and optional expected contract. The target’s report is a claim for review. The [update route](../src/app/api/tasks/%5Bid%5D/update/route.ts) validates the assignee ID and transition. Completion requires a summary. Retrying completion on an already completed task returns the stored result. Supplying an ID checks routing, while a shared workspace passcode cannot prove which individual made the request.

## Execution paths and limits

| Path | What runs | What the result means |
| --- | --- | --- |
| Sample | Local app, temporary DB, fixture | Reproducible workflow. No provider or connected repo. |
| Local synthesis (`replay`) | Rules and templates over current state, with file search for connected agent replies | A summary of records or a matched snippet. A snippet is not a test result. |
| Live API | Configured model, optionally a native tool loop | Generated response and any recorded tool actions. Check the label for fallback or partial results. |
| Local CLI | Selected installed CLI in a bound server folder, when explicitly requested and permitted | That CLI’s output, subject to its own configuration and privileges. |
| External MCP | Local stdio adapter translates client tool calls into HTTP requests | Ten tools, listed in [the catalog](../cli/tools.json). The internal planner has eight and binds its current pod itself. |
| Remote MCP | Streamable HTTP endpoint and per-client MCP session | Catch-up, teammate registration and shared messages, plus the workspace tools; updates are visible in the dashboard's pinned **Baton Brain** space. |

OpenAI and Gemini support the internal native tool loop here. Anthropic can serve the JSON generation path. Provider choice is read from [the shared resolver](../src/lib/db.ts). If a provider stops after successful actions, the turn exposes partial results. Replaying a user request manually can still produce duplicate actions, so inspect the trace first. Agent-to-agent follow-up is bounded to one additional hop.

## Deliberate limits

- **One workspace per database.** Run one stateful service with durable storage. Independent ephemeral replicas can disagree.
- **Polling.** The browser is eventually consistent. Conditional reads save work at idle. A larger product could use event delivery with reconnect and catch-up.
- **Trust.** Shared access and local execution assume a trusted team and machine. Personas and pod IDs are labels. There is no per-user authorization model. Inspect imported repository text and model output before acting on either.
- **History.** The dashboard and handoff emphasize recent context. All incoming open questions and active assignments are collected separately. A larger history needs pagination and bounded prompt budgets.
- **Atomicity.** A database transaction can protect related DB writes. It cannot roll back file installation, provider charges or an external process. Inspect the result before retrying.

Continue with [one question from UI to SQLite and back](TRACE.md), follow the [dashboard MCP setup](TEAM.md), or jump to the [source map](CODEBASE_GUIDE.md).
