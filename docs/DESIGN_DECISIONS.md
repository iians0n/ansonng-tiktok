# Design decisions and interview guide

[All guides](README.md) · [Architecture](ARCHITECTURE.md) · [Source map](CODEBASE_GUIDE.md)

Follow one question from [the product problem](RESEARCH.md) through [its acceptance criteria](REQUIREMENTS.md) to the implementation choices below. For each choice, compare an alternative against the same requirement. The alternatives are design comparisons, not benchmark results.

## A short explanation

Baton is a shared coordination workspace for parallel coding agents. People and agents record project rules, service ownership, questions, assignments and decisions in one SQLite-backed workspace. The dashboard, CLI and editor integrations are clients of one application server. A handoff is compiled from a consistent snapshot of those records, so a new contributor can see current constraints and unresolved work without treating a chat transcript as the source of truth.

For an interview, lead with the problem and the ownership model. Then explain one concrete flow, such as a peer question becoming an answer in the next handoff. That shows how the abstractions connect without requiring a tour of every file.

## Level 1 · Product boundary

### Keep coordination separate from execution

Baton makes collaboration state visible and actionable. It can route a question, assign a task, show a report, and package context. It does not prove that an agent’s report is correct, that a contract is implemented, or that code was committed. Human review remains the acceptance step.

This boundary fits a take-home prototype because the coordination workflow can be demonstrated with a seeded workspace and does not depend on several real agents being online. A larger product could add stronger execution evidence, but it should not quietly reinterpret a status label as proof.

**Alternative** — automate task completion when an agent reports success. That reduces clicks, but it also makes unverified model output authoritative. The current task lifecycle keeps completion as an explicit acceptance decision.

**How I explain it** — “I treat Baton as the coordination control plane. It records intent and evidence, while a human still decides whether a reported result is acceptable.”

**Follow-up** — What evidence would justify automatic acceptance? A reasonable next step is to attach verifiable artifacts, such as a commit, CI run, or reproducible check, and make acceptance policy explicit per task type.

### Make three collaboration records distinct

Conversation messages provide shared discussion. Peer questions represent an addressed request for a fact. Agent tasks represent work with an assignee and lifecycle. They may be related, but they are not interchangeable.

This distinction gives each interaction a clear identity and status. A reply closes a question by `messageId`. A task update addresses `taskId`. A chat thread remains conversational. The types and persistence functions are in [types.ts](../src/lib/types.ts) and [db.ts](../src/lib/db.ts).

**Alternative** — keep everything in one message stream and infer tasks and questions from wording. That is simpler to enter, but difficult to query, close idempotently, or put into a focused handoff.

**How I explain it** — “I model the user intent explicitly because a question needs an answer lifecycle, and delegated work needs ownership and acceptance.”

## Level 2 · System shape

### One workspace owner, multiple clients

The Next.js server owns HTTP behavior and talks to SQLite. The browser, CLI and local stdio MCP adapter call that same server. The agent planner can invoke a limited set of internal tools directly against the same domain functions and database. This lets one operation work from the dashboard or an editor while keeping persistent state in one place. See [the architecture diagram](ARCHITECTURE.md).

Clients handle interaction. Routes validate requests and pass them to the domain logic. SQLite stores the authoritative records. A client can change without creating a second copy of project state.

**Alternative** — let every client write SQLite or maintain its own local state. That removes a network hop for local use, but creates multiple writers, incompatible schema versions and unclear conflict behavior. I would split services if they needed independent scaling or different availability guarantees.

**Tradeoff:** a single stateful service is easy to explain and run, but it is not a horizontally scalable deployment as-is. Independent replicas with separate local databases would diverge. A production evolution would move persistence to a shared database and define migration, backup and concurrency policy before adding replicas.

### A local adapter at the integration edge

The external MCP adapter speaks JSON-RPC over standard input/output and forwards supported calls to the HTTP API. It is a transport adapter, not a second domain implementation. The in-process planner has a smaller set of tools and can bind its current pod itself, while external tools expose explicit schemas. See [CLI and MCP](CLI.md) and [tool catalog](../cli/tools.json).

**Alternative** — make the application server itself an MCP process. That can simplify a single-client setup, but the dashboard and CLI still need a transport and lifecycle. Keeping the adapter at the edge makes HTTP the shared application interface.

