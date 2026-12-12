# Baton

**Hand off a coding task without making the next person reread the thread.** Baton keeps the open question, the files a team owns and the approaches it already ruled out together. A **pod** is one developer, their coding agent and the part of the codebase they own.

[Run the sample](#quick-start) · [Trace the code](#architecture) · [Three-minute demo](DEMO_SCRIPT.md) · [File index](docs/CODEBASE_GUIDE.md)

## The problem

Telemetry is about to consume a document sync event. Auth calls the region `tenant_region` in its token. Does the event use that spelling too? Is its revision a number or a string?

In Baton's sample, the **Realtime Sync Engine** team publishes a field list, but Telemetry still needs a type confirmed. A teammate taking over sees the unanswered question first. Their agent gets the same next step, the event publisher's path and the reason a previous merge strategy lost edits. Git still holds the code.

## Quick start

Use a fresh clone with no local environment files, Git, Node.js 22 with npm and a Bash or Zsh shell. You need access to this private repo. The sample needs no model key or global CLI.

```sh
git clone https://github.com/iians0n/ansonng-tiktok.git
cd ansonng-tiktok
npm ci
(
  unset OPENAI_API_KEY GEMINI_API_KEY ANTHROPIC_API_KEY BATON_ACCESS_TOKEN
  export BATON_DB_PATH="$(mktemp -d)/baton.db"
  npm run build && npm start -- --hostname 127.0.0.1 --port 3000
)
```

> **Use only the new workspace above.** Loading a sample or resetting replaces its data. Skip **Try with 2 Real Local Repos**: that separate option writes to a fixed `/tmp/baton-demo` folder. Leave **Local CLI** off.

1. Open the [dashboard](http://127.0.0.1:3000/dashboard). In **General**, choose **Load 5-Pod Sample**. The channel becomes **Core & Auth**.
2. Open **Context & Handoff** and select **Realtime Sync Engine**. With **Local Synthesis** selected, the handoff compiles automatically.
3. In **Human Brief (<30s)**, find **Immediate Next Step**. Telemetry asks: “Does `doc.synced.v2` include `tenantRegion` and integer `revisionNum`?”
4. Switch to **Agent Context Payload**. Look for `services/sync/src/events/doc-publisher.ts` and the same question. **Download Markdown** saves `baton-handoff-sync-engine-v4.md` on the unchanged sample.

The field list is a recorded contract, not a type check. The publisher path belongs to the sample project. This path uses sample data and local logic, not an external coding agent. **Recompile** after a dependency changes: the [cached handoff](docs/ARCHITECTURE.md#3-one-snapshot-two-kinds-of-handoff) can still show an old contract. Stop the server with Ctrl+C when finished.

[Setup help](docs/SETUP.md) · [Try a two-pod delegation](docs/REVIEWER_WALKTHROUGH.md#start-with-the-offline-path)

## Architecture

The dashboard, CLI and external agents all use the same HTTP API. The API owns the workspace. For the sample, the API reads SQLite, asks the compiler for both formats and stores the result.

```mermaid
flowchart TD
  Browser["Browser"] <-->|"HTTP"| API["Next.js routes"]
  Terminal["CLI or hook"] <-->|"HTTP"| API
  Agent["External agent"] <-->|"stdio"| Bridge["MCP bridge"]
  Bridge <-->|"HTTP"| API
  API <-->|"Read and write state"| Store[("SQLite workspace")]
  API <-->|"Request and package"| Handoff["Handoff compiler"]
  API -->|"Run a turn"| Runtime["Agent runtime"]
  Runtime <--> Store
  API --> Repo["Server-visible repo"]
  Runtime --> Repo
  Runtime -.-> Model["Optional model API"]
  Handoff -.-> Model
  Runtime -.-> Local["Optional local CLI"]
```

- **Read a handoff.** [The context tab](src/components/chat/ContextHandoffTab.tsx) requests a package. [The route](src/app/api/handoff/route.ts) reads workspace state, checks the cache and calls [the compiler](src/lib/llm.ts) on a miss. The route saves both formats together in [SQLite](src/lib/db.ts).
- **Delegate work.** [The dashboard](src/components/BatonApp.tsx) saves the message before requesting a reply. [The runtime](src/lib/agent-runtime.ts) can assign a task; [the response route](src/app/api/spaces/agent-respond/route.ts) can run one more round of peer replies. A completed task records a report, not a verified patch.
- **Connect an agent.** A client can launch the [Model Context Protocol (MCP) bridge](cli/baton-mcp.mjs) to use ten tools over standard input and output. The dashboard's own turns use [eight in-process tools](docs/ARCHITECTURE.md#which-tools-run-where), not a second MCP process.

[Follow the sequence diagrams](docs/ARCHITECTURE.md) · [Find every source file](docs/CODEBASE_GUIDE.md)

## Connect a disposable local repo

Preview what the [CLI](cli/baton.mjs) would send. Replace the path with a test folder. This command prints a snapshot without registering a pod or writing configuration. The output can include local paths, file excerpts and commit messages. Keep it private.

```sh
npm run baton -- init /path/to/test-folder --agent Codex --mode replay --dry-run
```

[Register two disposable folders](docs/SETUP.md#b-connect-two-disposable-repo-folders) or [connect an external agent](docs/SETUP.md#c-connect-an-actual-agent-if-you-want-a-live-run) only when you want those changes.

## Verify

After the build, run `npm run typecheck`. For regression tests, [read the isolation steps first](docs/TESTING_GUIDE.md). Two suites write to the same fixed demo folders even with different databases. Run them serially in a disposable environment, never alongside a demo.

## Deployment boundary

Keep local trials on loopback. A remote host needs HTTPS, a shared access token and persistent storage. A persona is not a user account, and a repo path does not give a remote server access to a laptop. See [state and deployment](docs/ARCHITECTURE.md#state-and-deployment).
