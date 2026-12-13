# HTTP API reference

[Team chat and one-step MCP setup](./TEAM.md) · [Architecture](./ARCHITECTURE.md) · [CLI and MCP](./CLI.md) · [Project README](../README.md)

For the reasoning behind separate question, task and conversation contracts, see [Design decisions](DESIGN_DECISIONS.md).

Send JSON with `Content-Type: application/json`. Replace each `:id` or `:nodeId` with a URL-encoded identifier. Errors generally return `{ "error": "…" }`. [Follow a complete request](TRACE.md) against the fresh sample, which uses `sync-engine` and `auth-service`. Examples naming `session-vault` and `realtime-notifier` assume you created the two example folders on a persistent server.

When `BATON_ACCESS_TOKEN` is configured, use the browser session or an `Authorization: Bearer <passcode>` header. Protected routes return `401` without valid credentials. Health, login and logout stay reachable. A pod ID selects a record and does not authenticate a person.

## Core workspace

| Method and path | Scope and payload | Success | Common errors |
| --- | --- | --- | --- |
| `GET /api/member` | Read team chat using the invited member’s Bearer session. | Member name, team and recent shared messages. | Unavailable, expired or revoked membership. |
| `POST /api/member` | Operator actions `invite` (name and team) and `revoke` (invite). `redeem` exchanges a single-use invite for a member session. `chat` posts a message as the authenticated member, with a stable request ID for retries. `plan` lists only the member’s own proposals. `decide` takes a proposal ID, exact version, decision, and optional feedback, required when sending back. | An invite, session, revocation acknowledgement, saved message receipt or member-scoped proposals. | Invalid request, unauthorized operator/member, expired or consumed invite, stale proposal version. |
| `GET /api/health` | Public liveness probe. No body. | `200 { ok, service, timestamp }` | — |
| `GET /api/state` | Full workspace snapshot for the dashboard. Supports conditional requests using the returned ETag. | `200` state object; `304` when `If-None-Match` matches. | `500` read failure. |
| `GET /api/spaces` | List Spaces. | `200 { spaces }` | `500` read failure. |
| `POST /api/spaces` | Create a Space: `{ "name": "Release", "description": "..." }`. | `200 { space }` | `400` invalid fields; `500`. |
| `GET /api/spaces/messages?spaceId=<id>` | List recent chat messages, optionally scoped to a Space. | `200 { messages }` | `500`. |
| `POST /api/spaces/messages` | Create a chat message: `{ "spaceId":"space-core", "body":"Please review @Codex", "authorType":"human", "mode":"replay" }`. `mode` is optional (`live`/`replay`) and applies to Baton Brain auto-replies. Mention routing returns canonical `mentionedNodeIds`; it does not create a second peer question. | `200 { message, autoResponses, mentionedNodeIds }` | `400` invalid JSON/required fields or explicit live mode without a provider; `500`. |
| `POST /api/spaces/messages/:id/replies` | Add a reply to a Space thread: `{ "body":"The header is a string.", "authorType":"human" }`. `@Baton Brain` in a human reply triggers a Brain follow-up in the configured mode. | `200 { reply, autoReplies }` | `400` invalid JSON/empty body/ID; `404` missing parent; `500`. |
| `POST /api/spaces/agent-respond` | Run one pod turn: `{ "nodeId":"session-vault", "parentMessageId":"cmsg-...", "mode":"replay", "taskId":"task-..." }`. Supply the canonical `nodeId`; `taskId` and `questionId` are optional but mutually exclusive and must belong to that pod. Without a task/question, use `prompt` or a parent message. `mode` defaults from provider availability. `skipPeerRelay` suppresses the one additional peer hop. | `200 { node, reply, messageId, text, toolCalls, delegatedTasks, peerFollowUps, traceLabel, replayed }` | `400` invalid/missing target, conflicting IDs, or unavailable explicitly requested live provider; `404` missing pod/message/task/question; `409` ownership or question state conflict; `500`. |
| `GET /api/messages?nodeId=<pod>` | List peer relay messages, optionally scoped to a pod. | `200 { messages }` | `500`. |
| `POST /api/messages` | Create a peer question/notice: `{ "fromNodeId":"session-vault", "toNodeId":"realtime-notifier", "subject":"Header type", "body":"Can you confirm?", "kind":"question" }`. | `200 { message }` | `400` missing fields/self-target; `404` unknown pod; `500`. |
| `POST /api/messages/:id/reply` | Answer an open peer question: `{ "repliedBy":"Codex", "reply":"The header is a string." }`. | `200 {message, updatedNode}`. | `400` malformed/oversized reply; `404` missing question; `409` question is no longer open; `500`. |
| `GET /api/tasks?nodeId=<pod>&status=<status>` | List up to 100 tasks, optionally filtered to tasks sent or received by the pod and/or by status (`pending`, `in_progress`, `blocked`, `completed`). | `200 { tasks }` | `500`. |
| `POST /api/tasks` | Delegate a task: `{ "fromNodeId":"human", "toNodeId":"realtime-notifier", "title":"Check event contract", "instructions":"Confirm the required tenant header.", "spaceId":"space-core" }`. `fromNodeId` defaults to `human`; `postToSpace:false` suppresses the task card. | `201 { task }` | `400` invalid JSON or missing target/title/instructions; `404` unknown target; `500`. |
| `POST /api/tasks/:id/update` | Update an assigned task: `{ "nodeId":"realtime-notifier", "status":"in_progress", "resultSummary":"Unverified report...", "artifacts":[] }`. Status transitions are validated. Completion requires a result summary. | `200 { task }` | `400` invalid status/summary; `404` missing task; `409` wrong assignee or invalid transition; `500`. |
| `POST /api/handoff` | Compile/cache a pod handoff: `{ "nodeId":"session-vault", "mode":"replay", "force":false }`. Inputs are captured as one revisioned snapshot. | `200` handoff package. | `400` missing ID or unavailable live provider; `404` unknown pod; `409` workspace changed while compiling; `500`. |
| `GET /api/context/:nodeId` | Read pod context and current rule/inbox state. | `200` context object. | `400` invalid ID; `404` unknown pod; `500`. |

