# 1 · What happens when someone takes over?

[All guides](README.md) → **Reviewer walkthrough** → [Architecture](ARCHITECTURE.md)

After the product flow, use [Design decisions](DESIGN_DECISIONS.md) to explain why the records and system boundaries are shaped this way.

A developer is halfway through a cross-service change when another person takes over. The code shows what exists. The incoming person also needs the promises made to other teams, the unsettled questions and the approaches that already failed. Baton keeps those facts attached to the service.

## Meet the five sample pods

Each row represents one owner, their coding agent and the part of Atlas Open Notes they work on. The sample uses stable IDs so two people can use the same agent without sharing an inbox.

| Pod | What it owns | Why it matters here |
| --- | --- | --- |
| Edge API Gateway · `api-gateway` | Incoming requests | Routes calls to services. |
| Auth & Identity Service · `auth-service` | Tokens and identity | Its token contains a `tenant_region` claim. |
| **Realtime Sync Engine · `sync-engine`** | Collaborative document changes | Produces the `doc.synced.v2` event. This is the pod you take over. |
| Search & Vector Indexer · `search-indexer` | Searchable document versions | Needs an ordered revision and a way to recognize duplicate writes. |
| Event & Trace Telemetry · `telemetry-pipeline` | Event consumption | Asks Sync Engine about the event’s region field and revision type. |

A token claim and an event field can describe the same information using different names. A list of fields also leaves their types unspecified. A useful handoff preserves that uncertainty until someone resolves it.

## Follow the question

1. **Start from a fresh example.** Run `npm run demo -- --dashboard`, or use the dashboard URL already printed by [the local chat demo](../README.md#try-it-locally). It selects Sync Engine in Context & Handoff. This workspace has its own five example pods and sample conversation history.
2. **Read the human brief.** Find the current goal, locked decisions, blockers, things to avoid and immediate next step. A recorded dead end is last-write-wins merging without vector clocks. That matters when two collaborators edit at once.
3. **Inspect the evidence.** Under **Needs your answer**, expand **View sample schema evidence**. The [sample producer contract](../data/doc.synced.v2.schema.json) places both fields under the outer object’s `properties` and lists them in `required`. The type of `tenantRegion` is `string`. The type of `revisionNum` is `integer`.
4. **Answer the selected question.** Type “For the sample event, `tenantRegion` is a required top-level string and `revisionNum` is a required integer.” Click **Reply to question**. If you cannot verify a detail in your own project, use **Request evidence** to start a conversation. Leave the question open until you know.
5. **Check the result.** Switch to **Agent Context Payload**. Find the answer in the recent Q&A, look for `services/sync/src/events/doc-publisher.ts` in the owned files and check the next action. Download the Markdown. Reopen the same URL while the server is running to verify the answer persisted.

| Observable | Before answering | After answering |
| --- | --- | --- |
| Telemetry question `msg-seed-2` | Open and addressed to Sync Engine | Answered by the selected person |
| Human brief | Resolve this event question | Resume work or handle the next outstanding item |
| Agent export | Open question with an ID | Question and reply together in recent Q&A |
| Rules version | v4 | Still v4. No policy changed. |
| Handoff revision | One value | A higher value because the question changed |

**Why this is the first demo.** It changes one fact, makes the effect visible in both outputs and gives the reviewer a file they can inspect. It needs no provider, agent process or real repository. The [three-minute script](../DEMO_SCRIPT.md) follows this order.

## A second example, after the first

In **Messages**, send `@auth-service delegate the tenant_region validation check to @sync-engine`. The first pod receives the instruction. Sync Engine is the assignee. Look at the thread’s tool history and the assignments for Sync Engine. A generated report can move the work to `in_progress`. Read it and check the implementation before accepting it. For the sample, treat the report as a demonstration of coordination. There is no working producer checkout here.

| If you want to… | Use | What changes |
| --- | --- | --- |
| Talk to someone | A Space message, mention or thread reply | A conversation entry and possibly an agent response |
| Request a specific fact | A peer question | A tracked inbox item |
| Resolve the fact | Direct reply by question ID | One answer plus the updated handoff |
| Assign a deliverable | A task with instructions | An assignee and a tracked status |
| Propagate a project decision | A global rule update | A new version and an acknowledgement due from each pod |

## Questions a reviewer can ask

**What does the model decide?** Local synthesis composes records into a template. Live mode can summarize the goal. The server keeps the workspace’s file boundaries, rules, tasks and open questions in the output. Other optional model paths can generate chat replies or select tools. Inspect the source label and recorded calls.

**What changes in Git?** The demo makes no changes to another checkout. Explicit setup on a real project can install local context, hooks and agent settings. [Inspect those effects first](CLI.md). A task status is a coordination record and does not certify a commit.

**What breaks at team scale?** One database, a shared passcode, bounded recent history and polling work for this exercise. Separate user identities, access controls, reliable event delivery and stronger conflict handling would come before broad deployment.

## What changed in this revision

The starting code already had a dashboard, local CLI, MCP adapter, five-pod scenario, rule sync and dual handoffs. This revision focuses on the reliability of taking over work. It adds the isolated demo, explicit answer and acceptance controls, grounded sample evidence, shared routing and revision checks, previewable setup and regression tests. It also replaces the separate onboarding explanations with a single path through this example. See [the test inventory](TESTING_GUIDE.md) for what can be reproduced locally.

## Verification and AI use

This assessment builds on earlier private Baton work. AI assisted with the import, code review, implementation, example apps, documentation and verification. See [the engineering workflow](../README.md#how-i-used-ai-in-the-engineering-process) for how the results were checked.

The [testing guide](TESTING_GUIDE.md) distinguishes automated checks from live integration work. A passing sample does not demonstrate a production deployment or a live cross-device agent session.

Next, [see the components and their responsibilities](ARCHITECTURE.md).
