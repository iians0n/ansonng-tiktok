# 5 · Where the behavior lives

[All guides](README.md) · [Previous · request trace](TRACE.md) → **Source map** → [Verification](TESTING_GUIDE.md)

For a source-grounded explanation of why these responsibilities are separated, see [Design decisions](DESIGN_DECISIONS.md).

## Read one feature first

Start with **“Where did the open question go?”** Keep [the sample trace](TRACE.md) beside you. Open these files in order.

1. [types.ts](../src/lib/types.ts) defines `DomainNode`, `PeerMessage`, `AgentTask`, `HandoffPackage` and `WorkspaceStateResponse`. Notice that chat messages and peer questions have different IDs.
2. [seed.ts](../src/lib/seed.ts) creates the five example pods. Find `msg-seed-2` and `sync-engine`. Compare the question with [the sample event schema](../data/doc.synced.v2.schema.json).
3. [BatonApp.tsx](../src/components/BatonApp.tsx) coordinates the active Space, selected pod, launch URL, polling, requests and refreshes. Find `handleReplyPeerQuestion`.
4. [ContextHandoffTab.tsx](../src/components/chat/ContextHandoffTab.tsx) renders the question card, assignment reports, file preview, brief and export. The reply draft is indexed by question ID.
5. [The direct reply route](../src/app/api/messages/%5Bid%5D/reply/route.ts) changes the peer message. [db.ts](../src/lib/db.ts) contains the actual SQL and transaction boundary.
6. [The handoff route](../src/app/api/handoff/route.ts) reads [handoff-inputs.ts](../src/lib/handoff-inputs.ts) and calls `compileHandoffPackage` in [llm.ts](../src/lib/llm.ts). Follow the open-question filter, task ordering, human brief and Markdown formatter.
7. [handoff.test.mjs](../tests/handoff.test.mjs) checks the HTTP behavior. [browser.e2e.mjs](../tests/browser.e2e.mjs) follows the visible actions and inspects the actual download.

## Application map

| Area | Entry point | Responsibilities |
| --- | --- | --- |
| Navigation | [Home](../src/app/page.tsx), [dashboard](../src/app/dashboard/page.tsx), [docs](../src/app/docs/page.tsx), [unlock](../src/app/unlock/page.tsx) | Public pages and dashboard entry. Legacy `/?node=…` redirects to the dashboard. |
| Access | [middleware](../src/middleware.ts), [auth helpers](../src/lib/auth.ts) | Protect the dashboard and API when a passcode is configured. Public liveness and sign-in are exceptions. |
| App frame | [layout](../src/app/layout.tsx), [CSS](../src/app/globals.css), [error boundary](../src/components/ErrorBoundary.tsx) | Global presentation and render failure recovery. |
| Getting started | [LandingPage](../src/components/LandingPage.tsx), [DocsPage](../src/components/DocsPage.tsx), [CliQuickstartModal](../src/components/CliQuickstartModal.tsx) | Product overview, in-app walkthrough, connection preview and client setup. |
| Messages | [SpaceChatView](../src/components/chat/SpaceChatView.tsx), [ThreadPane](../src/components/chat/ThreadPane.tsx), [AgentAvatar](../src/components/chat/AgentAvatar.tsx) | Drafts, mention menu, replies, identity and rendered chat content. |
| Navigation panes | [SpacesSidebar](../src/components/chat/SpacesSidebar.tsx), [MembersPane](../src/components/chat/MembersPane.tsx) | Change channels, select people and insert unique destinations. |
| Decision support | [Rules modal](../src/components/PmAdminRulesModal.tsx), [handoff slot type](../src/components/handoff-types.ts) | Edit constraints and represent loading, success or failure of a handoff. |
| Dependency view | [DynamicGraphView](../src/components/graph/DynamicGraphView.tsx), [graph renderers](../src/components/graph), [MermaidView](../src/components/MermaidView.tsx), [graph derivation](../src/lib/mermaid.ts) | A visual projection of dependencies and message relationships. Graph edges are derived. |
| HTTP | [Route tree](../src/app/api), [endpoint catalog](API.md) | Parse requests, check IDs, call services and write related records atomically where possible. |
| Routing and actions | [pod-routing.ts](../src/lib/pod-routing.ts), [agent-runtime.ts](../src/lib/agent-runtime.ts) | Resolve mentions to ordered IDs. Run bounded agent turns, tool handlers, drafts and reports. |
| Repository integration | [repo-reader.ts](../src/lib/repo-reader.ts), [repo-identity.ts](../src/lib/repo-identity.ts), [demo-root.ts](../src/lib/demo-root.ts) | Read a visible checkout, derive identity, constrain example-folder access and plan managed files. |
| Local clients | [baton.mjs](../cli/baton.mjs), [MCP adapter](../cli/baton-mcp.mjs), [tool schemas](../cli/tools.json) | Scan, sync, install, poll and translate stdio calls to HTTP. See [CLI details](CLI.md). |
| Launchers | [demo entry](../scripts/demo.mjs), [workspace helper](../scripts/workspace.mjs), [server](../scripts/serve.mjs) | Start a production app on a private port with an independent DB and environment. |

## Change a feature without losing its meaning

### Add a handoff field

First decide where the original fact lives. Put a new fact on an appropriate domain type and store it in [db.ts](../src/lib/db.ts). Add an additive migration when existing DBs need a column. Include a representative value in the sample. Read the fact in `getHandoffInputs`. If it lives outside the current input tables, include its mutations in the revision strategy. Project it into the correct output and UI. Check both an initial compile and an unforced compile after editing it.

### Add an external MCP tool

Add its description and input schema to [tools.json](../cli/tools.json). Implement the corresponding branch in [the adapter](../cli/baton-mcp.mjs). Validate again in the HTTP handler because API calls can bypass the client. Keep stdout reserved for protocol frames. Add a stdio test, update the [required-argument table](CLI.md#mcp-tools) and run the documentation checks. Expose an internal planner tool only if an automatic turn should be allowed to perform that action.

### Change task lifecycle or question handling

Start with [task creation](../src/app/api/tasks/route.ts), [task updates](../src/app/api/tasks/%5Bid%5D/update/route.ts), [agent responses](../src/app/api/spaces/agent-respond/route.ts) and [direct replies](../src/app/api/messages/%5Bid%5D/reply/route.ts). Keep suggested text separate from an accepted answer. Check that a status inquiry, wrong pod, stale acceptance, duplicate submit and partial provider failure leave unrelated work alone. Exercise the local bridge as well as the browser.

### Change the onboarding flow

The browser and standalone CLI reach different installation code. Compare `planLocalRepoFiles` and `wireLocalRepoMcpAndSkill` in the server reader with the CLI’s `--plan` and `--no-agent-files` behavior. The CLI supports extra hooks. Compare planned paths to actual writes in a disposable folder. Exercise malformed settings, repeat setup and two paths with the same basename.

## Where complexity remains

The HTTP routes and in-process planner still have separate implementations of several mutations. Extracting shared domain operations would make transition checks easier to maintain. The standalone CLI and server intentionally have different file installers. Their overlapping behavior needs parity tests. Some historical names remain for compatibility, including `real_repos` for the five-pod seed and `replay` for local synthesis. [The guide index](README.md) defines the rest of the vocabulary.
