# Baton

**Pick up another developer’s work without reconstructing the entire conversation.** Baton keeps a team’s open questions, agreements, rejected approaches and assigned work in one workspace. From that state it produces a short brief for a person and a Markdown handoff for their coding agent.

[Try it](#run-the-sample) · [Follow one question](docs/REVIEWER_WALKTHROUGH.md) · [See the architecture](docs/ARCHITECTURE.md) · [Find the code](docs/CODEBASE_GUIDE.md) · [All guides](docs/README.md)

For an offline walkthrough, download [the interactive guide](docs/Baton-guide.html) and open it in a browser. It includes the diagrams, sample screenshot and linked source files for this revision.

## Start with the problem

Telemetry is about to ingest a document update. Auth calls the region `tenant_region` in a token. Does the event use the same name? Will the revision arrive as a string or an integer? The engineer who was working on this just handed over.

Baton puts the unanswered question in front of the next owner. They can inspect the producer’s schema, reply once, and give their agent the answer alongside the files it owns and the approaches the team already rejected.

## Run the sample

Use **Node.js 22** and npm on macOS or Linux. Start in the checkout root. If you received a source archive, extract it first. For GitHub access, clone `https://github.com/iians0n/ansonng-tiktok.git` and check out the revision you want to evaluate.

```sh
npm ci
npm run demo
```

Open the **URL printed in the terminal**. Its port changes on each run. The command builds the app, starts a loopback server and opens a temporary SQLite workspace with five sample pods. The URL goes directly to **Realtime Sync Engine → Context & Handoff**. No API key, agent installation, repository connection or manual reset is needed. Press **Ctrl+C** to stop and discard the sample. Installation can require network access. Sample answers use local data.

1. Find **Needs your answer**. Open **View sample schema evidence** and check the [sample contract](data/doc.synced.v2.schema.json).
2. Reply once, for example “In the sample producer schema, `tenantRegion` is a top-level string and `revisionNum` is an integer.” Click **Reply to question**.
3. Switch to **Agent Context Payload**. The answer should appear in recent Q&A. The immediate task should no longer ask you to resolve it. Download the Markdown to inspect what the next agent gets.

![The Sync Engine question, sample producer schema and reply controls in the Baton dashboard](docs/sample.png)

**What this proves.** The example exercises real routing, persistence and handoff code. The repositories, people’s dialogue and producer schema are examples. The sample does not run five external agents, verify deployed code or execute the consumer’s tests. For a real folder, follow [persistent setup](docs/SETUP.md) and review the [planned file changes](docs/CLI.md) first.

## How it fits together

A **pod** pairs an owner and coding agent with a service or repository. A **Space** holds conversation. A **peer question** has one recipient and one recorded answer. A **task** has an assignee and a lifecycle. Asking about a task leaves its status alone. A generated report still needs review.

```mermaid
flowchart LR
  UI[Dashboard] --> HTTP[Next.js routes]
  CLI[Terminal] --> HTTP
  Agent[Coding agent] --> MCP[Local MCP adapter]
  MCP --> HTTP
  HTTP <--> DB[(SQLite workspace)]
  DB --> Read[One handoff snapshot]
  Read --> Human[Human brief]
  Read --> Markdown[Agent Markdown]
```

The handoff compiler uses the same state for both outputs. Rules, task IDs, pending questions and file boundaries come from the database. Optional live mode can summarize the goal. Git remains the source for code changes. See [design decisions and limits](docs/ARCHITECTURE.md) for why the app uses a single SQLite workspace, conditional polling and revisioned handoffs.

## Choose how far to go

| What you want to do | Start here |
| --- | --- |
| Present a short demo | [Three-minute script](DEMO_SCRIPT.md) |
| Understand the terms and the before/after | [Reviewer walkthrough](docs/REVIEWER_WALKTHROUGH.md) |
| See each read, write and cache decision | [Architecture](docs/ARCHITECTURE.md) → [request trace](docs/TRACE.md) |
| Run a lasting workspace or diagnose startup | [Setup and operation](docs/SETUP.md) |
| Connect one repo, configure hooks, or call a tool | [CLI and MCP](docs/CLI.md) |
| Inspect payloads and failure responses | [HTTP reference](docs/API.md) |
| Change the implementation | [Source map](docs/CODEBASE_GUIDE.md) → [test guide](docs/TESTING_GUIDE.md) |

## Verify a checkout

```sh
npm run typecheck
npm test
```

`npm test` builds the production app and starts private servers for the regression suites. For the browser test, run `npx playwright install chromium` once and then `npm run test:browser` after a build. Stop the demo before rebuilding in the same checkout. See the [test guide](docs/TESTING_GUIDE.md) for smaller suites, CI and what still needs manual verification.
