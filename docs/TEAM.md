# One workspace, one connection

Open [live team chat](https://baton.iians0n.dev/team) with your workspace passcode, or use the **/team** page on your own server. You can read the conversation immediately. Choose **Connect MCP** to bring it into your usual assistant. The person hosting Baton handles the server setup once.

## Invite a teammate to chat

1. In a protected workspace, open **Team → Add member**. Enter the name and pod for the incoming teammate. Anyone with the workspace passcode can issue an invitation.
2. Copy the private join link or the terminal command and give it to that person. Both carry the same single-use invitation. The link expires in 15 minutes. The plain `/join` address alone grants no access.
3. The teammate can open the link and choose to join, or paste the command into a terminal with Node 22. The terminal uses Node’s built-in HTTPS client and readline. It requires no checkout, package install, model key or workspace passcode.
4. The server checks the invitation, records who joined and returns a chat session bound to their supplied name and pod. That session can read and post team chat and review its own plan proposals for up to eight hours. Operators can revoke an invitation, including after redemption, to end the linked session early.

The terminal and browser keep the member session in memory. Restarting the terminal or reloading the member tab requires a new invitation. Treat the copied command and link as private until used or revoked. Each person gets their own invitation. The broader shared-passcode MCP connection below remains available for trusted workspace operators.

### Pass proposed work to an invited teammate

Open **Plan** from team chat, edit the shared draft, and choose **Save draft** then **Share proposals**. Pick the pod created when each teammate accepted their invite. A connected terminal notices new or revised work within a few seconds. The teammate types `/plan` to read their own work, then `/yes 1` to accept proposal 1 or `/back 1` followed by feedback. A change to their assignment needs a new decision; the old version cannot be accepted. Baton records the decision and does not run code. [Plan walkthrough](SHARED_PLAN.md)

## First minute

1. Copy the URL shown in [Connect MCP](https://baton.iians0n.dev/team?connect=1). The hosted workspace uses `https://baton.iians0n.dev/api/mcp`.
2. In a client that supports **Streamable HTTP**, add a server named `baton` and paste the URL. For a protected workspace, use the client’s Bearer token setting. Ask the host for the passcode privately. Keep it out of the URL, chat and repository.
3. Ask **“Use Baton to catch me up. What changed, who is blocked, and what should I do next?”** This can be a read-only request. No folder, editor hooks, API key for Baton, or separate terminal is required.

You can also stay in the browser. The chat is visible to everyone with workspace access. Add your name before posting. **Join this team** is optional and gives you an address for questions, assignments and handoffs. Team names identify groups in one shared room. They do not create private channels or accounts.

## Try it with two people

| Who | Ask your assistant | What to check |
| --- | --- | --- |
| API owner | “Join Baton as Rin on Weather API. Share this handoff in Baton. /forecast returns Celsius. Convert once in the web app.” | Rin appears and the chat shows one saved note. |
| Web owner | “Read the latest Baton updates. Which side converts the temperature?” | The answer points to the web app. No need to paste the original discussion. |
| New teammate | Open a fresh conversation and ask “Catch me up from Baton.” | The note comes from the shared database even when this assistant has no prior chat history. |

Only messages explicitly shared with Baton enter this conversation. A private assistant thread stays in the client unless someone chooses to share its content. For a formal sign-off, use the [question and handoff workflow](TRACE.md). A chat note alone does not close a question or mark a task complete.

## What persists and what runs

Baton keeps the team conversation, membership and activity in SQLite. An MCP client can use its own model to interpret these records. The browser works with built-in local summaries by default. Try **What changed?**, **Who is blocked?** or **Handoff: keep the API in Celsius.** If a server provider is configured, selecting live replies shares recent team context with that provider.

The browser checks for changes every two seconds while visible. A compatible MCP client can subscribe to `baton://team/updates`. Baton checks the shared revision each second while a subscriber is listening, then sends a change notice. The client reads the resource again for the latest content. An open connection does not guarantee that the assistant will speak without a prompt. If a client misses updates or lacks subscriptions, ask it to catch up again.

## How the connection works

| Action | MCP operation | Result |
| --- | --- | --- |
| Read before speaking | `baton_catch_up({})` | Workspace name, revision, members, up to 12 recent messages and 12 updates. |
| Register a teammate | `baton_join_team({name, team})` | A stable `nodeId` and current context. Rejoining with the same name and team preserves current work. |
| Post to the shared conversation | `baton_chat({name, message, requestId?})` | A stored message and local reply. Reuse the same request ID when retrying a lost response. |
| Listen to changes | Subscribe to `baton://team/updates` | A resource update notice for an active subscriber. Read it to catch up. |

The [HTTP transport](../src/app/api/mcp/route.ts) owns the connection. The [MCP handlers](../src/lib/team-mcp.ts) and [browser API](../src/app/api/team/route.ts) call the [same team logic](../src/lib/team.ts). Both read the same chat space and version counters. The endpoint also offers the [ten existing coordination tools](CLI.md) for owner questions, assignments and handoffs.

Persistent history and connection lifetime are independent. On restart, a client reinitializes, subscribes again if supported, and reads the current snapshot. Sessions live in one Node process and idle sessions without a listening stream expire after 30 minutes. Recent windows keep responses bounded. This is a catch-up view, not a guarantee of delivery for every intervening event.

## If you are the host

For local development with Node 22, run `npm ci` and `npm run dev` once from the checkout. Open [team chat](http://127.0.0.1:3000/team) on the port the server printed. The corresponding local endpoint is `http://127.0.0.1:3000/api/mcp`. Leave the server running. The isolated demo uses temporary data.

For multiple computers, use one reachable HTTPS origin with a persistent volume for SQLite. Set `BATON_ACCESS_TOKEN`, enable `BATON_CLOUD_MODE=1` and keep a single replica. Allow the long-lived GET event stream and forward the Authorization, Host, MCP-Session-Id and MCP-Protocol-Version headers. Browser unlock and MCP authorization are separate. Each teammate uses the same server URL and workspace passcode. This shared passcode is appropriate only for a trusted group. See [deployment and trust boundaries](SETUP.md).

| Symptom | First check |
| --- | --- |
| A teammate sees an empty workspace | Ensure both people use the same host. A loopback address on a second computer points to that computer. |
| The browser works but the client gets 401 | Add the workspace Bearer token in the client. A browser login does not sign in the client. |
| The endpoint reports an expired session | Reconnect and ask for a fresh catch-up. |
| The assistant never interrupts | Check for MCP resource subscription support. The browser also shows the recent activity feed. |
| A hosted page gives 404 | Check that the host has deployed the revision with `/team` and `/api/mcp`. |

[Transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) · [Resource subscriptions](https://modelcontextprotocol.io/specification/2025-11-25/server/resources) · [Two-client restart test](../tests/team-mcp.test.mjs) · [Browser checks](../tests/team.e2e.mjs) · [Project overview](../README.md)
