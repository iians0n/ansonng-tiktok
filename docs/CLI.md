# CLI and external MCP reference

[All guides](README.md) · [Setup](SETUP.md) · [HTTP contracts](API.md) · [Project overview](../README.md)

The CLI and MCP adapter are clients of the server-owned workspace; see [Design decisions](DESIGN_DECISIONS.md) for the tradeoffs and local file visibility boundary.

For a persistent team workspace without repository setup, use the dashboard’s [MCP connection](TEAM.md) (or the **Add AI Agent (1-Copy)** tab in `/dashboard`). **You do not need `baton init` when your coding agent already edits locally and pushes to Git** — connecting over `/api/mcp` gives the agent all shared chat, handoff, contract, and task tools directly. This guide below covers the **optional** repository-aware CLI (`baton init` / `baton connect`) and its ten workspace tools, useful only if you want auto-sync repo hooks, one-time metadata harvesting, or local-only file browsing.

To try the CLI without using a personal repository, start a [disposable two-terminal lab](FIELD_TESTS.md#set-up-a-disposable-workspace). Its `mcp-call` shortcut runs the [example stdio client](../examples/call-tool.mjs).

## Start a local server

Use Node.js 22 and the lockfile install from a disposable checkout. Start the development server in **Terminal 1** and leave it running:

```sh
node --version # use Node 22
npm ci
npm run dev
```

The development server listens at `http://127.0.0.1:3000` by default. Use a **second terminal** for CLI commands. If you use another port or host, pass the same URL with `--url` or set `BATON_URL` in that terminal.

## Preview before onboarding

Use a disposable example directory whose contents are safe to scan. Do not point the CLI at a personal repository or directory containing private files for this walkthrough. Run these commands in Terminal 2 from the Baton checkout; replace the placeholder with an absolute path to your disposable example:

```sh
repo=/absolute/path/to/example
node ./cli/baton.mjs init "$repo" --url http://127.0.0.1:3000 --dry-run
node ./cli/baton.mjs init "$repo" --url http://127.0.0.1:3000 --plan
```

`--dry-run` reads the directory and prints the harvested snapshot locally. It does not contact the server or write files. Review the output because snapshots can include file paths, excerpts from documentation/manifests, intent comments, Git authors and commit messages.

`--plan` reports relative paths the installer may manage. It does not contact the server or write files. It is a path preview; it does not show a content diff or guarantee every file will change. Review the paths, then run setup only against the disposable repository:

```sh
node ./cli/baton.mjs init "$repo" --url http://127.0.0.1:3000 --mode replay --no-agent-files
```

This registers the pod and writes `.baton/CURRENT_CONTEXT.md`, `.baton/SKILL.md`, and `.baton/state.json`. It skips agent MCP settings, hooks and instruction files. The preference is stored in `.baton/state.json`. A plain `connect` respects it on later rule changes and automatic re-registration. Run `init` again without the flag to opt back in. Omit `--no-agent-files` only when you intend to configure that disposable repository's clients. Setup sends the harvested snapshot to `/api/onboard`; don't use it for private material you are not permitted to send to the server.

## CLI commands

| Command | Behavior |
| --- | --- |
| `baton init [repo]` / `baton join [repo]` | Scan, send an onboarding snapshot, fetch context and write Baton files. Without a path, uses the current directory. |
| `baton init [repo] --dry-run` | Print harvested snapshot only; no network or writes. |
| `baton init [repo] --plan` (`--preview`) | Print planned relative paths only; no network or writes. |
| `baton connect [repo] --once` | Run one sync and inbox-processing cycle. It can acknowledge rules, install updated context and reply to mentions, draft answers to peer questions and record progress reports. For a read-only preview, use `init --plan`. |
| `baton connect [repo]` | In a terminal, start the interactive local-agent bridge. Incoming work waits for approval. In a non-interactive shell, use `--interactive` to show the prompt. |
| `baton status [repo]` | Read pod status, rule version and inbox. |
| `baton handoff [nodeId]` | Compile a handoff. `--human` selects the human brief; `--agent` selects Markdown agent payload; `--copy` copies; `--write` writes a file. `--mode replay|live` controls compilation mode. |
| `baton dead-end "approach" --reason "evidence"` | Record a rejected approach for the selected pod. |
| `baton mcp-config` | Print external-client JSON for this checkout's MCP server. |
| `baton mcp` | Launch the stdio MCP server directly. |
| `baton hook [--event name]` | Run the installed client hook and print hook context JSON. Usually invoked by agent hooks. |

Options supported by the CLI include:

- `--url <url>`: Baton server origin; default is `BATON_URL` or `http://127.0.0.1:3000`.
- `--token <passcode>`: passcode for this CLI request. `BATON_TOKEN` is the environment alternative.
- `--node <id>`: override detected pod ID.
- `--owner <name>` and `--agent <name>`: set onboarding labels. Under `handoff`, `--agent` selects agent payload output.
- `--mode auto|replay|live`, `--live`, `--replay`: select request mode. Onboarding defaults to `auto`; a CLI bridge response explicitly uses `replay` unless `--live`/`--mode live` is supplied.
- `--live-cli`: request the server's local CLI runner for bridge replies. See the local-runner requirement below.
- `--once`: one bridge cycle; `--interval <ms>` changes repeat polling interval (minimum 500 ms).
- `--agent <name>` with `connect`: choose the initial local CLI for this terminal only, such as `--agent codex`. It does not change the connected pod’s shared agent label. Type `/codex`, `/gemini` or `/claude` to switch during the session.
- `--interactive`: show the interactive prompt when stdin is piped. `--auto` and `--once` keep their unattended behavior.
- `--no-agent-files`: skip editor configuration during `init` or `connect`. Baton still writes `.baton` files. Skipping does not remove integrations that already exist.
- `--event <name>`: choose lifecycle event for a hook invocation.

## Interactive agent switching

Run `baton connect . --agent codex` from each connected repository to use two Codex sessions at once. Each bridge starts its local CLI in the current repository and reads the same Baton workspace. Each terminal tracks its own selected provider.

At the prompt, use `/agents` to list installed CLIs, `/codex` or `/gemini` to switch, and `/auth status` to check authentication. `/auth codex` starts Codex sign-in. `/auth gemini` opens Gemini’s authentication screen. When you finish, type `/quit` inside Gemini to return to Baton. `/auth` uses the selected provider. The provider receives the terminal while its sign-in screen is open, then Baton resumes in the same session. Do not enter a provider key into a Baton prompt.

Regular text runs as a prompt against the selected local CLI. Baton does not automatically post the turn to General. The agent can still use configured tools such as MCP. Use `/say <message>` to post a team note or `/brain <question>` to ask Baton Brain. Incoming tasks and questions appear in the queue and remain idle until approved. Type `yes` to run one item with the selected CLI or `skip` to dismiss it for this session. Finish with `/quit`. The selected CLI needs to be installed and signed in on that computer.

## Files created or updated

With the default `init` integration enabled, the CLI writes or updates:

- `.baton/CURRENT_CONTEXT.md`, `.baton/SKILL.md`, `.baton/state.json`
- `.mcp.json` and `.cursor/mcp.json`
- `.codex/hooks.json`, `.claude/settings.json`, `.gemini/settings.json`
- `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursor/rules/baton.mdc`

The CLI validates existing JSON integration files before onboarding. Malformed JSON stops setup before network registration. JSON outputs are atomically replaced. The MCP and hook upsert code preserves unrelated top-level config and non-Baton entries it recognizes; it replaces the Baton-owned entry and hook entries. This is not a general-purpose backup or rollback facility. Review your disposable repo's diff before using the pattern on work you care about.

The API's `POST /api/repos/connect` also accepts `preview: true` and `rescanOnly: true`. Preview returns the planned relative file paths without writing. Rescan-only updates Baton metadata without changing repository files. These are API request options; there is no CLI rescan command. `baton connect --once` processes a sync cycle and may write files and respond in conversations.

## External MCP client setup

1. Run `node ./cli/baton.mjs mcp-config --url http://127.0.0.1:3000` in the checkout. The output points to this checkout's absolute `cli/baton-mcp.mjs` and contains the URL.
2. Add the printed server entry to the desired external client's MCP configuration. Use a disposable project to evaluate it.
3. If the server requires a passcode, make `BATON_TOKEN` available in the MCP client's process environment. Do not put tokens in checked-in configuration or repository files. The Baton installer does not persist the token.
4. Restart or reload the MCP client. Check that it lists the tools below, then call `baton_sync_context` with the node ID from `.baton/state.json`.

When `init` runs with agent integrations enabled, it generates MCP entries and lifecycle hooks for supported clients. Hook execution calls the local CLI and requests a short context sync; check the generated client settings and instruction files before enabling them.

### Remote team MCP connection

To connect an assistant to shared updates, open `/dashboard` and choose **Connect MCP** in the sidebar, or use `/dashboard?connect=1`. Add the copied URL to a Streamable HTTP client. If required, set the Bearer token separately. There is no local CLI process or repository setup for this path. Shared messages appear in the dashboard’s pinned **Baton Brain** space.

The HTTP connection adds `baton_catch_up`, `baton_join_team` and `baton_chat` to the ten tools below. Use `baton_join_team` to register an addressable teammate identity. A client can subscribe to `baton://team/updates` and read it again when the workspace changes. For the arguments, examples and reconnect behavior, see [Dashboard and MCP setup](TEAM.md). The browser `/team` routes are compatibility redirects; `/api/team` remains a server API for shared data.

## MCP tools

`cli/tools.json` is the authoritative schema shared by the stdio server and app. Required arguments are:

| Tool | Required arguments | Purpose |
| --- | --- | --- |
| `baton_sync_context` | `nodeId` | Acknowledge current rules and retrieve context, tasks, questions, mentions and current context Markdown. Optional `currentTask`, `activeAgent`, `humanOwner`. |
| `baton_publish_update` | `nodeId` | Publish task/summary/contracts/ADR, owned files, dependencies or a broadcast note. At least one update field should accompany the ID. |
| `baton_ask_peer` | `fromNodeId`, `toNodeId`, `subject`, `body` | Ask a pod a specific question; `toNodeId: "all"` can broadcast a notice. |
| `baton_reply_peer` | `messageId`, `reply` | Answer an open peer question. Optional responder and exposed contract. |
| `baton_list_pods` | None | Discover pods, tasks, rules and exposed contracts. |
| `baton_log_dead_end` | `nodeId`, `approach`, `reasonRejected` | Record a rejected approach and the reason. |
| `baton_get_handoff` | `nodeId` | Compile the handoff package; optional `mode` is `replay` or `live`. |
| `baton_post_space_message` | `body` | Post to the default `space-core` or another `spaceId`; `parentMessageId` makes it a thread reply. |
| `baton_delegate_task` | `toNodeId`, `title`, `instructions` | Assign a task. Optional `fromNodeId`, `expectedContract`, `priority`, and `spaceId`. |
| `baton_complete_task` | `nodeId`, `taskId`, `status`, `resultSummary` | Update an assigned task to `in_progress`, `completed` or `blocked`; optional artifacts and contract. |

## Local CLI bridge behavior

In an interactive terminal, the chosen CLI runs on your computer. Baton queues incoming work until you approve it. An approved mention posts a thread reply, a peer question generates a local draft, and a delegated task submits a report for review. If sign-in fails, the item stays in your queue. Type `/auth` or `/codex`, then `yes` to retry.

### Unattended and single-cycle mode

With `--auto`, `--once` or non-interactive input without `--interactive`, the bridge posts inbox items to the Baton server. `--live-cli` does **not** launch a CLI in the terminal running `baton connect`; the server runtime launches Claude, Codex or Gemini with its working directory set to the pod's bound `repoPath`. Therefore the server process must be on a machine/container where that exact absolute path exists, the selected executable is installed and signed in, and the active agent label selects that executable. The feature is disabled in demo and cloud modes. For a remote server that cannot see the client's files, `--live-cli` cannot read the local checkout; use a server-visible repo or leave it off.

Without `--live-cli`, the bridge uses the server's replay/default synthesis path unless `--live` or `--mode live` is explicitly supplied. Live API mode requires a configured provider. `--once` still makes a real sync request and may perform the side effects listed above; use `status` for an inspection command and `init --dry-run` / `--plan` for onboarding previews.

### Reviewing a proposed answer

The bridge stores a suggestion on the selected open question. In **Context & Handoff**, read the source, inspect the evidence, then choose **Use suggestion** to copy it into an empty reply box. Edit it before selecting **Reply to question**. A direct `baton_reply_peer` is also an explicit answer. A bridge cycle skips questions that already have suggestions. Review task reports separately.

## Troubleshooting

- **Connection refused:** start the server in Terminal 1; verify host, port and `BATON_URL`/`--url` in Terminal 2.
- **Unauthorized:** set `BATON_TOKEN` in the environment of the relevant CLI or MCP process.
- **Invalid JSON:** repair the named integration file; setup intentionally refuses malformed configuration rather than replacing it.
- **No pod found:** confirm the URL and node ID in `.baton/state.json` refer to the same workspace.
- **`--live-cli` fails:** check the server's filesystem for the bound absolute repo path, install and sign in to the selected CLI in the server runtime, and confirm `activeAgent` matches it. It is unavailable in cloud/demo mode.
- **No agent tools:** check the printed MCP config path and URL, export `BATON_TOKEN` to the client if required, then restart the client.