## MCP and agent integrations

| Method and path | Scope and payload | Success | Common errors |
| --- | --- | --- | --- |
| `POST /api/mcp/sync` | MCP context sync: `{ "nodeId":"session-vault", "currentTask":"Check token issuer", "activeAgent":"Claude Code", "humanOwner":"Anson" }`. Optional fields update pod metadata. Returns rules, peer inbox, unread Space mentions, tasks, answers, recent messages and neighbor pods; acknowledges the current rule version. This route does not perform code search. | `200` sync context object. | `400` invalid JSON or missing nodeId; `404` unknown pod; `500`. |
| `POST /api/mcp/publish` | Publish agent progress/contracts/decisions. Supply `nodeId` and a change such as `currentTask`, `exposedContract`, `dependencies`, `newAdr` or `broadcastNote`. | `200` publication result. | `400` malformed update; `404` unknown pod; `500`. |
| `POST /api/mcp` | Streamable HTTP MCP transport. Initialize a client session, then send MCP JSON-RPC requests using its `Mcp-Session-Id`. Exposes the shared-workspace team tools and the existing workspace tools. | MCP JSON-RPC response; initialization returns a session ID. | `400` invalid request or unsupported transport; `404` expired session; `503` session limit. |
| `GET /api/mcp` | Open or resume the session's server-sent event stream. A subscribed `baton://team/updates` resource receives update notifications when the shared workspace revision changes. | SSE stream. | `400` missing initialization; `404` expired session. |
| `DELETE /api/mcp` | Close an MCP session. | `200`/transport acknowledgement. | `404` expired session. |
| `GET /api/team` | Read recent team conversation, members and workspace updates. Supports `If-None-Match`; snapshot includes `revision`, `projectName`, `mode` and `liveAvailable`. | `200` snapshot; `304` unchanged. | `500` read failure. |
| `POST /api/team` | Join: `{ "action":"join", "name":"Anson", "team":"Weather API" }`. Chat: `{ "action":"chat", "name":"Anson", "message":"What changed?", "requestId":"retry-key", "mode":"replay" }`. Chat mode defaults to local replay; provider use requires explicit `live`. | Join returns `{nodeId,snapshot}`; chat returns `{reply,snapshot,userMessageId,replyMessageId}`. | `400` invalid or oversized fields; `409` join in demo mode, identity conflict or reused requestId with different content; `500` operation failure. |
| `POST /api/onboard` | Register a CLI snapshot. Requires `repoName`. Optional `repoPath`, `activeAgent`, `owner`, `branch`, `mode`, `docs`, `manifests`, `intentComments`, `recentCommits`, `directoryTree`. Limit 256 KiB. | `200 {node, localContextMarkdown, executionMode, replayed, traceLabel}` | `400` invalid snapshot; `403` policy rejection; `413` payload too large; `500`. |
| `GET /api/repos/files?nodeId=<pod>&path=<relative>` | Omit `path` to list files. A metadata-only response has `connectedOnDisk:false`. Supply a relative path to read a connected file. | `200` file result. | `400` invalid path; `404` missing pod/file; `500`. |
| `POST /api/repos/connect` | Send `repoPath` with `preview:true` to inspect paths. Omit preview for an install. Use `rescanOnly:true` for a metadata refresh. Separately, `createDemo:true` creates two example folders. | `200` node and installed-file result, or preview. | `400` invalid request; `403` disallowed path/mode; `500`. |
| `POST /api/node/ruled-out` | Record a rejected approach for a pod. Requires `nodeId`, `approach` and `reasonRejected`. | `200 { updatedNode, item }` | `400` invalid fields; `404` unknown pod; `500`. |

