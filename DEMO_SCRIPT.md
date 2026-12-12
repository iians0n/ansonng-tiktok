# Three-minute demo

[Start here](README.md) · [Detailed walkthrough](docs/REVIEWER_WALKTHROUGH.md) · [Implementation trace](docs/TRACE.md)

If asked why the app uses separate records and one server-owned workspace, follow up with the [design rationale](docs/DESIGN_DECISIONS.md).

Before presenting, use Node 22, run `npm ci` and `npm run demo`, then open the printed URL. The build is outside the three minutes. Keep the browser on **Context & Handoff**. No sign-in or provider is needed.

| Time | Show | Explain |
| --- | --- | --- |
| 0:00–0:25 | Realtime Sync Engine and the project rules | “The person working on this service has handed over. Another team is waiting for one precise answer.” |
| 0:25–0:55 | **Needs your answer**, then **Human Brief** | “Telemetry needs an event field’s spelling and type. Both the incoming person and their agent should see that as the next action.” |
| 0:55–1:25 | **View sample schema evidence** | “Auth uses `tenant_region` in a token. This example event uses `tenantRegion`. Its revision is an integer. We can check both in the fixture.” |
| 1:25–1:55 | Enter the reply below and press **Reply to question** once | “This writes an answer against one question ID. The question leaves the open inbox.” |
| 1:55–2:35 | **Agent Context Payload**, then **Download Markdown** | “The same answer now appears in the agent’s Q&A. The prompt carries ownership, PM rules and failed approaches. Search for `doc-publisher.ts`.” |
| 2:35–3:00 | Open [the request trace](docs/TRACE.md) | “A changed input invalidates the previous handoff. The sample demonstrates the state transition without a provider. The producer here is a fixture.” |

Suggested reply after checking the schema

> The sample `doc.synced.v2` schema requires a top-level string `tenantRegion` and integer `revisionNum`. The token’s `tenant_region` spelling is different.

**If the question is already answered**, stop and restart `npm run demo`. Follow the new printed URL. **If the evidence is missing in a real project**, use **Request evidence** and leave the question open. Never reset a shared workspace for a presentation.

**Optional follow-up after the first story is finished.** In Messages send `@auth-service delegate the tenant_region validation check to @sync-engine`. Look for a task and its report in context. A generated report still needs review. No code was changed by this sample.
