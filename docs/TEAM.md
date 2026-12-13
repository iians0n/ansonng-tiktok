# Connect a team through the dashboard

Baton has one shared workspace. Open the [dashboard](https://baton.iians0n.dev/dashboard) and choose **Connect MCP** in the left sidebar. The setup dialog copies the endpoint and a first prompt. Your assistant then uses the same workspace as the dashboard.

## First minute

1. Open [Connect MCP in the dashboard](https://baton.iians0n.dev/dashboard?connect=1), open the dashboard and choose **Connect MCP** in the sidebar, or click **Add AI Agent** to copy a 1-line setup command for Claude Code, Codex, Gemini, or Cursor. The hosted endpoint is `https://baton.iians0n.dev/api/mcp`.
2. In an assistant that supports **Streamable HTTP**, add a server named `baton` and paste the endpoint (or run the copied 1-line CLI command). For the protected hosted workspace, set the workspace passcode in the client's Bearer token field. Ask the host for the passcode privately. Keep it out of URLs, chats and repository files.
3. Ask **“Use Baton to catch me up. What changed, who is blocked, and what should I do next?”** The assistant reads shared workspace state and can post notes or perform the other available MCP operations. No repository setup, `baton init`, or local server is needed — your AI agent edits locally, pushes to Git, and updates Baton over `/api/mcp`.

## Find shared updates in Baton

Open the dashboard’s [pinned Baton Brain space](https://baton.iians0n.dev/dashboard?space=space-brain). Messages and handoffs shared through MCP appear in the existing workspace records there. Ask **“What are our recent notes?”** in Baton Brain to read the latest messages. This exact question works without a model key.

To register a teammate identity, ask the connected assistant to use `baton_join_team`, for example **“Join Baton as Rin on Weather API.”** Rejoining with the same name and team keeps the existing identity. Registration is optional for reading updates and posting general notes. It does not create a private channel or a separate account.

For a decision that needs evidence or formal sign-off, use the dashboard’s **Context & Handoff** workflow. A shared chat note does not close a peer question or mark a task complete.

## Two Codex terminals

1. Open one terminal in your API repository and another in your web repository. Both should already be connected to the same Baton workspace.
2. Run `baton connect . --agent codex` in each. If the `baton` command is unavailable, use `node /path/to/baton/cli/baton.mjs connect . --agent codex` from each project. You only need to sign in to Codex once on the same user account.
3. Check the prompt in each window. The project names should differ and both should say `codex`. Each prompt goes to the selected CLI in that folder. Each turn starts a new CLI process, so share important context through the repo or a Baton handoff.

| In the Baton prompt | What happens |
| --- | --- |
| `/agents`, `/codex`, `/gemini` | List installed CLIs or switch this terminal only. Your saved project registration stays the same. |
| `/auth status` | Check Codex sign-in without sending a model prompt. Other providers show sign-in guidance. |
| `/auth codex`, `/auth gemini` | Open the provider's own sign-in flow. In Gemini, finish with `/quit` to return to Baton. Keep keys out of the Baton prompt. |
| `/pending`, `yes`, `skip` | Review the queue, approve the first item, or dismiss it from this terminal. A failed login leaves the item available to retry. |
| `/say <message>`, `/brain <question>` | Post to General or ask Baton Brain there. |

See the [CLI and MCP guide](CLI.md#interactive-agent-switching).

## What is stored and what runs

Membership, chat messages and activity are stored in SQLite. The MCP client uses its own assistant to interpret the records and decide when to call tools. Baton can also synthesize a local summary from saved activity. A configured live provider is optional.

A compatible MCP client can subscribe to `baton://team/updates`. Baton sends a revision-change notification while that subscription is active. The client can then read the resource for the latest state. An open connection does not guarantee the assistant will speak without a prompt. If a client misses notifications or does not support subscriptions, ask it to catch up again.

## MCP operations

| Action | MCP operation | Result |
| --- | --- | --- |
| Read shared context | `baton_catch_up({})` | Workspace name, revision, members, up to 12 recent messages and 12 updates. |
| Register a teammate | `baton_join_team({name, team})` | A stable `nodeId` and current context. Rejoining the same name and team preserves current work. |
| Post a shared note | `baton_chat({name, message, requestId?})` | A stored message and local reply. Reuse the same request ID when retrying a lost response. |
| Listen for changes | Subscribe to `baton://team/updates` | A notification for an active subscriber. Read the resource again to catch up. |

The [HTTP transport](../src/app/api/mcp/route.ts) owns the connection. The [MCP handlers](../src/lib/team-mcp.ts) call the same [team logic](../src/lib/team.ts) as the compatibility [team API](../src/app/api/team/route.ts). That API remains available to MCP tools and other clients. The endpoint also offers the existing coordination tools for owner questions, assignments and handoffs. See the [CLI and MCP reference](CLI.md).

MCP session state belongs to the running Node process, while messages and membership persist in SQLite. After a restart, the client initializes again, resubscribes if supported and reads the latest snapshot. Idle sessions without a listening stream expire after 30 minutes. Recent windows keep responses bounded. This is a catch-up view, not guaranteed delivery of every event.

## Run a local server

With Node 22, run `npm ci` and `npm run dev` from the checkout. Open [the local dashboard](http://127.0.0.1:3000/dashboard), then choose **Connect MCP**. The local endpoint is `http://127.0.0.1:3000/api/mcp`. Leave the server running while the client uses it. Use a separate `BATON_DB_PATH` for disposable tests.

For multiple computers, use one reachable HTTPS origin with persistent SQLite storage. Set `BATON_ACCESS_TOKEN`, enable `BATON_CLOUD_MODE=1` and keep a single replica. Allow the long-lived GET event stream and forward Authorization, Host, MCP-Session-Id and MCP-Protocol-Version headers. Browser unlock and MCP authorization are separate. Each teammate uses the same server URL and workspace passcode. See [deployment and trust boundaries](SETUP.md).

| Symptom | First check |
| --- | --- |
| A teammate sees an empty workspace | Ensure both people use the same host. A loopback address on another computer points back to that computer. |
| The browser works but the client gets 401 | Set the workspace Bearer token in the MCP client. A browser login does not authenticate the client. |
| The endpoint reports an expired session | Reconnect and ask for a fresh catch-up. |
| The assistant never mentions new activity | Check whether its MCP client supports resource subscriptions, then ask it to catch up. |
| A compatibility URL gives 404 | Open `/dashboard` directly and check that `/api/mcp` is deployed. |

[Transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) · [Resource subscriptions](https://modelcontextprotocol.io/specification/2025-11-25/server/resources) · [MCP tests](../tests/team-mcp.test.mjs) · [Project overview](../README.md)