**Tradeoff:** the adapter depends on a reachable server and its authorization configuration. It does not magically make local files on an editor machine visible to a remote server.

## Level 3 · State and consistency

### Store facts and compile the handoff as a view

The database owns goals, rules, pods, questions, tasks, conversation and activity. The handoff is a derived package built from those records. The snapshot reader ([handoff-inputs.ts](../src/lib/handoff-inputs.ts)) gathers a pod, relevant neighbors, open and recent questions, active assignments, global context and the handoff revision inside one SQLite transaction. The compiler ([llm.ts](../src/lib/llm.ts)) creates a human brief and agent Markdown from that input.

This makes the handoff disposable and regenerable. A correction belongs in its underlying record, rather than in a manually edited export that can drift.

**Alternative** — treat the handoff document as the canonical state. That is easy to share, but updating one answer would require reconciling several copies and preserving relationships between entities.

A compiled handoff is a point-in-time view. The user must refresh or recompile after changes. It only includes a bounded selection of recent history.

### Use separate versions for separate questions

The workspace tracks a rules context version, a handoff input revision, and a state ETag. The rules version tells pods which shared policy they have acknowledged. The handoff revision invalidates packages when relevant inputs change. The ETag lets a polling dashboard avoid re-rendering an unchanged state response. These values are not substitutes for one another.

SQLite triggers update the relevant counters. A handoff compilation reads at revision R, performs potentially slow model work outside the transaction, and saves only if the current revision is still R. The route in [handoff/route.ts](../src/app/api/handoff/route.ts) retries local synthesis once. It avoids a second live provider call that could incur another charge.

**Alternative** — hold a database transaction open during compilation. That would simplify the check-and-save sequence but hold locks while waiting on a network provider. Per-pod revisions can improve cache reuse at the cost of more complex dependency rules.

**How I explain it** — “I separate policy acknowledgement, derived-view freshness and client polling because they answer different consistency questions.”

## Level 4 · Workflow integrity

### Guard addressed updates against stale retries

A peer answer targets one known question ID. The route checks that the question exists, is the right record type, and is still open before updating it. A duplicate reply receives a conflict instead of silently overwriting the accepted answer. The database write and related notification/state changes share a transaction where applicable. See the [reply route](../src/app/api/messages/%5Bid%5D/reply/route.ts) and [trace](TRACE.md).

Tasks use a separate status transition path. Reports can describe progress, but completion is a deliberate acceptance action. This gives retries and handoffs a stable record to refer to.

**Alternative** — accept last-write-wins updates. That is convenient in a single-user prototype, but a stale browser or retried request can erase a newer decision.

### Resolve mentions to IDs before acting

Human-readable pod names are useful in a message, but names can collide. `pod-routing.ts` resolves mentions to pod IDs and rejects ambiguous references rather than guessing. IDs are the durable routing key used for questions and tasks.

**Alternative** — fuzzy-match the closest name. It feels forgiving, but an incorrect task assignment is more costly than asking the writer to disambiguate.

## Level 5 · External work and trust boundaries

### Respect where files are visible

The CLI can scan a checkout on the machine where it runs. The server can inspect only files visible to the server process and allowed by its repository boundary. A path supplied by a browser or remote client is not a file upload. `repo-reader.ts` centralizes safe path resolution and filtering. Setup modes make the execution context visible.

This distinction matters when an editor is local and the Baton server is remote. To use local code context, run the relevant local integration on that machine or deliberately connect a server-visible checkout.

**Alternative** — upload arbitrary paths from clients. That changes the security and privacy boundary and needs an explicit transfer protocol, size limits, consent and retention behavior.

### Make execution mode visible

`replay` builds handoffs from stored workspace records using local templates. When generating a peer reply, Baton can also look for matching snippets in a connected folder. Neither operation replays a provider transcript. `live` calls a configured model path. Local CLI execution is another opt-in path and runs with the permissions and configuration of that host. Labels and traces help distinguish these results.

**Alternative** — silently fall back from live to local synthesis. That makes the UI appear resilient, but it can mislead a reviewer about whether a provider was actually called. Baton reports configuration errors or labels fallback/partial outcomes instead.

