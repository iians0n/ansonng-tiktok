# Reviewer walkthrough

[Run the sample](SETUP.md#a-run-the-offline-reviewer-demo) · [Present it in three minutes](../DEMO_SCRIPT.md) · [Trace the system](ARCHITECTURE.md)

## Explain the problem first

A field list can be correct yet leave a teammate blocked. In the sample, Auth's JWT claim is `tenant_region`. The Sync event lists `tenantRegion` and `revisionNum`, but Telemetry needs to know whether that revision is an integer. A useful handoff should preserve the distinction between a published name and an unanswered question.

## Start with the offline path

Use the [fresh sample workspace](SETUP.md#a-run-the-offline-reviewer-demo) only. Loading the sample replaces the active workspace. No disk-repo setup is needed.

1. **Read first.** Open **Context & Handoff → Realtime Sync Engine** with **Local Synthesis**. In **Human Brief (<30s)**, match the event contract to Telemetry's open question under **Immediate Next Step**. Under **DO NOT REPEAT**, look for the failed last-write-wins strategy.
2. **Compare formats.** Switch to **Agent Context Payload**. It names `services/sync/src/events/doc-publisher.ts` and tells the next agent to sync context before replying. The path is sample data. Download the Markdown to inspect both the question and the file scope together.
3. **Create a distinct task.** In **Core & Auth → Messages**, enable **Auto-reply @agents**, leave **Local CLI** off and post:

   ```text
   @auth-service delegate the tenant_region validation check to @sync-engine
   ```

4. **Verify the relay.** The thread should have two replies. The Auth turn delegates; the Sync turn reports completion. The tool names appear beneath the replies. This separate token-validation task does not, by itself, answer the event-schema question.
5. **Check the saved state.** Refresh and reopen the thread. For more detail, inspect the local [state response](http://127.0.0.1:3000/api/state) or the browser's Network panel. Keep the JSON private: a connected workspace can include local paths and project context.

| Inspect | Look for |
| --- | --- |
| `POST /api/spaces/messages` | The saved `message.id` and the pods resolved from the mentions. |
| `POST /api/spaces/agent-respond` | `toolCalls` includes `baton_delegate_task`. Match `delegatedTasks[0].id` with the task in the next snapshot. The peer's `toolCalls` includes `baton_complete_task`. |
| `GET /api/state` | Find the same task ID in `tasks` with `status: "completed"`. Find the original post in `chatMessages` and inspect both replies. |

The initial response describes the delegation. Check **persisted state** for the subsequent result. A successful report does not prove a patch exists. For actual code changes, inspect the Git diff and relevant tests.

## Show the two-pod flow without live credentials

The [collaboration test](../tests/agent-collaboration.test.mjs) is a **different fixture**: `session-vault` delegates to `realtime-notifier`. It checks the task, result, thread and both tool traces. It also starts the external stdio bridge to verify ten tools, then exercises delegation, sync and completion.

**Do not run this alongside the sample or on a working machine.** The test writes fixed paths under `/tmp/baton-demo`. Follow the [disposable test instructions](TESTING_GUIDE.md#1-quick-commands), or read the assertions without running them.

## Explain the code in 90 seconds

1. **Save the request.** [`BatonApp.tsx`](../src/components/BatonApp.tsx) sends the post to the [message route](../src/app/api/spaces/messages/route.ts). It waits for a message ID before requesting a reply. For this delegation, it sends the first mentioned pod as the lead.
2. **Route one turn and one peer round.** [The response route](../src/app/api/spaces/agent-respond/route.ts) calls [`runAutonomousAgentTurn`](../src/lib/agent-runtime.ts). In this example the runtime syncs, assigns a task and returns the peer to wake. The route passes the task ID to Sync and saves the replies. It will not recursively follow the second turn's requests.
3. **Read the shared record.** [`db.ts`](../src/lib/db.ts) stores the task and the thread separately. The dashboard polls [`/api/state`](../src/app/api/state/route.ts). The [stdio bridge](../cli/baton-mcp.mjs) sends an external client's tool calls to the same API; the dashboard's own turn uses in-process handlers.
4. **Prepare the next handoff.** [The handoff route](../src/app/api/handoff/route.ts) reads the pod, rules, peer messages and neighboring contracts. On a cache miss, [`compileHandoffPackage`](../src/lib/llm.ts) returns the brief and Markdown together. [Recompile after a dependency changes](ARCHITECTURE.md#3-one-snapshot-two-kinds-of-handoff).

### Good questions to be ready for

- **Why not just use chat?** A thread shows what people said. A task has a separate owner and status. A handoff can surface an unanswered question and rejected approach even when the original conversation is long.
- **Why SQLite and polling?** One file and a simple refresh cycle are enough for a single shared workspace. The tradeoffs are polling delay, limited write concurrency and no independent tenant isolation.
- **What is live here?** The local server and database change as you use them. The sample's content comes from fixture data and deterministic logic. A real model call, a local CLI invocation and an external MCP tool call are [different paths](ARCHITECTURE.md#execution-modes).
- **What does an ACK mean?** Sync records receipt of a rules version. It does not enforce the rule. A reviewer checks the code and tests.
- **How fresh is the payload?** A dependency-only update can leave the consumer's cached package stale. Click **Recompile** before sharing it. Reopening an existing package is not sufficient.

## Verification and AI use

This assessment builds on earlier private Baton work. AI assisted with the import, documentation and verification.

The [testing guide](TESTING_GUIDE.md) separates the checks run during documentation review from the full regression inventory. Neither the offline sample nor the test results demonstrate a production deployment or a live cross-device agent session.
