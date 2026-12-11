# Reviewer walkthrough

## Explain the problem first

**A coding team can share a Git repo and still disagree about what it is building.** Imagine the backend changes the checkout response while a frontend agent is still working from yesterday's instructions. The code diff shows what changed, but it might not say why, who should adapt next, or which workaround was already rejected. A teammate taking over has to reconstruct those details from chat, commits and agent sessions.

Baton puts that **working context** beside the conversation: a human can post a rule, a pod can publish an interface, a peer can pick up a tracked task, and a fresh teammate can compile a handoff without reading the entire room. Git remains the source of truth for the code. Baton is responsible for making the coordination visible.

## Start with the offline path

1. Follow [the step-by-step setup](SETUP.md). The initial slate is empty; deliberately load the sample or create two disposable pods.
2. Open a pod in **Context & Handoff** and compile in **Replay**. Compare the short Human Brief with the Agent Context Payload. Point out one real difference: the payload gives file boundaries and constraints; the brief gives a person the decision and next step.
3. For a repeatable example of a request crossing two pods, use the test below. If showing a real session instead, use disposable repos and say exactly which clients are running.

## Show the two-pod flow without live credentials

```sh
npm run build
node --test tests/agent-collaboration.test.mjs
```

The suite exercises a human asking one pod to delegate to another. It verifies the task was created and marked complete, that the peer reply was saved, and that both turns have tool traces. That is evidence of the **coordination flow**. A task marked complete or an offline trace is not independent evidence that a model generated a new code change.

## Explain the code in 90 seconds

1. **The browser stores the request first.** [`BatonApp.tsx`](../src/components/BatonApp.tsx) posts to the [Spaces message route](../src/app/api/spaces/messages/route.ts). It receives the saved message ID and target pods, then triggers the reply route when Auto-reply is enabled.
2. **The route coordinates one turn and the peer follow-up.** [`agent-respond/route.ts`](../src/app/api/spaces/agent-respond/route.ts) builds history and calls `runAutonomousAgentTurn` in [`agent-runtime.ts`](../src/lib/agent-runtime.ts). The runtime syncs, applies workspace tools and returns a reply plus trace. The route can run one additional peer hop; it is not an unbounded loop.
3. **There is one shared state.** [`db.ts`](../src/lib/db.ts) stores the message, task, rule versions and audit activity. The dashboard polls [`/api/state`](../src/app/api/state/route.ts). The [stdio MCP bridge](../cli/baton-mcp.mjs) sends tool calls to the same API from an external client, rather than owning another database.
4. **The next teammate gets what matters.** The [handoff route](../src/app/api/handoff/route.ts) gathers the latest relevant state, and [`compileHandoffPackage`](../src/lib/llm.ts) produces the two formats. [Architecture diagrams](ARCHITECTURE.md) and the [file index](CODEBASE_GUIDE.md) provide the details behind each step.

### Good questions to be ready for

- **Why do you need Baton if you have team chat?** A chat is the history. Baton also records which rule version was pulled, what task is owned by whom, and what the next agent should read or do. Those records can be reused without summarizing the entire thread.
- **Why a poll and SQLite?** For this single-workspace prototype, a shared local DB and periodic refresh made the state durable and easy to inspect with few dependencies. They do not establish horizontal scaling, account isolation or immediate push delivery.
- **What is actually live?** The UI and state changes can be live while the *content* is deterministic or replayed. A live API call, local CLI run and external stdio MCP call are distinct. Check the reported trace, then verify the result with a test or code diff.
- **What happens after a rule changes?** A sync updates a pod's acknowledged version and returns current context. That records delivery, not compliance. A human still reviews the code and checks the result.

## Verification and AI use

This repository carries over Baton's earlier private development history with personal checkout references normalized. The original development sequence is preserved; the importing and verification work was assisted by AI.

Before a walkthrough, run:

```sh
npm ci
npm run build
npm run typecheck
npm test
```

See [the testing guide](TESTING_GUIDE.md) for coverage. The deterministic suite does not establish production deployment or a live cross-device agent session.
