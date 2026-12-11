# Reviewer walkthrough

Baton gives a human and several coding agents one place to see a request, follow the handoff, and recover the next action without reconstructing every earlier chat.

## Start with the offline path

1. Follow the [quickstart](../README.md#quick-start) and open the workspace. The initial slate is empty on purpose.
2. In **# General**, choose **Load 5-Pod Sample**. Open a pod in **Context & Handoff** and compile a handoff in replay mode.
3. Compare the **Human Brief** and the **Agent Payload**. The brief says what happened and what to do next; the payload carries the relevant constraints into another agent's session.
4. To check the two-hop workflow without live provider credentials, run the [agent-collaboration suite](TESTING_GUIDE.md) after a build. The suite verifies that a human request leads to tool calls, a delegated task, a peer completion, and persisted replies.

The local sample and test fixture demonstrate the workflow; they do not prove that a new provider call or live Codex/Gemini session took place. For a real local-agent walkthrough, use disposable demo repos first. Only enable **Local CLI** if you want Baton to invoke one of your installed agent CLIs.

## Follow one request through the code

```mermaid
flowchart LR
  Human["Human in # General"] --> Chat["Dashboard and chat"]
  Chat --> API["Baton API routes"]
  AgentCLI["Agent CLI or stdio MCP"] --> API
  API --> Runtime["Agent runtime and handoff compiler"]
  API --> DB[("SQLite workspace state")]
  Runtime --> DB
  Runtime -. "Replay reads local state or fixtures" .-> Replay["Local replay"]
  Runtime -. "Live mode only" .-> Provider["Configured local CLI or LLM"]
  DB --> Thread["Replies, task state and handoff"]
  Thread --> Chat
```

- [Chat and task routes](../src/app/api) are the entry points for posting, routing and completing work.
- [Agent runtime](../src/lib/agent-runtime.ts) connects the tool calls and peer task loop. [The MCP bridge](../cli/baton-mcp.mjs) exposes the same workflow to an external tool client.
- [Handoff compilation](../src/lib/llm.ts) produces separate views for the human and agent. [SQLite](../src/lib/db.ts) stores state across restarts. The [codebase guide](CODEBASE_GUIDE.md) explains ownership and boundaries.

## Verification and AI use

This repository carries over Baton's earlier private development history with personal checkout references normalized. The original development sequence is preserved; the importing and verification work was assisted by AI.

Describe the mode during the demo: newer context may be synthesized locally, matching sample context can replay a recorded trace, and live mode requires explicit provider configuration. The automated suite verifies the workflow, including the no-fixture fallback and restart. It is not evidence of a production deployment or a live cross-device agent session.

```bash
npm ci
npm run build
npm run typecheck
npm test
```