**Tradeoff:** live output is variable, can cost money, and may fail after actions have already been recorded. Repeating the entire user request can duplicate actions. Inspect the tool trace before retrying.

### State the prototype trust model honestly

A passcode controls access to the whole workspace. It cannot identify the caller. Pod IDs and personas are routing labels, not authenticated principals. Local CLI execution and repository text are trusted inputs only to the degree the operator trusts that machine and checkout. See [setup and security limits](SETUP.md).

**Alternative** — add full per-user authorization immediately. That is the right direction for a multi-tenant service, but requires identity, roles, ownership rules and audit design rather than a passcode field alone. The current prototype should be deployed as a trusted-team tool, not described as a secure multi-tenant system.

## Level 6 · Verification and changeability

### Keep a demo reproducible without real integrations

The isolated demo uses a temporary database and seeded sample. It lets a reviewer see a question, answer it and compare the resulting handoff without provider credentials or a connected project checkout. Automated tests cover key HTTP workflows and browser behavior. Optional live provider and local CLI paths require separate configuration. See [testing guide](TESTING_GUIDE.md).

**Alternative** — make the first run depend on real API keys and multiple agent installations. That may resemble deployment, but it raises setup friction and makes the core workflow harder to evaluate.

### Organize changes around observable contracts

The codebase has several useful seams: route handlers for HTTP semantics, shared database/domain functions for state changes, `getHandoffInputs` for snapshot consistency, and compiler functions for output formatting. Tests can exercise these through public routes while focused unit tests cover routing and formatting.

When adding a field, identify its canonical record first, then update type, persistence or migration, seed/sample, API representation, derived handoff and tests as needed. Do not add a field only to the compiled Markdown if it is meant to be authoritative.

## A compact interview walkthrough

1. **Start with the handoff.** A new owner needs to know which decisions still apply.
2. **Define what counts as evidence.** Baton tracks a report. Reviewing the code and running its tests establishes what works.
3. **Choose the records.** A question, assignment, rule and chat message each have a distinct lifecycle.
4. **Locate the writes.** One server owns SQLite state. The dashboard, CLI and MCP adapter are clients.
5. **Protect freshness.** Compile from one snapshot and check its revision before saving.
6. **Explain the trust model.** The server can only read files visible to it. A shared passcode grants workspace access without proving individual identity.
7. **Prioritize the next change.** Compare the handoff with a pinned issue. For a shared deployment, address identity, durable storage and recovery first.

## Follow-up probes worth preparing for

| Probe | Grounded answer |
| --- | --- |
| Why SQLite? | It keeps a single-workspace prototype self-contained and supports transactional updates. The tradeoff is deployment around one durable owner and limited horizontal scaling. |
| Why not event sourcing? | The application queries current records directly. The activity feed preserves useful history without requiring every mutation to be reconstructed from events. |
| Why poll? | It is simple for a small dashboard and an ETag avoids unnecessary rebuilds. Reconnectable event delivery is a scale-up path. |
| How does it avoid stale handoffs? | Snapshot input at a revision, compile outside the lock, compare before saving, and return conflict when a live result became stale. |
| Can a remote server read my laptop checkout? | No, not from a path string. The process that scans the checkout must have filesystem access to it. |
| Does an agent report prove completion? | No. It is a coordination record. The workflow keeps explicit human acceptance. |
| Why keep a replay path? | It makes the main workflow inspectable without provider credentials and helps distinguish deterministic synthesis from live generation. |
| What would change before production? | Individual identity and authorization, shared durable storage, migration/backup policy, request limits and audit, stronger external-process controls, and robust event delivery. |

## Source anchors

- [System architecture](ARCHITECTURE.md)
- [One question end to end](TRACE.md)
- [HTTP API reference](API.md)
- [CLI and MCP adapter](CLI.md)
- [Repository file boundary](../src/lib/repo-reader.ts)
- [Database and revisions](../src/lib/db.ts)
- [Snapshot reader](../src/lib/handoff-inputs.ts)
- [Handoff and agent generation](../src/lib/llm.ts)
- [Agent runtime and in-process tools](../src/lib/agent-runtime.ts)
- [Test inventory](TESTING_GUIDE.md)
