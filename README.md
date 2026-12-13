# Baton

Baton keeps a shared record of what a team decided and what the next person should do. A teammate can leave a handoff from a terminal and a reviewer can read it in a browser or coding assistant.

## Try it locally

You need this checkout, **Node.js 22.13 or later**, and npm. Run the following command from the project root.

```sh
npm run demo
```

On a fresh checkout the launcher runs `npm ci` for you, then builds the app. A cold npm cache needs internet access. The terminal opens as **Implementer** in a fresh team room. You can chat without an API key, passcode or editor setup.

On an Apple silicon Mac with Node 22.14.0 and npm 10.9.2, one clean run with an empty npm cache reached the input prompt in 78 seconds. A repeat run reuses installed packages and builds a fresh disposable copy of the app.

1. Type `Handoff: The Weather API returns Celsius. Please check the conversion in the web app.` and press Enter. You can substitute your own text.
2. Type `/switch` to read the room as **Reviewer**. Look for the Implementer’s note. Type `What are our recent notes?` to retrieve it in a local summary. You operate both roles.
3. Open the printed **team chat** URL on the same computer. The browser shows the same conversation. Type `/quit` in the terminal to stop the demo and discard its data. Run the command again for a fresh room.

The second URL opens a [dashboard with five example services](#run-the-sample). Both URLs serve the same app on separate, automatically chosen ports at `127.0.0.1`. The dashboard has its own database and sample conversation history. Your typed handoff stays in the team room.

**Where the message goes.** The terminal posts the author and text to the local server at `/api/team`. The server saves the note and its rule-based reply together in a SQLite file for this run. Switching roles reads the room back from the server. The browser’s `/team` page checks that same room for updates. A coding assistant can connect to the server through MCP. Live model calls require separate configuration in a persistent workspace. [Team guide](docs/TEAM.md) · [60–90-second talk track](DEMO_SCRIPT.md#terminal-chat-walkthrough)

The printed **Plan rehearsal** link lets you try the next step: draft a plan, edit it, and ask each pod to accept or send its work back. The rehearsal uses the seeded dashboard sample, separate from your terminal chat. [Try the approval flow](docs/SHARED_PLAN.md)

## Connect to a running workspace

The hosted workspace requires a passcode from its owner. [Open live team chat](https://baton.iians0n.dev/team) · [Connect MCP](https://baton.iians0n.dev/team?connect=1) · [Live dashboard](https://baton.iians0n.dev/dashboard)

On a server running the **Add member** feature, someone already signed into the protected workspace can enter a teammate’s name and pod and copy their individual join link or terminal command. A teammate needs a browser or Node 22 and a compatible shell. They can read and post team messages, and use `/plan` in the terminal to review their own assignments. No checkout or workspace passcode is needed for the invite. [Member invitations](docs/TEAM.md#invite-a-teammate-to-chat)

**Using a hosted model.** When a persistent server such as Railway has a supported provider configured, its team chat shows a **Live replies** checkbox. Turning it on sends your question and recent team context to that provider through the server. The credential stays on the server. The reply shows whether the model answered or Baton used its local fallback. The disposable terminal demo always uses the local reply.

1. Open [team chat](https://baton.iians0n.dev/team). You can start chatting here.
2. Choose [Connect MCP](https://baton.iians0n.dev/team?connect=1) or paste `https://baton.iians0n.dev/api/mcp` into your assistant as a **Streamable HTTP** server. Set the workspace passcode in the client’s Bearer token setting.
3. Ask **“Use Baton to catch me up. What changed, who is blocked, and what should I do next?”**

That’s the whole teammate setup. The team shares one database. Leave editor hooks and repository access for when you need code context. Chat is visible to everyone with workspace access. The browser shows updates automatically. Compatible MCP clients can subscribe, and any connected client can ask for a fresh summary.

**For a persistent local workspace**, run `npm ci` and `npm run dev` from the checkout. Open [team chat](http://127.0.0.1:3000/team) or connect to `http://127.0.0.1:3000/api/mcp`. Localhost reaches this computer only. To share across computers, host one protected HTTPS instance with persistent storage.

[Try a two-person handoff](docs/TEAM.md) · [Host setup](docs/SETUP.md) · [Explore the architecture](#5-architecture-from-the-outside-in)

## Why I built it

**When work changes hands, what does the next developer need to know?** Baton gives a person or coding agent the current goal, who owns each service, what has been decided, what is still open and what to do next.

Imagine taking over a weather app. The API says `14` and the screen says `57°`. It looks like a bug. In fact, the API sends Celsius and the web app displays Fahrenheit. The costly mistake would be to “fix” the API and convert the value twice. I want the next developer to find that decision, its owner and the reason for it before editing either repository.

**The whole workflow** is a question sent to the right owner, a decision checked against evidence, and a handoff that changes when the answer arrives. The dashboard, terminal and coding client all work against the same records.

[Run the sample](#run-the-sample) · [Open the offline guide](docs/Baton-guide.html) · [Follow one request](docs/TRACE.md) · [See the field tests](docs/FIELD_TESTS.md)

### How to walk through the project

| In a quick review | If you want the detail |
| --- | --- |
| [1. Identify the problem](#1-the-problem) | [Research evidence and competing workflows](docs/RESEARCH.md) |
| [2. Compare the options](#2-what-i-learned-from-the-research) | [What existing tools already do well](docs/RESEARCH.md#2-what-can-a-team-already-do) |
| [3. Define success](#3-what-a-good-handoff-has-to-do) | [Users, requirements and acceptance tests](docs/REQUIREMENTS.md) |
| [4. Choose the MVP](#4-the-smallest-useful-workflow) | [Try the seeded question](docs/REVIEWER_WALKTHROUGH.md) |
| [5. Design the system](#5-architecture-from-the-outside-in) | [Decisions and alternatives](docs/DESIGN_DECISIONS.md) · [Implementation](docs/CODEBASE_GUIDE.md) |
| [6. Test and refine](#6-what-changed-after-testing) | [Two-terminal walkthroughs](docs/FIELD_TESTS.md) · [Automated verification](docs/TESTING_GUIDE.md) |
| [7. Review the limits](#7-where-i-would-go-next) | [Deployment assumptions](docs/SETUP.md) · [Questions for a design review](#design-review-questions) |

For a short presentation, use the [three-minute demo](DEMO_SCRIPT.md). For a full design review, read down this page. Each section starts with the decision and links to the evidence behind it.

## 1. The problem

I framed this take-home around a change that spans two services. One owner produces a document event. Another consumes it. The consumer needs to know where a field lives and whether the revision number is an integer. The producer can answer from its schema. The difficult part is getting that answer to the right person and keeping it attached to the work when the session ends.

A commit shows what changed. A chat thread may explain why. The owner who takes over tomorrow still needs to determine which answer is current, which decisions are binding, and whether anyone actually completed the follow-up work.

**My design question** is whether someone can take over a cross-service change, identify the remaining uncertainty and make the next correct decision without reconstructing the entire conversation.

I use the rest of this walkthrough to explain that design in order. The project builds on earlier Baton work. The research below is a review of the product idea for this assessment revision. The tests and refinements later in the walkthrough describe work verified on this codebase.

## 2. What I learned from the research

I looked at the problem from two directions. What information do developers have trouble finding? What would a team already using coding assistants and issue trackers gain from one more tool?

### Developer evidence

- **Finding the right person and the reason for a change.** In a [field study of 17 developers](https://www.microsoft.com/en-us/research/publication/information-needs-in-collocated-software-development-teams/), Ko, DeLine and Venolia found frequent demand for information about coworkers and artifacts. Questions about design rationale and intended behavior were often deferred. That makes an owner, a decision and its rationale useful things to preserve together.
- **Keeping teams aligned.** [Google Research’s study of developer productivity](https://research.google/pubs/what-improves-developer-productivity-at-google-code-quality/) connects team communication and clarity of goals with perceived productivity. In Baton, a change to a shared rule gets a version so the workspace can show which services have acknowledged it.
- **Knowing what to trust.** In the [2025 Stack Overflow Developer Survey](https://survey.stackoverflow.co/2025/ai/), 46% of respondents to the accuracy question expressed distrust of AI output and 33% expressed trust. I give generated suggestions and accepted answers different states. A reviewer can see the difference in the UI and verify it in storage.

These sources motivate design hypotheses. They do not show that Baton saves time. Measuring that requires a separate comparison with people doing comparable work.

### Market and workflow comparison

| Starting point | What I would keep | Where Baton fits |
| --- | --- | --- |
| A pinned issue or Markdown checklist | Low setup cost and a readable record. This is my baseline for a small team. | Update two different handoff views when an answer or rule changes across services. |
| [Codex repository instructions](https://developers.openai.com/codex/guides/agents-md/) | Conventions that apply whenever a session starts in that checkout. | Fetch the changing inbox and current assignments for this particular service. |
| [Linear delegation](https://linear.app/docs/assigning-issues) | A human remains accountable for work delegated to an agent. | Keep ownership, generated progress and explicit acceptance distinguishable. |
| [GitHub Copilot tasks](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/kick-off-a-task) and [Google Jules plan review](https://jules.google/docs/review-plan) | Review the plan or the code at a clear decision point. | Carry the resulting agreement, outstanding questions and next task across repositories. Git still holds the code. |

My scope decision follows from that comparison. For a single person in one repository, I would start with an issue and a checklist. I would try Baton where two services share a decision, several sessions depend on it and the same context keeps being copied by hand.

[Research notes, sources and a proposed comparison with a pinned issue](docs/RESEARCH.md)

## 3. What a good handoff has to do

I translated the scenario into jobs a reviewer can exercise. These roles come from the workflow. Validating their frequency and priority with real teams is the next research step.

| Who is trying to do what? | Feature I chose | Observable acceptance test |
| --- | --- | --- |
| A consumer needs a producer’s answer | Address a question to a stable service ID | Discussing it elsewhere leaves it open. Only an answer to that question closes it. |
| A producer needs to explain a contract | Show evidence and save a deliberate reply | A suggested answer can be edited. The confirmed answer appears in the next export. |
| A lead changes a shared rule | Track the version each service has acknowledged | Before sync the service can be behind. After sync its local context contains the new rule. |
| A developer delegates implementation | Track assignments and reports separately | A report stays in progress until reviewed. Accepted work leaves the active queue. |
| A new teammate takes over | Generate a short human brief and detailed agent Markdown | Both start from the same records. The next owner can see rejected approaches and active blockers. |
| A reviewer wants to reproduce the result | Ship a disposable sample with a known schema | A clean run needs no model key and no access to a personal checkout. |

I also set three reliability requirements. Retrying an uncertain send should not duplicate a note. A stale summary should not replace a current one. A user who skips editor setup should not find new agent hooks after a routine sync. Each has a regression test.

[Requirements, priorities, interview questions and traceability](docs/REQUIREMENTS.md)

## 4. The smallest useful workflow

The MVP is one complete loop. Two owners share a question. The producer checks a source and answers. The next person gets an updated handoff. If that loop loses the answer, adding more agents or a more capable model will not solve the problem.

I kept the first demonstration independent of paid services. Local synthesis assembles stored facts into a brief. An optional provider can help with language and tool selection later. Keeping those paths separate makes it possible to test routing, persistence and handoff correctness on every change.

### How I used AI in the engineering process

I set the review criteria around functionality, ease of onboarding, handoff quality and how clearly the architecture could be explained. I used Codex to help compare published research and product documentation, review implementation paths, build small examples and automate repeated tests. Google Research and Google’s Jules documentation contributed different perspectives on developer productivity and review checkpoints.

I used executable checks for the claims I wanted to demonstrate. For example, a generated report could say a request builder was ready. The Amulet exercise still had to submit the form, inspect the exact HTTP body and check the rendered result before accepting that report. This is the same separation between assistance and verification that I want the product to preserve.

## Run the sample

Start the [local demo](#try-it-locally) and open its printed **dashboard** URL ending in `/dashboard?node=sync-engine`. It opens **Realtime Sync Engine → Context & Handoff** in the five-service sample.

For the dashboard alone, run `npm run demo -- --dashboard`. Open its printed URL and press **Ctrl+C** in the terminal when finished.

1. Expand **View sample schema evidence** under **Needs your answer**. The linked fixture is [data/doc.synced.v2.schema.json](data/doc.synced.v2.schema.json).
2. Answer the question with the evidence shown. For example, say that `tenantRegion` is a top-level string and `revisionNum` is an integer.
3. Open **Agent Context Payload**. The open question should no longer be the immediate blocker, and the answer should be included in recent Q&A. Download the Markdown to inspect the agent-facing result.

![The Sync Engine question, sample producer schema and reply controls in the Baton dashboard](docs/sample.png)

This demonstrates the app’s routing, persistence and handoff generation with seeded data. It does not run five external agents, validate deployed code or execute consumer tests. The repositories, dialogue and producer schema are examples. See [the reviewer walkthrough](docs/REVIEWER_WALKTHROUGH.md) for the complete before-and-after path and [docs/FIELD_TESTS.md](docs/FIELD_TESTS.md) for hands-on test evidence.

To connect two real working folders, stop the demo and run `npm run lab -- weather` or `npm run lab -- amulet`. The [lab instructions](docs/FIELD_TESTS.md) walk through registration, questions, reports and handoffs with temporary copies of the apps.

### Terms in the sample

The five example services belong to the fictional Atlas Open Notes project. The specific decision here is whether Telemetry can rely on two fields in the `doc.synced.v2` event. In the Weather example, the equivalent decision is which side owns the unit conversion.

| Term | Meaning in this example |
| --- | --- |
| Pod | An owner, coding agent and service or repository boundary, addressed by a stable ID |
| Space | A channel that holds human conversation |
| Peer question | A formal fact request addressed to a pod, with an explicit answer lifecycle |
| Task | An assignment with an assignee, instructions and status |
| Rule | A versioned workspace-level constraint that pods can acknowledge |
| Handoff | A generated human brief and agent Markdown based on workspace records |

A chat message, a peer question and a task are different records because they mean different things. A conversation can discuss a question without resolving it. Asking a question does not itself assign implementation work. Completing a task is a reported status, not proof that code passed review.

## 5. Architecture from the outside in

I need one durable place for the answer, several ways to submit it and two ways to read the result. That gives me three boundaries. The clients collect intent. The application owns state changes. The compiler prepares a view of that state for the next reader.

**For a short walkthrough**, follow the first diagram and skip to [what changed after testing](#6-what-changed-after-testing). The remaining levels follow the same interaction down to the storage and concurrency rules.

### Level 1 · Product flow

The first job is to get up to speed. The [team page](src/app/team/page.tsx) and [direct MCP connection](src/app/api/mcp/route.ts) let a teammate do that without installing anything in a repository. A note shared from either interface becomes visible to the other. The [dashboard](src/components/BatonApp.tsx) adds structured questions, evidence, assignments and a downloadable handoff when ownership changes.

I separated **joining a conversation** from **granting access to code** because they require different information and permissions. An incoming owner can ask why the API returns Celsius without choosing a folder or letting a server inspect files. Connecting a checkout becomes useful when the owner needs to check the schema itself.

```mermaid
flowchart LR
  Person[Teammate] --> UI[Team chat or dashboard]
  UI --> Routes[Application routes]
  CLI[Terminal client] --> Routes
  MCP[MCP assistant] -->|One URL| Routes
  MCP -. optional .-> Adapter[Local stdio adapter]
  Adapter --> Routes
  Routes --> DB[(Workspace records)]
  DB --> Compile[Handoff compiler]
  Compile --> Brief[Human brief]
  Compile --> Agent[Agent Markdown]
```

The [two outputs](docs/ARCHITECTURE.md#what-belongs-where) serve different readers and share the same underlying inputs. This helps keep a person’s next step and an agent’s task context aligned. The exported Markdown is still a point-in-time snapshot. Later changes require a refresh or a new export.

### Level 2 · Application boundaries

A Next.js App Router process owns HTTP behavior and application logic. The browser, CLI and MCP adapter use the same server-side routes for external operations. SQLite stores workspace state. A separate in-process agent runtime can invoke a smaller tool set directly. The handoff compiler reads structured state and formats it.

```mermaid
flowchart TB
  subgraph Clients
    UI[Browser dashboard]
    CLI[Baton CLI]
    MCPClient[Editor or agent]
    Adapter[Local MCP stdio adapter]
    MCPClient -->|JSON RPC| Adapter
  end
  subgraph Server
    HTTP[Next.js App Router]
    Runtime[In-process agent runtime]
    Inputs[Consistent handoff input reader]
    Compiler[Handoff compiler]
    DB[(SQLite)]
    HTTP --> Runtime
    HTTP --> Inputs
    Runtime --> Inputs
    HTTP <--> DB
    Runtime <--> DB
    Inputs -->|single read transaction| DB
    Inputs --> Compiler
  end
  MCPClient <-->|Streamable HTTP| HTTP
  UI <-->|JSON| HTTP
  CLI <-->|JSON| HTTP
  Adapter <-->|JSON| HTTP
  CLI --> Repo[CLI-side checkout]
  HTTP -. reads only server-visible paths .-> Files[Server-side files]
  Runtime -. optional .-> Provider[Configured model or local CLI]
```

The [client and server path boundary](docs/DESIGN_DECISIONS.md#respect-where-files-are-visible) matters. A CLI can inspect files on the machine where it runs. A remote HTTP server can read only files available to its own process. Sending a path string does not upload a checkout. Review [setup and operation](docs/SETUP.md) before connecting a folder.

### Level 3 · State and derived output

The SQLite workspace is authoritative for Baton-managed coordination records. The source checkout is authoritative for code. The brief, agent Markdown, dashboards and cached packages are derived views.

| Concern | Primary record | Derived use |
| --- | --- | --- |
| Goal and shared rules | Global context | Versioned context and acknowledgement status |
| Service ownership and decisions | Domain nodes | Service cards, contracts, active decisions and rejected approaches |
| Formal questions | Peer messages | Inbox, blockers, answers and dependency context |
| Assignments | Agent tasks | Active work queue and progress report |
| Conversation | Spaces, chat messages and replies | Threads, mentions and tool traces |
| Activity | Activity events | Recent workspace activity |
| Handoff freshness | Workspace versions and handoff cache | Conditional state reads and reusable compiled packages |
| Implementation | Connected Git checkout | File metadata, searchable snippets and local agent context |

The database uses SQLite write-ahead logging and a busy timeout. Some related fields are stored as JSON aggregates to keep this small workspace compact. That reduces table complexity but means a change to one element may rewrite a larger record. The schema and compatibility setup live in [src/lib/db.ts](src/lib/db.ts).

### Level 4 · One question through the system

Follow the sample question from start to finish.

1. The dashboard selects `sync-engine` and requests workspace state.
2. The handoff route reads the selected pod’s inputs at a known revision.
3. The compiler creates a human brief and agent Markdown from that shared input set.
4. The reviewer answers the identified peer question.
5. The reply route validates that the question exists, is open and accepts a non-empty reply.
6. A database transaction records the answer, notification and activity effects.
7. The new state advances the relevant revision. The next handoff includes the answer and no longer presents the question as open work.
8. The browser can download the generated agent Markdown.

The [request trace](docs/TRACE.md) names the sample IDs, route, fields and expected before-and-after values. The [architecture guide](docs/ARCHITECTURE.md) covers cache and revision behavior.

### Level 5 · Freshness and concurrent changes

Three values answer different questions about freshness.

| Counter | What it tracks |
| --- | --- |
| Context version | Changes to the global goal and rules |
| Handoff revision | Changes to inputs used to build a pod handoff |
| State ETag | Changes to dashboard-visible state for conditional polling |

The handoff input reader collects the selected pod, related dependencies, incoming open questions, recent related peer messages, active tasks and global context inside one SQLite read transaction. Both output formats are built from that snapshot. The handler checks the revision before using a cached package, compiles on a cache miss, then checks again before saving. If the workspace changes during compilation, the stale result is not stored as current. Local synthesis can retry once. A stale live result returns a conflict rather than automatically charging for another model call.

The [revision](docs/ARCHITECTURE.md#how-the-handoff-stays-current) is workspace-wide, so an unrelated pod’s change can invalidate a package. This favors clear correctness rules over fine-grained cache reuse in this small project. The browser uses ETags to avoid rebuilding unchanged dashboard state during polling. These values are not interchangeable. A rules version tells a pod what policy version it has acknowledged, while a handoff revision identifies inputs and an ETag identifies a visible state response.

### Level 6 · Execution modes

| Mode | What it does | What the output means |
| --- | --- | --- |
| Isolated sample | Uses fixture data and a temporary database | A reproducible workflow, with no provider or connected repository |
| Local synthesis, wire value `replay` | Compiles handoffs from workspace records. Peer replies can also search connected files for a matching snippet | A summary of records or a matched snippet, not a test result |
| Live provider | Uses an explicitly configured model provider, optionally with native tool calls | Generated content and any recorded actions. Review fallback or partial-result labels |
| Local CLI | Runs a selected installed CLI in a server-bound folder when explicitly selected and permitted | That CLI’s output, with the privileges and configuration of that process |
| Direct MCP | Uses one HTTP endpoint and the same team records as the browser | Three team tools, ten coordination tools and an update resource |
| Local stdio adapter | Translates local tool calls into HTTP requests | The original ten coordination tools |

The [internal planner](src/lib/agent-runtime.ts) has a separate set of eight tools and binds its current pod itself. The [HTTP server](src/lib/team-mcp.ts) adds `baton_catch_up`, `baton_join_team` and `baton_chat` to the [shared catalog](cli/tools.json). Both the [stdio adapter](cli/baton-mcp.mjs) and the HTTP endpoint use the [same tool implementation](cli/tool-executor.mjs). The historical value `replay` is a name for local synthesis. It does not replay a saved model transcript.

Live provider calls may send project context outside the local machine. Local CLI execution runs on the server and carries that process’s privileges. The isolated demo disables these paths. Consult [configuration and trust boundaries](docs/SETUP.md#configuration) before enabling integrations.

## Why these choices fit this project

I optimized for a reproducible demonstration that one reviewer can run locally, with a clear boundary between a model’s suggestion and a committed change. The [design guide](docs/DESIGN_DECISIONS.md) goes through the tradeoffs in more depth.

| Design choice | Why I use it here | Cost and an alternative |
| --- | --- | --- |
| Next.js App Router for UI and HTTP routes | Keeps the browser experience and server-side workflow in one deployable application | Larger teams might split a versioned API service from the web UI |
| SQLite for one workspace | Simple local setup, transactional updates and no separate database service | A multi-tenant or horizontally scaled product would need a server database and migration strategy |
| Structured peer questions and tasks separate from chat | Lets the UI and handoff distinguish uncertainty from discussion and assigned work | A unified activity model can simplify history but needs explicit typed events and lifecycle rules |
| One snapshot feeding both handoff formats | Reduces disagreement between the human and agent views | Very large payloads may need audience-specific projections, budgets and pagination |
| Revision checks around cached compilation | Avoids storing an output as current after its inputs have changed | More granular dependency revisions could reduce invalidations at added complexity |
| Periodic polling with ETags | Straightforward browser synchronization with less work for unchanged state | WebSockets or server-sent events may improve latency but add reconnect and delivery concerns |
| Streamable HTTP and an optional stdio adapter | Give each teammate one URL and let local clients keep their existing adapter | HTTP subscriptions need connection state and a plan for reconnects. The database holds the durable history |
| Explicit demo fixture and temporary workspace | Makes the review path repeatable without credentials or destructive setup | A production-like hosted environment would test deployment and access patterns that this sample does not cover |

## 6. What changed after testing

**The most important setup change came from watching the first step.** The original path asked someone who wanted to read a handoff to choose a repository, install an adapter and understand a pod. I moved that work behind the advanced dashboard. A direct MCP connection can discover the workspace before the person registers. Registration is needed for an addressable assignment.

In the [two-client test](tests/team-mcp.test.mjs), one team records the Celsius decision. A subscriber receives a change notification. A new client reconnects after a server restart and retrieves the same handoff. The [browser test](tests/team.e2e.mjs) deliberately loses a successful response to check that retrying creates one note. It also checks that a new workspace opens on chat instead of the old repository setup prompt.

I used four exercises to test different failure modes. The two app exercises start with a working scaffold and a deliberately missing function. They show the difference between discussing a change, implementing it and verifying the result. The handoff and recovery exercises focus on what survives a change of owner or a connection failure.

| Exercise | What the session established | How it affected the design or test suite |
| --- | --- | --- |
| **Weather** | The web pod asked the API owner about units. The answer reached the handoff. The client converted Seattle’s 14 °C to 57 °F and showed Kyoto at 19 °C. | Keep the unit conversion in a small tested module. Record which layer owns the conversion. Refresh the export after a new decision. |
| **Amulet** | A delegated request builder produced a progress report. The local app sent a trimmed name and stable catalog IDs. After acceptance, the assignment left the active list. | Preserve the contract and next task explicitly. An active queue is a poor substitute for a record of completed work. |
| **Onboarding** | A fresh shell took over the same service, recovered an earlier rejected approach and resolved an open question under the second revision of a shared rule. | Correct the setup text, remember the choice to skip editor configuration across syncs, and avoid claiming a tool loop is running in exported Markdown. |
| **Lost response** | The server saved a message, then the browser received a simulated 503. The draft stayed editable and retrying left one stored message. | Exercise the failure after the database write. A request that never reaches the server tests only half of this case. |

The runs used a real local Baton server, SQLite, separate terminal processes and a controlled Chromium session. The example services use fixture data. Automated input, local synthesis and a small MCP client made the tests repeatable. They do not establish how quickly an unfamiliar person learns the product, or how well a live provider behaves.

[Repeat the field exercises](docs/FIELD_TESTS.md) · [Inspect the browser tests](tests/browser.e2e.mjs) · [Run the example apps](examples/README.md)

## 7. Where I would go next

My first product experiment would compare Baton to a well-written pinned issue. Give the incoming developer a realistic change and measure time to the **first correct action**, repeat questions, mistakes and the outgoing developer’s writing effort. If the dashboard reduces questions but doubles preparation time, that changes which side of the workflow I improve first.

My first infrastructure decision depends on who shares the workspace. Before supporting multiple organizations, I would add authenticated identities, permission boundaries, tenant isolation, data retention and a tested restore path. I would measure database contention and refresh delay before splitting services or adding a dedicated event broker.

### Design limits and failure cases

These are useful boundaries to mention during review. They are also places to improve if the product scope grows.

- **One workspace per database.** Independent ephemeral replicas can diverge. A stateful single instance is the intended small deployment shape.
- **Shared trust model.** Pod IDs and personas are routing labels, not individual identity or authorization. An optional shared passcode is not a per-user access-control system.
- **Updates can be missed while disconnected.** A browser polls with an ETag. A subscribed MCP client receives a revision change notice while connected. Both read the latest records to catch up.
- **Generated summaries can be wrong or partial.** Inspect the source label and tool trace. A successful tool action followed by provider failure can leave partial results, and manually retrying may duplicate an action.
- **Database transactions do not cover external effects.** SQLite can keep database rows consistent, but cannot roll back a provider charge, an installed file or a child process.
- **Recent history is bounded.** The handoff is not an unlimited conversation archive. Incoming questions and active assignments are collected separately, while other history is selected within limits.
- **Repository text is untrusted input.** Imported docs or comments can influence a model prompt. Keep local execution and provider use within a trusted environment.
- **A task completion is not code acceptance.** A report says what an agent claims to have done. The reviewer should inspect the diff and run the project’s own checks.
- **The example is not a live multi-agent deployment.** It demonstrates app behavior with seeded records. Real integrations, remote collaboration and production reliability need separate evaluation.

## Design review questions

**Why separate a handoff from a conversation?**

The core records are ownership, tasks, decisions and explicit questions. They retain their identity after the conversation moves on. A question can remain open until a recipient answers it. A task has its own assignee and status. This makes it possible to select unresolved work deliberately when building the next handoff. The tradeoff is maintaining several related models and keeping their lifecycles clear.

**How do you stop the person’s brief from disagreeing with the agent payload?**

Both are formatted from the same handoff inputs captured in one SQLite read transaction. The route checks the revision again before saving a compiled package. This prevents a result from being cached as current if a relevant write occurred during compilation. It does not make a downloaded file live.

**Why SQLite? What changes at larger scale?**

SQLite gives this local-first sample a durable, transactional store without an external database service. Its current single-workspace and single-instance assumptions are explicit. For shared multi-tenant deployment, I would first define identity and authorization boundaries, then move to a server database, add migration and backup operations, and revisit concurrency and per-tenant isolation.

**How did you choose the refresh mechanism?**

Polling and ETags are easier to reason about for a small dashboard and avoid rebuilding a response when the visible state is unchanged. The tradeoff is delay between writes and the next refresh. MCP clients can already receive resource notifications through the HTTP event stream. The stream signals a change, while the database supplies the content. That distinction makes a reconnect straightforward. The client reads the resource again.

**Why have peer questions and tasks as separate concepts?**

A peer question asks for a fact or decision from a particular owner. A task assigns a deliverable with a lifecycle. Combining them would need explicit event types and rules so that resolving a question does not accidentally complete work or make an assignment look answered.

**What does the AI do, and what does it not decide?**

Local synthesis formats current records without a provider. Peer replies can use workspace records, matching files on disk, a configured model or an explicitly selected local CLI. A live model can also generate summaries or select tools. Structured ownership, question status, task state and saved history remain application data. A generated report is not verified implementation, and every external action should be inspected before it is accepted.

**What is the riskiest integration boundary?**

Local CLI execution and repository access happen in the server process, while a browser may be on another machine. The server cannot read a client’s path unless the files are available to the server. Provider calls can also transmit project context externally. Both boundaries need clear operator configuration and trust controls before production use.

**What would you improve next?**

A credible next step depends on the target deployment. For a real team, establish user identity, role-based authorization and tenant isolation before enabling shared access. For reliability, add stronger migration and backup workflows and test concurrent writers. For collaboration, evaluate push updates and catch-up behavior. For handoff quality, add pagination and explicit prompt budgets, then measure which context helps a new owner complete work faster.

## Verify a checkout

Run these checks with Node.js 22.13 or later and dependencies installed.

```sh
npm run typecheck
npm test
npm run test:example-units
npx playwright install chromium
npm run test:browser
```

`npm test` builds the production app and runs regression suites against isolated servers and databases. The browser suite exercises two teammates, the Baton sample and both companion apps. With Chromium installed, `npm run test:examples` runs just the companion tests. Stop the normal development or production server before rebuilding its `.next` directory. See [docs/TESTING_GUIDE.md](docs/TESTING_GUIDE.md) for test scope and manual checks.

## Documentation map

| Goal | Guide |
| --- | --- |
| Research and alternative workflows | [Research](docs/RESEARCH.md) · [Requirements](docs/REQUIREMENTS.md) |
| First-time product understanding | [Reviewer walkthrough](docs/REVIEWER_WALKTHROUGH.md) |
| System structure and operational boundaries | [Architecture](docs/ARCHITECTURE.md) |
| One sample operation traced in code | [Request trace](docs/TRACE.md) |
| Run the demo, configure and operate | [Setup](docs/SETUP.md) |
| HTTP request and response shapes | [API reference](docs/API.md) |
| CLI, repository setup and MCP tools | [CLI and MCP](docs/CLI.md) |
| Find modules and likely edit points | [Codebase guide](docs/CODEBASE_GUIDE.md) |
| Automated checks and verification limits | [Testing guide](docs/TESTING_GUIDE.md) |
| Architecture choices and discussion prompts | [Design decisions](docs/DESIGN_DECISIONS.md) |
| Reproducible two-terminal exercises | [Field tests](docs/FIELD_TESTS.md) |
| All documentation | [Documentation index](docs/README.md) |
