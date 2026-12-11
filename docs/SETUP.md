# Set up Baton step by step

Choose **A** for the reviewer demo and **B** if you want to connect your own test folders. Both run locally without a model key. **C** is optional and runs a real agent client.

## A. Run the offline reviewer demo

**Before you start:** You need access to this private GitHub repository, Git and Node.js with npm. The package declares Node 20+; Node 22 is the version used in the container. The shell examples use Bash or Zsh. Commands are run from the cloned repository unless stated otherwise.

### 1. Clone and install

```sh
git clone https://github.com/iians0n/ansonng-tiktok.git
cd ansonng-tiktok
node --version
npm ci
```

If GitHub says **Repository not found**, verify that your GitHub account has access and that Git is authenticated as that account. If `npm ci` cannot install `better-sqlite3`, first try a supported LTS Node release and reinstall. Native compilation may require platform build tools when a prebuilt binary is unavailable.

### 2. Launch an isolated workspace

```sh
npm run build
BATON_DB_PATH="$(mktemp -d)/baton.db" npm start -- --hostname 127.0.0.1 --port 3000
```

Leave this terminal running and open [http://127.0.0.1:3000/dashboard](http://127.0.0.1:3000/dashboard). For a non-browser check, run `curl -fsS http://127.0.0.1:3000/api/health` in a second terminal. If the port is already in use, choose a different port and update all URLs below accordingly. The temporary path keeps the sample reset away from existing work.

### 3. Try the core workflow

1. In **# General**, select **Load 5-Pod Sample**. This replaces the disposable workspace with fixture data. You should now see several pods in **Members**.
2. Select a pod and open **Context & Handoff**. Choose **Replay** and compile a handoff. You should see a **Human Brief** and an **Agent Context Payload**.
3. Open **Graph** and **Mermaid**. Both show the workspace's pod relationships from the same state. See [why the two views exist](ARCHITECTURE.md#4-how-the-diagrams-are-built).
4. For a repeatable two-agent demo, run the [collaboration test](REVIEWER_WALKTHROUGH.md#show-the-two-pod-flow-without-live-credentials). It checks the thread and task results, not just the appearance of the UI.

## B. Connect two disposable repo folders

In a second terminal, `cd` into the Baton checkout. Keep the server running from step 2. Use a new, unseeded instance if you want to start with only these two pods.

```sh
demo_root="$(mktemp -d)"
mkdir -p "$demo_root/review-core" "$demo_root/review-web"
printf '# Review Core\nOwns the checkout response shape.\n' > "$demo_root/review-core/README.md"
printf '# Review Web\nConsumes the checkout response shape.\n' > "$demo_root/review-web/README.md"

npm run baton -- init "$demo_root/review-core" --agent Codex --mode replay --dry-run
npm run baton -- init "$demo_root/review-core" --agent Codex --mode replay
npm run baton -- init "$demo_root/review-web" --agent Gemini --mode replay
npm run baton -- status "$demo_root/review-core"
npm run baton -- connect "$demo_root/review-core" --once
```

- The first command with `--dry-run` prints the snapshot only. Check what it includes before registering a real repo.
- The other `init` commands register the two pods and create their local Baton context and client configuration. The names **Codex** and **Gemini** are labels here. This step does not install those clients or prove they ran.
- Open **Members** to see both pods. If the server is not on port 3000, pass `--url http://127.0.0.1:<port>` to the CLI commands. A running daemon with `connect` (no `--once`) polls and keeps context current. Use one terminal per repo if you want both daemons running. Stop a daemon with Ctrl+C.
- For CLI flags, `npm run baton -- --help`. Inspect generated files before committing anything. Context and config files are repo-local; the server stores shared workspace state separately.

## C. Connect an actual agent, if you want a live run

1. Install and sign in to a supported client separately. Run `init` for its disposable repo and confirm it generated the repo-local MCP and hook configuration. Some clients require opting in to project settings or restarting the session.
2. Start the client **inside that repo**. Check whether it sees the Baton tools, then ask it to run `baton_sync_context` for your pod. Verify the version/inbox returned by the tool and the sync in Baton, rather than relying on what the model says it did.
3. Ask a pod to send a peer question or delegate one clearly scoped task. Confirm the saved message or task in the dashboard. For a second real client, start it in the other repo and sync there as well.
4. If you prefer the dashboard to launch a local executable, turn on **Local CLI** for an agent reply, or use `connect --live-cli` for the CLI bridge. For **Live API** handoff compilation instead, configure an optional server-side provider in a local environment file using [`.env.example`](../.env.example). These are different flows; see [execution modes](ARCHITECTURE.md#execution-modes).

Run the regression tests from a clean shell without demo overrides such as `BATON_URL`; the test suite starts its own servers. Use test data. A remotely hosted Baton server does not gain access to files on your laptop just because a pod has a path. Do not publish local state or credentials. For remote hosting, see [state and deployment](ARCHITECTURE.md#state-and-deployment).

## Common setup problems

| Symptom | Check |
| --- | --- |
| Dashboard starts empty | That's expected. Load the sample or register a repo. |
| CLI cannot connect | Verify the server is still running, that its port matches `BATON_URL`, and that `/api/health` responds. If you set an access token, the CLI must have the corresponding `BATON_TOKEN`. |
| No provider configured | Run the offline walkthrough in Replay. Live API is optional. |
| Repo files don't show up | The path must exist on the **server's** filesystem. Check this before assuming a remote host can read a local repo. |
| Agent doesn't see Baton tools | Verify the client loaded the intended repo's MCP config; restart the client if needed. A local executable being present is not enough. |