## Shared plan

See the [two-minute rehearsal](SHARED_PLAN.md). A proposal is a human approval record, separate from an agent task. No plan API starts an agent.

| Method and path | Scope and payload | Success | Common errors |
| --- | --- | --- | --- |
| `GET /api/plan` | Read the editable plan, proposal versions and current pods in this workspace. | `200 { plan, pods, demoRoles, liveAvailable }` | `401` authentication, `403` unprotected remote host. |
| `POST /api/plan` | `action:"draft"` with `idea` returns a local draft; optional `mode:"live"` explicitly asks the configured model. `save` uses `expectedRevision`, `idea`, `document` and `assignments`. `publish` uses `expectedRevision`. Demo `decide` takes the assigned `podId`, proposal `id` and `version`, and decision of `accepted` or `sent_back` (requires `feedback`). Role simulation requires the local rehearsal opt-in. A shared passcode is not a hosted reviewer identity; hosted members decide via their scoped `/api/member` session. | `200` draft plus mode (and model suggestions if present), or updated plan view. | `400` invalid input; `403` clearance mismatch; `404` proposal missing; `409` stale/conflicting edit or approval, or no live provider; `502` model draft failed. |

## Rules, auth and administration

| Method and path | Scope and payload | Success | Common errors |
| --- | --- | --- | --- |
| `POST /api/admin/rules` | Use `action` of `add` with `rule`, `update` with `ruleId` and `rule`, `delete` with `ruleId` or `update_goal` with `globalGoal`. | `200` updated rules/version. | `400` invalid fields; `404` missing rule; `500`. |
| `POST /api/auth/login` | Send `{"password":"<passcode>"}` to start a browser session. | `200 { ok, authEnabled }` and session cookie. | `400` invalid JSON, `401` missing or incorrect password. |
| `POST /api/auth/logout` | Clear the session cookie. | `200 { ok:true }` | — |
| `POST /api/reset` | Reset workspace state: `{ "seedProfile":"empty" }` or `{ "seedProfile":"real_repos" }`. This replaces workspace records and is intended for local development/demo use. | `200 { status:"ok", seedProfile }` | `400` invalid profile; `500`. |

## Mode and evidence semantics

- `replay` is deterministic/local synthesis. It does not prove an external model call or a repository change.
- `live` selects the configured provider. The agent tool loop follows the configured provider rather than trying every installed key. A live provider failure after successful tools returns a partial result rather than replaying the same writes; inspect `toolCalls` before retrying.
- `useLocalCli` is an explicit local runtime option for agent responses and can execute local tools. Never enable it in tests that are intended to be offline-only.
- Automatic delegated-task turns store an **in-progress** report. An explicit completion action must provide a result summary and use the assigned pod ID. Review artifacts and code before treating the report as verified.
- `traceLabel`, `replayed`, `toolCalls`, task status and peer question status describe provenance and recorded coordination actions. They do not independently verify the contents of a code change.

## Interpreting a result

- **Mentions** resolve against current pod IDs, names and registered agent labels. A shared alias returns `409` with candidate IDs. Use `@sync-engine` for a unique destination. The Space inbox is separate from formal questions.
- **Drafts** from `agent-respond` with `questionId` store `suggestedReply` and `suggestionSource` while the question stays open. A direct reply accepts up to 1,500 characters. Set `authorType:"human"` and `repliedBy` to identify a person. Sending a second answer returns `409`.
- **Reports** move a task to `in_progress`. Include the assignee’s `nodeId` and current `expectedUpdatedAt` when accepting a reviewed report to reject a stale version. A summary is required for completion. The [lifecycle diagram](ARCHITECTURE.md#lifecycle-of-an-assignment) lists legal transitions.
- **Cache and paging** use a private ETag for `/api/state`. Conditional requests may return `304` with no body. The snapshot includes the latest 200 top-level chat messages, 60 activity records, 60 recent peer messages plus open questions, and 80 recent tasks plus active work. `GET /api/spaces/messages` returns the latest 150 in the selected Space. A handoff read with `force:true` bypasses its cache.
- **Thread retries** use the dashboard’s stable `requestId` on a Space post. Repeating the same ID and content returns the existing parent. Reusing it with different content returns `409`. Agent retries on the same parent and pod reuse an existing reply until the next human follow-up. A simultaneous response may return `409`. This does not provide exactly-once processing across independent processes or a crash between two writes.
- **Retries** are safe for reads. A new message, a rule change, a delegated task or a provider-backed turn may already have committed when a client times out. Inspect state and tool traces before resending. An explicit completion repeated after success returns the stored task.

See [all route implementations](../src/app/api), [the source map](CODEBASE_GUIDE.md) and [CLI/MCP](CLI.md).

For the easiest persistent conversation and MCP connection, start with [Team chat and one-step MCP setup](./TEAM.md).
