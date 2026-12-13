# Baton demo scripts

[Start here](README.md) · [Detailed walkthrough](docs/REVIEWER_WALKTHROUGH.md) · [Implementation trace](docs/TRACE.md)

If asked why the app uses separate records and one server-owned workspace, follow up with the [design rationale](docs/DESIGN_DECISIONS.md).

## Terminal chat walkthrough

For a 60–90-second presentation, run `npm run demo` from the checkout before speaking. Wait for the Implementer prompt and open the printed team chat URL alongside the terminal. The install and build are separate from presentation time.

| Action | Talk track |
| --- | --- |
| As Implementer, type `Handoff: The Weather API returns Celsius. Please check the conversion in the web app.` | “Suppose I’ve finished the API and you’re taking over the screen. If the temperature looks wrong tomorrow, this one sentence tells you where to look first. I’ll leave it here with my name on it.” |
| Type `/switch`. Read the Implementer’s note as Reviewer, then ask `What are our recent notes?` | “I’m driving both roles. As the reviewer, I can read the exact handoff and ask Baton to pull recent notes into a reply. That reply is assembled from saved messages on this laptop. I still need to check the web app myself.” |
| Show the same note on the browser’s team page. | “Both windows talk to one server. It saves the author and text in one local database. The browser reads that same record, so nobody needs to copy the decision into another chat. A team can also connect a coding assistant to its own running server.” |
| Type `/quit` after showing the note. | “I used the disposable workspace for this walkthrough. Stopping it discards these messages. For a real team I’d run the persistent workspace so the incoming owner can pick this up tomorrow.” |

## Three-minute dashboard demo

If the terminal demo is already running, open its printed dashboard URL ending in `/dashboard?node=sync-engine`. This is a separate sample workspace on its own port, with five example services and their own history. To present only this example, run `npm run demo -- --dashboard` from the checkout. Start before presenting to allow time for the build. Keep the browser on **Context & Handoff**.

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

**If the question is already answered**, stop the demo with Ctrl+C, restart it and follow the new printed dashboard URL. **If the evidence is missing in a real project**, use **Request evidence** and leave the question open. Never reset a shared workspace for a presentation.

**Optional follow-up after the first story is finished.** In Messages send `@auth-service delegate the tenant_region validation check to @sync-engine`. Look for a task and its report in context. A generated report still needs review. No code was changed by this sample.
