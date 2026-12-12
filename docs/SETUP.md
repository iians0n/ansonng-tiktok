# Set up Baton step by step

Start with [A: the sample](#a-run-the-offline-reviewer-demo). Stop there for the [three-minute demo](../DEMO_SCRIPT.md). [B: local folders](#b-connect-two-disposable-repo-folders) writes files; [C: real clients](#c-connect-an-actual-agent-if-you-want-a-live-run) is optional.

## A. Run the offline reviewer demo

### 1. Clone and install

Use Git, npm and Bash or Zsh. The [package](../package.json) declares Node.js 20 or newer. Node 22 matches the [container](../Dockerfile). Installation needs network access unless your npm cache is complete. The walkthrough itself needs neither a provider key nor a coding agent.

```sh
git clone https://github.com/iians0n/ansonng-tiktok.git
cd ansonng-tiktok
node --version
npm ci
```

If GitHub says **Repository not found**, check that your authenticated account has access to the private repository. If the native SQLite binding fails to install, try Node 22 and reinstall from the lockfile. A missing prebuilt binary can require Python, Make and a C++ compiler.

### 2. Launch an isolated workspace

Use a fresh clone, without credential-bearing `.env*` files. Next.js can load these even after you clear shell variables. With a provider configured, the dashboard can select **Live API** on its first load. Leave **Local CLI** off.

```sh
(
  unset OPENAI_API_KEY GEMINI_API_KEY ANTHROPIC_API_KEY BATON_ACCESS_TOKEN
  export BATON_DB_PATH="$(mktemp -d)/baton.db"
  npm run build && npm start -- --hostname 127.0.0.1 --port 3000
)
```

Leave that terminal open. Visit the [dashboard](http://127.0.0.1:3000/dashboard) or run `curl -fsS http://127.0.0.1:3000/api/health` from a second terminal. Expect `"ok":true` and `"service":"baton"`. Use the same port everywhere if you change it. A health check only tells you the server responds.

### 3. Try the core workflow

> **Protect existing work.** The sample and reset buttons replace the active database contents. Only use the new workspace above. Skip **Try with 2 Real Local Repos**, which writes under `/tmp/baton-demo` independently of the database. The separate `demo:setup` script deletes that directory and attempts a workspace reset. Neither is needed here.

1. In **General**, click **Load 5-Pod Sample**. Expect **Core & Auth** and five pods. The API calls this seed profile `real_repos`, but these are sample records, not five folders on disk.
2. Open **Context & Handoff** and choose **Realtime Sync Engine**. The **Local Synthesis** handoff compiles automatically. If you use **Members**, click the sparkle icon next to the pod. Clicking an agent's name inserts a mention instead.
3. Find Telemetry's `doc.synced.v2` question under **Immediate Next Step**. Switch to **Agent Context Payload** and find `services/sync/src/events/doc-publisher.ts`. The download icon saves the Markdown. **Recompile** requests a fresh package.
4. Use **Parallel Pods Graph** or **Mermaid Architecture** on the far-left rail to see the [same relationships in two views](ARCHITECTURE.md#4-how-the-diagrams-are-built). To see a new task cross pods, [try the delegation prompt](REVIEWER_WALKTHROUGH.md#start-with-the-offline-path).

Stop with Ctrl+C. Restarting the entire block makes a **new** database. It does not delete the previous temporary directory.

## B. Connect two disposable repo folders

For an empty workspace, restart the block in A, skip loading the sample and leave the server running. In another shell, enter the Baton checkout. Use fresh folders, not a working repository. These examples use the CLI from this checkout, without a global install.

### Preview before sending anything

```sh
unset BATON_URL BATON_TOKEN
url=http://127.0.0.1:3000
demo_root="$(mktemp -d)"
mkdir "$demo_root/review-core" "$demo_root/review-web"
printf '# Review Core\nPublishes document events.\n' > "$demo_root/review-core/README.md"
printf '# Review Web\nConsumes document events.\n' > "$demo_root/review-web/README.md"

npm run baton -- init "$demo_root/review-core" --agent Codex --mode replay --dry-run
npm run baton -- init "$demo_root/review-web" --agent Gemini --mode replay --dry-run
```

Inspect the JSON. `--dry-run` reads the folder and prints a snapshot. It does not send it or install anything. With a real project, the snapshot can contain local paths, file excerpts, annotations, authorship information and commit history.

### Register the folders and check the result

These commands **send the snapshots** to the local server and create `.baton/` in each folder. `--no-agent-files` skips agent instructions, hooks and MCP configuration. It does **not** prevent `.baton/state.json` from storing a token if one is in use. Keep local state and generated config private.

```sh
npm run baton -- init "$demo_root/review-core" --agent Codex --mode replay --no-agent-files --url "$url"
npm run baton -- init "$demo_root/review-web" --agent Gemini --mode replay --no-agent-files --url "$url"
npm run baton -- status "$demo_root/review-core" --url "$url"
npm run baton -- handoff "$demo_root/review-core" --human --mode replay --url "$url"
```

Look for **Review Core** and **Review Web** in the dashboard. `status` reads the pod's rule version and inbox. `handoff` compiles a new brief and updates the cache. **Codex** and **Gemini** are labels here. Neither command starts those clients.

## C. Connect an actual agent, if you want a live run

Choose **one** path. Disable **Auto-reply @agents** in the composer if an external client or bridge should handle mentions instead of the dashboard. Use only test data you are permitted to send to that client or provider.

| Path | How to opt in | What to check |
| --- | --- | --- |
| External MCP client | Install and sign in separately. In a disposable folder from B, repeat its `init` command without `--no-agent-files`. Review the generated instructions, hook and MCP files before allowing them to run. Open the client there and enable the integration if required. | Have the client list tools and call `baton_sync_context` with its pod ID. Compare the returned rules and inbox with the dashboard. |
| CLI bridge | Use `npm run baton -- connect "$demo_root/review-core" --url "$url" --no-agent-files --once` only if you want it to process the inbox. Omit `--once` to poll until Ctrl+C. | Even one cycle can acknowledge rules, write local context, answer questions and mark tasks complete. **Use `status` for inspection.** |
| Server-run CLI | Enable **Local CLI** for a dashboard reply, or explicitly pass `--live-cli` to the bridge. | The server needs the installed executable, sign-in and access to the bound repo. Check the actual reply path and any fallback. |
| Live API | Configure an allowed provider on the server using [the settings template](../.env.example), restart and select **Live API**. | Check the response provenance. A configured key alone does not show a successful call. |

**Mode is per request.** `init --mode replay` controls onboarding, not future replies. The bridge can omit the mode, letting the server use a configured provider. For an offline walkthrough, keep the server free of keys and the local CLI disabled. See [execution modes](ARCHITECTURE.md#execution-modes).

## Common setup problems

| Symptom | Check |
| --- | --- |
| Dashboard starts empty | Expected. Follow A for sample records or B for two new folders. |
| CLI cannot connect | Check the server URL, port and health response. For a protected workspace, use the matching `BATON_TOKEN` and keep generated files private. |
| Wrong workspace appears | Stop before resetting anything. Check the URL, server process and database path. |
| No provider configured | Use **Local Synthesis** for handoffs. |
| Repo files do not appear | The folder must exist on the server's filesystem. See [hosting boundaries](ARCHITECTURE.md#state-and-deployment). |
| No new reply | Check the target pod ID and whether the dashboard or an external client is responsible for responding. |

For automated checks, use the [testing guide](TESTING_GUIDE.md) in a separate disposable environment.
