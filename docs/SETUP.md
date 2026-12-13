# Setup and operation

[All guides](README.md) · [Three-minute demo](../DEMO_SCRIPT.md) · [CLI and MCP](CLI.md) · [Test guide](TESTING_GUIDE.md)

The shared passcode, local execution and checkout visibility limits are explained in [Design decisions](DESIGN_DECISIONS.md).

## Easiest path · open team chat

Start the app, open `/team`, enter a name and team, and chat. The team page keeps the conversation in the shared database and shows member activity. No repository folder or model key is needed. To connect an MCP client, copy the `/api/mcp` URL from the page and add it as a remote Streamable HTTP MCP server; the quick [team guide](TEAM.md) has a first-message prompt and the available team tools. A server passcode, when enabled, belongs in the client's Authorization header settings. Keep it out of the endpoint URL and project files.

## Choose a workspace

| Goal | Command | Data lifetime |
| --- | --- | --- |
| Try team chat and the five-pod example | `npm run demo` | Separate temporary databases for the room and dashboard. Type `/quit` to stop and discard both. |
| Try only the five-pod dashboard | `npm run demo -- --dashboard` | One temporary sample database. Stop with Ctrl+C. |
| Connect two disposable folders | `npm run lab -- weather` or `npm run lab -- amulet` | Empty temporary DB and copies of the [example services](../examples/README.md). Follow the [field tests](FIELD_TESTS.md) before stopping the lab. |
| Develop the app | `npm run dev` | Persistent local database. A new one starts with no registered pods. |
| Run a production build locally | `npm run build` then `npm start` | Same persistent DB as development unless overridden. |
| Verify the checkout | `npm test` | Builds once. Each integration suite gets a private database and port. |

The regular development server, production build and test suites share the checkout’s `.next` build directory. Use separate checkouts for simultaneous regular builds.

## Install from a checkout

Use **Node.js 22.13 or later** and npm. Git is needed to clone the checkout. The scripts and examples target macOS or Linux with Bash or Zsh. The repository includes `.nvmrc` for nvm users. The isolated demo handles dependency installation. For the other paths, install dependencies first.

```sh
node --version
npm --version
npm ci
```

The first install may download packages and a native SQLite binding. If no prebuilt binding is available, compiling it requires a C++ toolchain, Python and make. Re-run `npm ci` after switching Node versions.

### Path A · Evaluate without configuring anything

```sh
npm run demo
```

Type a message at the Implementer prompt, then type `/switch` to read it as Reviewer. Open the printed `/team` URL to see the same room in a browser. The printed dashboard URL ending in `/dashboard?node=sync-engine` opens the five-service example. Both servers use the same app build. Each has a separate loopback port and temporary SQLite database. Terminal notes stay in the team room, and the dashboard keeps its own sample history. The demo uses local synthesis and requires no model provider or repository onboarding.

Follow the [reviewer walkthrough](REVIEWER_WALKTHROUGH.md). Stop with `/quit` or Ctrl+C. Starting again gives you a fresh workspace. `npm run demo:setup` is a compatibility alias.

### Path B · Keep your changes

```sh
npm run dev
```

