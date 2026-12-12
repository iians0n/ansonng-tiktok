# 3 · Trace a question from the browser to SQLite

[All guides](README.md) · [Previous · architecture](ARCHITECTURE.md) → **Request trace** → [HTTP reference](API.md)

This is the [walkthrough](REVIEWER_WALKTHROUGH.md) at implementation level. The example starts on a fresh `npm run demo`. The shell commands and the dashboard perform the same write, so pick one way to answer. Repeating it returns `409`.

The snapshot and compare-before-save steps illustrate the freshness policy described in [Design decisions](DESIGN_DECISIONS.md).

## What to follow

| Identifier | Concrete sample value | What it identifies |
| --- | --- | --- |
| `nodeId` | `sync-engine` | The service answering the question |
| `fromNodeId` | `telemetry-pipeline` | The consuming service |
| `messageId` | `msg-seed-2` | One formal peer question |
| `spaceId` | `space-core` | The channel receiving a notification |
| `contextVersion` | `4` | The current rules in the sample |
| `handoffRevision` | Read it from the response | An input version that changes on mutations |

The [seed](../src/lib/seed.ts) supplies the question. The [JSON schema](../data/doc.synced.v2.schema.json) is a separate fixture imported into the dashboard. It provides evidence for the reader. The compiler keeps the question open until it receives an explicit answer.

## Execution order

```mermaid
sequenceDiagram
    participant U as Reviewer
    participant B as Dashboard
    participant H as HTTP routes
    participant D as SQLite
    participant C as Compiler
    B->>H: GET /api/state
    H->>D: Read versions and workspace
    H-->>B: State and ETag
    B->>H: POST /api/handoff (sync-engine)
    H->>D: Check cache and read inputs at revision R
    H->>C: Build both views outside transaction
    C-->>H: Brief and Markdown
    H->>D: Save only if revision still equals R
    H-->>B: Open question and next action
    U->>B: Read sample schema and answer
    B->>H: POST /api/messages/msg-seed-2/reply
    H->>D: Save answer, notification, pod state and event
    D-->>H: Commit with a newer revision
    H-->>B: Answered message
    B->>H: Refresh state and fetch a current handoff
    H-->>B: Answer in recent Q&A
    U->>B: Download Markdown
```

## Run the same operation from a terminal

In a second terminal set `BASE` to the printed scheme, host and port only. The following command reads the value you paste. If the browser URL ends in `/dashboard?node=sync-engine`, remove that part. Omit a trailing slash.

```sh
read -r BASE
```

Check that the server is the isolated example. Inspect `demoMode` before continuing. The small Node filters parse JSON using the runtime already installed for Baton.

```sh
curl -fsS "$BASE/api/state" | node -e '
  const state = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  console.log({demoMode: state.demoMode, revision: state.handoffRevision})
  console.log(state.messages.find(m => m.id === "msg-seed-2"))'
```

Expect `demoMode: true` and `status: "open"`. If this is a persistent workspace, stop here. Define a helper that prints just the sections worth comparing.

```sh
inspect_baton_handoff() {
  curl -fsS "$BASE/api/handoff" -H 'Content-Type: application/json' \
    -d '{"nodeId":"sync-engine","mode":"replay"}' | node -e '
    const h = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    console.log(h.traceLabel, h.contextVersion, h.handoffRevision)
    console.log("Open questions", h.openQuestions.map(q => q.id))
    console.log("Next step", h.humanBrief.immediateNextStep)
    console.log(h.agentPayload.systemPromptMarkdown.split("\n").filter(
      line => /revisionNum|doc-publisher|sample producer/.test(line)
    ).join("\n"))'
}
inspect_baton_handoff
```

After checking the fixture, send one direct reply. The response contains `message` and `updatedNode`. Run the same read again, without a forced refresh.

```sh
curl -fsS "$BASE/api/messages/msg-seed-2/reply" \
  -H 'Content-Type: application/json' \
  -d '{"authorType":"human","repliedBy":"Reviewer","reply":"The sample producer requires tenantRegion as a top-level string and revisionNum as an integer."}'
inspect_baton_handoff
```

The ID disappears from `openQuestions` and the answer appears in recent Q&A. The revision increases. The rules remain v4. If the old question still appears as a historical subject, look for its accompanying answer and compare the **next step**.

## Read the corresponding code

| Step | Start at | What to inspect |
| --- | --- | --- |
| Select a pod | [BatonApp.tsx](../src/components/BatonApp.tsx) | `fetchState` reads the URL’s `node` parameter on initial load. A changed revision clears stale handoff slots. |
| Render the action | [ContextHandoffTab.tsx](../src/components/chat/ContextHandoffTab.tsx) | Question drafts are keyed by the specific message ID. The sample disclosure is limited to `msg-seed-2`. |
| Validate and persist | [reply handler](../src/app/api/messages/%5Bid%5D/reply/route.ts) | Verify nonempty text, maximum 1,500 characters, existing ID, kind and open status. Save `reply`, `replied_by`, `replied_at` and `status` on the same peer row. |
| Invalidate | [db.ts](../src/lib/db.ts) | `savePeerMessage` removes affected cache entries. SQLite triggers also bump the workspace-wide input version. |
| Compile again | [handoff handler](../src/app/api/handoff/route.ts) → [handoff-inputs.ts](../src/lib/handoff-inputs.ts) | Check mode and revision. Collect all incoming open questions, recent related messages and active assigned tasks. |
| Produce both views | [llm.ts](../src/lib/llm.ts) | `compileHandoffPackage` prioritizes incoming questions, then assigned work, then the existing task. `formatAgentSystemPromptMarkdown` retains up to five recent answers alongside open questions. |
| Export | [ContextHandoffTab.tsx](../src/components/chat/ContextHandoffTab.tsx) | The browser downloads the compiled Markdown. This creates no additional task and performs no checkout edit. |

## Inspect the database on a persistent local server

Use this optional read-only check only against a workspace you control. The path below is the normal persistent default, separate from the disposable server. If you set `BATON_DB_PATH`, use that exact path. The `sqlite3` shell is optional.

```sh
sqlite3 -readonly data/baton.db 'SELECT id, status, replied_by FROM peer_messages ORDER BY created_at DESC LIMIT 5'
sqlite3 -readonly data/baton.db 'SELECT state, handoff FROM workspace_versions'
```

For the reproducible assertions, see [handoff.test.mjs](../tests/handoff.test.mjs) and [browser.e2e.mjs](../tests/browser.e2e.mjs). Next, inspect [all HTTP endpoints](API.md) or [the source map](CODEBASE_GUIDE.md).
