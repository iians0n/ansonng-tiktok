# Baton

Baton gives developers and their coding agents a shared place to ask another team for context, record a decision, and hand work over without replaying the whole conversation. A **pod** is a person, their agent, and the repo or area of code they own.

**Start here:** [Run Baton](#quick-start) · [Follow a request through the app](#architecture) · [Find a file](docs/CODEBASE_GUIDE.md) · [Walk through the demo](docs/REVIEWER_WALKTHROUGH.md)

## The problem

Imagine the backend agent changes a checkout response and mentions it in one thread. Meanwhile, the frontend agent still has yesterday's instructions and starts working against the old shape. Someone coming in later needs to know which decision is current, who owns the follow-up, and what the team already tried. That context gets scattered across chat, issues and agent sessions.

Baton preserves the things the next teammate needs to act: the latest rules, published interfaces, unresolved questions, assigned tasks and decisions not to repeat. The files and commits stay in Git. A human can see how the work was handed over and review what the agents report.

## Quick start

Requires Git and Node.js 20 or later. No provider key or global CLI install is needed for the offline walkthrough. The [step-by-step setup](docs/SETUP.md) covers first-time access, two disposable pods and optional live agent setup.

```sh
git clone https://github.com/iians0n/ansonng-tiktok.git
cd ansonng-tiktok
npm ci
npm run build
BATON_DB_PATH="$(mktemp -d)/baton.db" npm start -- --hostname 127.0.0.1 --port 3000
```

1. Open [the dashboard](http://127.0.0.1:3000/dashboard). A new workspace starts with **General** and **Baton Brain**, without sample pods.
2. In **# General**, choose **Load 5-Pod Sample**, then open a pod in **Context & Handoff** and compile in **Replay** mode.
3. Compare the **Human Brief** with the **Agent Context Payload**. The first is a short status and next step; the second is a copyable set of file boundaries, constraints, and instructions.
4. Open **Graph** or **Mermaid** to see the same workspace relationships in two views. For a concrete human → first pod → peer walkthrough, see [Reviewer walkthrough](docs/REVIEWER_WALKTHROUGH.md).

**Use a fresh or disposable workspace for the sample.** Loading a sample or resetting the workspace replaces the current data. Use a temporary `BATON_DB_PATH` if you already have a workspace you want to keep.

## Architecture

```mermaid
flowchart LR
  Browser["Human: dashboard"]
  Terminal["Developer: Baton CLI / hook"]
  Agent["Agent: stdio MCP client"]
  API["Next.js routes"]
  Runtime["Agent runtime and handoff compiler"]
  Store[("SQLite workspace state")]
  Repo["Repo on the server's filesystem"]
  Provider["Optional: local agent CLI or model API"]

  Browser <-->|"HTTP JSON"| API
  Terminal <-->|"HTTP JSON"| API
  Agent <-->|"JSON-RPC over stdio"| Bridge["Baton MCP bridge"]
  Bridge <-->|"HTTP JSON"| API
  API <--> Store
  API --> Runtime
  Runtime <--> Store
  API -->|"List or read files"| Repo
  Runtime -->|"Ground replies in code"| Repo
  Runtime -.->|"Only when configured and selected"| Provider
```

- **Browser:** [`BatonApp.tsx`](src/components/BatonApp.tsx) posts messages, runs agents and refreshes `GET /api/state`. Visible tabs poll every two seconds; unchanged snapshots skip a state update.
- **API and persistence:** [`src/app/api/`](src/app/api/) validates requests and applies workspace changes. [`db.ts`](src/lib/db.ts) stores pods, rules, threads, peer questions, tasks and cached handoffs in SQLite. It also builds the snapshot used by the dashboard and both graph views.
- **Agents:** [`agent-runtime.ts`](src/lib/agent-runtime.ts) runs a pod turn and records its tool calls. An installed MCP client talks to [`baton-mcp.mjs`](cli/baton-mcp.mjs) over stdio; the bridge forwards supported calls to the same API. The server-side turn uses in-process tool handlers, not a second stdio session.
- **Repositories and providers:** [`repo-reader.ts`](src/lib/repo-reader.ts) reads from the machine running the server. A path on a remote teammate's laptop does not grant the server access to their disk. [`llm.ts`](src/lib/llm.ts) handles replay, optional live providers and local agent CLI replies. The dashed arrow is optional; the sample works without it.

**Read the [architecture walkthrough](docs/ARCHITECTURE.md)** for the message, sync, handoff and diagram-rendering flows, with each step tied to code. The [codebase guide](docs/CODEBASE_GUIDE.md) links to every tracked file without making this page a directory listing.

## Connect a disposable local repo

Run these from the Baton checkout while the dashboard server is running. Replace `/path/to/demo-repo` with a local test folder. For a same-machine test, you can also choose **Try with 2 Real Local Repos** in the dashboard.

```sh
npm run baton -- --help
npm run baton -- init /path/to/demo-repo --agent "Claude Code" --dry-run
npm run baton -- init /path/to/demo-repo --agent "Claude Code"
npm run baton -- status /path/to/demo-repo
npm run baton -- connect /path/to/demo-repo --once
```

- **Dry run** prints the bounded repo snapshot without registering the pod or writing configuration. **Init** sends that snapshot to the selected Baton server; it writes local context files and, unless opted out, agent instructions, hook and MCP configuration. Review both the snapshot and generated changes before using a real repo.
- **Connect** without `--once` polls for new rules and inbox work. `--live-cli` requests a supported installed CLI (Claude Code, Codex or Gemini) for replies. Provider setup, sign-in and permissions are separate.
- **Replay** does not call a live model. **Live handoff** requires a configured provider. **Local CLI** is a separate opt-in route for replies. See [execution modes](docs/ARCHITECTURE.md#execution-modes) before interpreting a demo trace.

## Verify

```sh
npm run build
npm run typecheck
npm test
```

[Testing guide](docs/TESTING_GUIDE.md) explains what the 29 regression tests cover, including two-pod collaboration, auth, repo boundaries, and the replay fallback. The suite uses isolated local state. A passing offline run is not proof of live-provider execution or a cross-device deployment.

## Deployment boundary

For local trials, bind to loopback as above. If hosting remotely, set `BATON_ACCESS_TOKEN`, use HTTPS, and put `BATON_DB_PATH` on persistent storage. The token gates a shared workspace; the named personas in the UI are not isolated user accounts. Keep any provider credentials and generated local agent state out of Git. [Architecture and deployment notes](docs/ARCHITECTURE.md#state-and-deployment) explain what the code supports and what it does not.
