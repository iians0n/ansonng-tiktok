# Baton codebase guide

Start with the [architecture diagrams](ARCHITECTURE.md) for the runtime flows. This index is for looking up a file while debugging, reading the repo, or explaining it live. Generated files such as `.next/`, `node_modules/` and the SQLite database are not source files.

## Where to start reading

For the [sample handoff](../README.md#quick-start), search [`seed.ts`](../src/lib/seed.ts) for `msg-seed-2`. That is the question. [The route](../src/app/api/handoff/route.ts) selects messages involving `sync-engine`, and [`compileHandoffPackage`](../src/lib/llm.ts) promotes the first open incoming question to `immediateNextStep` in local synthesis. [The context tab](../src/components/chat/ContextHandoffTab.tsx) displays the brief and downloads the Markdown. The publisher path in that Markdown belongs to the sample, not this source tree.

| If you need to explain… | Read in this order |
| --- | --- |
| What happens when someone posts a message | `BatonApp.tsx` → `api/spaces/messages/route.ts` → `api/spaces/agent-respond/route.ts` → `agent-runtime.ts` → `db.ts` |
| How a laptop gets the current rules | `cli/baton.mjs` or `cli/baton-mcp.mjs` → `api/mcp/sync/route.ts` → `db.ts` → `buildLocalContextMarkdown` in `llm.ts` |
| How someone takes over a task | `ContextHandoffTab.tsx` → `api/handoff/route.ts` → `compileHandoffPackage` in `llm.ts` → `db.ts` |
| Where the topology comes from | `db.ts` → `mermaid.ts` → `api/state/route.ts` → `DynamicGraphView.tsx` / `MermaidView.tsx` |

## Core logic and terminal entry points

| File | Responsibility |
| --- | --- |
| [`src/lib/types.ts`](../src/lib/types.ts) | Shared data contracts: pods, PM rules, channels, peer messages, tasks, trace entries and handoff payloads. |
| [`src/lib/db.ts`](../src/lib/db.ts) | SQLite schema, migrations, hydration, transactions, cached handoffs and the assembled workspace snapshot. |
| [`src/lib/seed.ts`](../src/lib/seed.ts) | Empty workspace defaults and the optional Atlas Open Notes sample data. |
| [`src/lib/agent-runtime.ts`](../src/lib/agent-runtime.ts) | Runs one pod turn with eight in-process tool specifications, records traces and returns optional peer work. See [tool paths](ARCHITECTURE.md#which-tools-run-where). |
| [`src/lib/llm.ts`](../src/lib/llm.ts) | Compiles handoffs and onboarding context, builds local context Markdown and generates grounded replies via replay, providers or the local CLI runner. |
| [`src/lib/repo-reader.ts`](../src/lib/repo-reader.ts) | Detects local CLIs, resolves contained repo paths, searches bounded local code and wires repo-local agent configuration. |
| [`src/lib/mermaid.ts`](../src/lib/mermaid.ts) | Derives graph edges and generates escaped Mermaid labels and diagram source. |
| [`src/lib/auth.ts`](../src/lib/auth.ts) | Shared access-token checks, session-cookie values and safe return paths. |
| [`src/middleware.ts`](../src/middleware.ts) | Applies workspace auth to the dashboard and API; routes browser sign-in and leaves health/login/logout reachable. |
| [`cli/baton.mjs`](../cli/baton.mjs) | Command parsing, bounded repo snapshot, onboarding, polling, hook installation/refresh, and CLI status/handoff utilities. |
| [`cli/baton-mcp.mjs`](../cli/baton-mcp.mjs) | Stdio JSON-RPC server with ten Baton tools. It translates tool calls into HTTP requests; it does not own a separate database. |

## HTTP routes

| File under `src/app/api/` | Responsibility |
| --- | --- |
| [`state/route.ts`](../src/app/api/state/route.ts) | `GET`: returns hydrated workspace state for the dashboard. |
| [`health/route.ts`](../src/app/api/health/route.ts) | `GET`: lightweight service health response for hosting. |
| [`reset/route.ts`](../src/app/api/reset/route.ts) | `POST`: replaces current workspace state with the empty or sample profile. |
| [`auth/login/route.ts`](../src/app/api/auth/login/route.ts) | `POST`: checks the workspace passcode and sets the browser session cookie. |
| [`auth/logout/route.ts`](../src/app/api/auth/logout/route.ts) | `POST`: clears the browser session cookie. |
| [`onboard/route.ts`](../src/app/api/onboard/route.ts) | `POST`: validates a CLI snapshot, creates or updates its pod and announces onboarding. |
| [`repos/connect/route.ts`](../src/app/api/repos/connect/route.ts) | `POST`: binds a server-accessible folder or provisions sample repos from the dashboard. |
| [`repos/files/route.ts`](../src/app/api/repos/files/route.ts) | `GET`: lists or reads files under a connected repo, with path containment checks. |
| [`context/[nodeId]/route.ts`](../src/app/api/context/%5BnodeId%5D/route.ts) | `GET`: reads a pod's context, relevant peers, inbox and rendered Markdown. |
| [`handoff/route.ts`](../src/app/api/handoff/route.ts) | `POST`: reuses or compiles a two-part handoff, caches it and logs activity. |
| [`admin/rules/route.ts`](../src/app/api/admin/rules/route.ts) | `POST`: changes a rule, increments its version and records the broadcast. |
| [`mcp/sync/route.ts`](../src/app/api/mcp/sync/route.ts) | `POST`: acknowledges current rules and returns updated local context, mentions, peer questions and tasks. |
| [`mcp/publish/route.ts`](../src/app/api/mcp/publish/route.ts) | `POST`: updates the pod's task, published interface or decision and surfaces the update. |
| [`messages/route.ts`](../src/app/api/messages/route.ts) | `GET/POST`: reads or sends cross-pod peer relay messages; separate from channel thread replies. |
| [`messages/[id]/reply/route.ts`](../src/app/api/messages/%5Bid%5D/reply/route.ts) | `POST`: answers a peer relay question and can publish a contract. |
| [`node/ruled-out/route.ts`](../src/app/api/node/ruled-out/route.ts) | `POST`: records a rejected approach and its reason. |
| [`spaces/route.ts`](../src/app/api/spaces/route.ts) | `GET/POST`: lists or creates channels. |
| [`spaces/messages/route.ts`](../src/app/api/spaces/messages/route.ts) | `GET/POST`: loads or writes channel messages; matches mentions and handles Baton Brain routing. |
| [`spaces/messages/[id]/replies/route.ts`](../src/app/api/spaces/messages/%5Bid%5D/replies/route.ts) | `POST`: appends a reply to a persisted channel thread. |
| [`spaces/agent-respond/route.ts`](../src/app/api/spaces/agent-respond/route.ts) | `POST`: runs the selected pod and bounded peer follow-up, saves replies and returns trace metadata. |
| [`tasks/route.ts`](../src/app/api/tasks/route.ts) | `GET/POST`: queries or delegates agent tasks. |
| [`tasks/[id]/update/route.ts`](../src/app/api/tasks/%5Bid%5D/update/route.ts) | `POST`: updates task state/result and surfaces the update in the associated channel. |

## Browser entry points and components

| File | Responsibility |
| --- | --- |
| [`src/app/layout.tsx`](../src/app/layout.tsx) | Shared HTML shell, metadata and global UI setup. |
| [`src/app/globals.css`](../src/app/globals.css) | Shared styles, tokens, composer surfaces and animations. |
| [`src/app/page.tsx`](../src/app/page.tsx) | Landing entry and legacy node-link redirect. |
| [`src/app/dashboard/page.tsx`](../src/app/dashboard/page.tsx) | Mounts the workspace with an error boundary. |
| [`src/app/docs/page.tsx`](../src/app/docs/page.tsx) | Mounts the in-app documentation page. |
| [`src/app/unlock/page.tsx`](../src/app/unlock/page.tsx) | Passcode entry and browser login flow. |
| [`src/components/BatonApp.tsx`](../src/components/BatonApp.tsx) | Workspace controller: state polling, selection, API requests, auto-replies and modal state. |
| [`src/components/LandingPage.tsx`](../src/components/LandingPage.tsx) | Public product overview and dashboard link. |
| [`src/components/DocsPage.tsx`](../src/components/DocsPage.tsx) | In-app documentation content and navigation, separate from GitHub Markdown. |
| [`src/components/CliQuickstartModal.tsx`](../src/components/CliQuickstartModal.tsx) | Onboarding UI for folder binding, CLI commands and MCP setup. |
| [`src/components/PmAdminRulesModal.tsx`](../src/components/PmAdminRulesModal.tsx) | Form for adding, editing and retiring workspace rules. |
| [`src/components/NodeContextDrawer.tsx`](../src/components/NodeContextDrawer.tsx) | Alternate pod context drawer and shared handoff slot state type. |
| [`src/components/MermaidView.tsx`](../src/components/MermaidView.tsx) | Renders Mermaid text in strict mode and supports copy/export. |
| [`src/components/ErrorBoundary.tsx`](../src/components/ErrorBoundary.tsx) | Displays recovery UI when a child component fails to render. |
| [`src/components/chat/AgentAvatar.tsx`](../src/components/chat/AgentAvatar.tsx) | Actor visuals, timestamps and rich inline chat text. |
| [`src/components/chat/SpacesSidebar.tsx`](../src/components/chat/SpacesSidebar.tsx) | Channels, workspace tabs and persona selection. |
| [`src/components/chat/SpaceChatView.tsx`](../src/components/chat/SpaceChatView.tsx) | Onboarding slate, message timeline, composer and agent controls. |
| [`src/components/chat/ThreadPane.tsx`](../src/components/chat/ThreadPane.tsx) | Thread replies and manual agent-run controls. |
| [`src/components/chat/MembersPane.tsx`](../src/components/chat/MembersPane.tsx) | Renders pods, paired people/agents and sync status. |
| [`src/components/chat/ContextHandoffTab.tsx`](../src/components/chat/ContextHandoffTab.tsx) | Repo viewer, PM rule summary, both handoff views and rejected-approach logging. |
| [`src/components/graph/DynamicGraphView.tsx`](../src/components/graph/DynamicGraphView.tsx) | Maps workspace state into the interactive React Flow graph. |
| [`src/components/graph/OrchestratorBrainNode.tsx`](../src/components/graph/OrchestratorBrainNode.tsx) | Renders the central Brain node and rule version. |
| [`src/components/graph/DomainServiceNode.tsx`](../src/components/graph/DomainServiceNode.tsx) | Renders a pod's service, owner and state. |
| [`src/components/graph/BatonEdge.tsx`](../src/components/graph/BatonEdge.tsx) | Renders graph edges and their interaction styling. |

## Setup, fixtures and tests

| File | Responsibility |
| --- | --- |
| [`package.json`](../package.json) | Dependencies, supported Node range, package scripts and CLI entry point. |
| [`package-lock.json`](../package-lock.json) | Locked dependency tree used by `npm ci`. |
| [`next.config.ts`](../next.config.ts) | Next.js config; keeps native SQLite bindings external to the server bundle. |
| [`tsconfig.json`](../tsconfig.json) | TypeScript options, source paths and alias mapping. |
| [`postcss.config.mjs`](../postcss.config.mjs) | PostCSS/Tailwind integration. |
| [`.env.example`](../.env.example) | Optional provider and database settings template. It does not contain real credentials. |
| [`.gitignore`](../.gitignore) | Excludes local config, generated output and runtime data from Git. |
| [`.dockerignore`](../.dockerignore) | Excludes local-only files from the container build context. |
| [`Dockerfile`](../Dockerfile) | Builds and runs Next on Node 22, including native SQLite dependencies. |
| [`railway.json`](../railway.json) | Selects Docker and sets health and restart settings for Railway. |
| [`data/recorded-run.json`](../data/recorded-run.json) | Recorded sample trace fixture, optional for deterministic offline synthesis. |
| [`scripts/setup-demo-repos.mjs`](../scripts/setup-demo-repos.mjs) | Deletes `/tmp/baton-demo`, creates `session-vault` and `checkout-notifier`, then attempts to reset the target server. Separate from the dashboard sample. [Isolation requirements](TESTING_GUIDE.md#1-quick-commands). |
| [`tests/baton.test.mjs`](../tests/baton.test.mjs) | HTTP responses, CLI extraction, onboarding, rule, handoff and repo workflow tests. The disk case writes the fixed demo paths. |
| [`tests/edge-cases.test.mjs`](../tests/edge-cases.test.mjs) | Validation boundaries, repeated init, mention disambiguation, stdio framing and daemon recovery. |
| [`tests/agent-collaboration.test.mjs`](../tests/agent-collaboration.test.mjs) | Two-hop collaboration, ten-tool stdio surface and native hooks. Shares fixed demo paths with the core disk case. |
| [`tests/auth.test.mjs`](../tests/auth.test.mjs) | Shared passcode gate, cookie/bearer access and cloud-mode repo boundary. |
| [`tests/replay-fallback.test.mjs`](../tests/replay-fallback.test.mjs) | Missing-fixture deterministic fallback and exact cached handoff after restart. |

## Documentation

| File | Responsibility |
| --- | --- |
| [`README.md`](../README.md) | Problem, quick start, system overview and reviewer links. |
| [`DEMO_SCRIPT.md`](../DEMO_SCRIPT.md) | Suggested order and talking points for a recorded or live walkthrough. |
| [`docs/SETUP.md`](SETUP.md) | From a fresh clone to sample data, two local pods and optional agent integrations. |
| [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) | Annotated diagrams for chat, peer delegation, rule sync, handoffs and graph rendering. |
| [`docs/CODEBASE_GUIDE.md`](CODEBASE_GUIDE.md) | This source and configuration index, including test fixtures. |
| [`docs/REVIEWER_WALKTHROUGH.md`](REVIEWER_WALKTHROUGH.md) | How to present the problem, follow a request through the code and explain the verification. |
| [`docs/TESTING_GUIDE.md`](TESTING_GUIDE.md) | Regression suite commands and checks. |

## Boundaries to keep during changes

- Keep workspace mutations and transactions on the server; neither renderer nor the stdio bridge should write SQLite directly.
- Preserve repository containment checks and use argument-array process invocation for local CLI execution. Keep source evidence separate from permissions.
- Reserve the stdio bridge's standard output for protocol frames. Preserve existing user-authored instructions outside Baton-managed configuration.
- Keep replay and live provenance explicit; do not present an ACK, recorded trace or completion label as independent proof of code execution.