Open [team chat](http://127.0.0.1:3000/team) to start a shared conversation, or open [the dashboard](http://127.0.0.1:3000/dashboard) for the orchestration view. A new database has no registered pods. The public [guide](http://127.0.0.1:3000/docs) explains the first steps. In another terminal, check liveness with `curl -fsS http://127.0.0.1:3000/api/health`. This tests HTTP availability. Read `/api/state` to also exercise SQLite.

**Loading sample data in this workspace replaces its records.** The dashboard asks for confirmation. The isolated demo is preferable when you want to keep existing work intact. Reset does not undo changes made to connected repositories.

### Path C · Connect a folder

Start with a small disposable example. The web and CLI flows have different file effects.

| Entry point | Inspect first | After approval |
| --- | --- | --- |
| Dashboard connection dialog | Enter an absolute server-visible path, preview planned files, check the owner and agent. | Registers a pod and installs the eight paths below. A later rescan updates metadata without reinstalling files. |
| Local CLI | `init --dry-run` shows the snapshot. `init --plan` lists paths. | Sends a snapshot, registers the pod and writes context. Full installation can also configure native hooks and client settings. |
| CLI with `--no-agent-files` | Same preview, include the same flag for the plan. | Writes the three `.baton` files only. |
| Two example folders | Use the example action in the connection dialog on a persistent server. | Creates Session Vault and Realtime Notifier under a private temporary root and registers both. These are illustrative folders. |

Web installation manages `.baton/state.json`, `.baton/CURRENT_CONTEXT.md`, `.baton/SKILL.md`, `.mcp.json`, `.cursor/mcp.json`, `CLAUDE.md`, `AGENTS.md` and `.cursor/rules/baton.mdc`. The CLI’s extra settings and hooks are listed in the [CLI reference](CLI.md). Review the snapshot before sending it. It can contain paths, selected documentation, comments, recent commits and manifest text.

A canonical path lets the server recognize a repeat registration. Two folders can share a basename and still receive distinct IDs. A moved folder or a remote path can have different identity semantics. Use the returned pod ID and inspect the registered workspace before retrying.

## Configuration

The demo needs none of these settings. For a persistent server, copy only the settings you need from [the example](../.env.example) into an untracked `.env.local` or configure the process environment. Restart the server after changes. Export CLI variables in the terminal running the CLI. Its Node process does not load Next’s environment file.

| Setting | Scope and default |
| --- | --- |
| `BATON_DB_PATH` | Server. Defaults to `data/baton.db` in the working directory. Use a writable absolute path for a durable volume. |
| `BATON_ACCESS_TOKEN` | Server. Optional shared workspace passcode. Without it the workspace is open to clients that can reach the server. |
| `BATON_CLOUD_MODE=1` | Server. Disables arbitrary server-folder connections and local CLI execution, and limits server disk lookup to example folders. It does not add user accounts. |
| `BATON_LLM_PROVIDER` | Server. `openai`, `gemini` or `anthropic`. When omitted, keys are considered in that order. An explicit selection needs its own key. |
| `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` | Server. Optional. Configure only providers you intend to use. |
| `OPENAI_MODEL`, `GEMINI_MODEL`, `ANTHROPIC_MODEL` | Server. Optional model override. Check the selected status in the dashboard. |
| `BATON_URL` | CLI or MCP adapter. Defaults to `http://localhost:3000`. Use the actual server origin. |
| `BATON_TOKEN` | CLI or MCP client environment. Supply the workspace passcode privately. The installer does not embed it in a project. |
| `BATON_DEMO_MODE`, `BATON_DEMO_ROOT`, `BATON_FAST_REPLAY` | Internal launcher and tests. Setting the demo flag alone does not create an isolated process or temporary DB. |

The dashboard starts with local synthesis. Selecting a live provider can transmit project information outside your machine. CLI onboarding in auto mode can also use a configured key. Use `--mode replay` for local synthesis. Explicit `--live-cli` can run an installed agent on the **server** with its existing permissions. Review the selected folder and tool before enabling it.

## Persistence and recovery

- Keep the database on durable storage for one server instance. The supplied [Dockerfile](../Dockerfile) sets cloud mode and serves port 3000 by default. Mount persistent storage at `/app/data`, or point `BATON_DB_PATH` at a mounted path. Set a passcode before sharing a deployment. The app assumes a trusted team.
- Stop writes before copying a database, or use SQLite’s online backup facility. A live WAL database can contain recent writes in sidecar files. Check a restored copy under a separate `BATON_DB_PATH` before relying on it.
- To disconnect installed files, compare the checkout with the preview and inspect `git status --short` and `git diff`. Remove only Baton-managed entries and blocks, preserving pre-existing settings. There is no automatic uninstall. Resetting the server is a separate action.
- A normal stop cleans up the isolated demo. A crash can leave a temporary folder. The next launch uses a different folder. A persistent server’s temporary two-folder examples may need to be recreated after a restart.

## Diagnose by symptom

| Symptom | Check next |
| --- | --- |
| SQLite binding or module version error | Select Node 22, reinstall with `npm ci` and rebuild. |
| Missing production build | Run `npm run build` before starting a production server or an individual regression suite. The isolated demo handles its own build. |
| Port in use | Use the demo’s printed port or supply `--port 3001` to Next and set `BATON_URL` accordingly. |
| Empty dashboard | The persistent workspace starts empty. Check which origin and DB you opened. |
| `401` or unlock page | Sign in through the browser, or set the passcode in the environment of the actual CLI/MCP process. |
| `403` on folder connection | Sample or cloud mode restricts local folders. Use a local persistent server for server-side folder access. |
| `409` on a reply, task or handoff | Refresh and check current state. The question may be answered, the report may have changed, or the compiled snapshot may be stale. |
| Agent appears idle | Use a unique `@pod-id`. Check whether there is already a reply, pending suggestion or progress report. Inspect the tool trace before retrying. |
| Missing file preview | A listed path may be sample metadata. Confirm the server can read the actual connected checkout. |

Next, either [connect team chat to an MCP client](TEAM.md) or [connect a disposable repository and inspect the workspace tool catalog](CLI.md).
