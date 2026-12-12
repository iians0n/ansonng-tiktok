# Baton in three minutes

**Question to answer:** Can the next engineer find the one thing another team still needs, then pass it to an agent without rebuilding the conversation?

Before presenting, follow [Setup A](docs/SETUP.md#a-run-the-offline-reviewer-demo) through the five-pod sample. Loading a sample replaces workspace data, so use a fresh database. Leave **Local CLI** off, use **Local Synthesis** and skip the separate disk-repo demo. No external agent or provider is needed.

## 0:00–0:35 · Show the problem

Open **Core & Auth → Context & Handoff → Realtime Sync Engine**.

> “Telemetry wants to consume our document sync event. Auth calls the region `tenant_region` in a token, but our event uses `tenantRegion`. The field list alone doesn't tell us whether a revision is an integer. If I take over now, what should I check first?”

## 0:35–1:20 · Read the handoff

In **Human Brief (<30s)** show **Immediate Next Step**. Point out the open question about `doc.synced.v2`, then the rejection of last-write-wins under **DO NOT REPEAT**.

> “The next person needs to answer Telemetry before continuing. They can also see why we rejected timestamp ordering: two clocks disagreed and we lost concurrent edits.”

Switch to **Agent Context Payload**. Find `services/sync/src/events/doc-publisher.ts` and **IMMEDIATE NEXT TASK**. The download icon produces `baton-handoff-sync-engine-v4.md` on this sample.

> “The agent gets the same question plus a file to check and the current rules. These are fixture paths and decisions, not a claim that Baton opened a real event publisher.”

## 1:20–2:25 · Hand off a new check

Return to **Messages** in **Core & Auth**. With **Auto-reply @agents** on and **Local CLI** off, post this once:

```text
@auth-service delegate the tenant_region validation check to @sync-engine
```

In the resulting thread, look for `baton_delegate_task` on the first reply and `baton_complete_task` on the peer's reply. Hover over a tool label for its summary.

> “This is a new task about the token. We can inspect who requested it, who replied and what Baton saved. The tool calls here run inside the server. A completion report doesn't prove a code change or settle Telemetry's separate question.”

## 2:25–3:00 · Explain the design choice

Open **Parallel Pods Graph** on the left rail. Point to the Auth and Sync pods, then return to the [request flow](docs/ARCHITECTURE.md#1-a-message-becomes-a-peer-handoff) if someone wants the implementation.

> “One API and one SQLite workspace let the dashboard and command-line clients share decisions. The server limits the automatic relay to one further round. After a dependency changes, I use Recompile because its consumer's cached handoff can still contain the old contract.”

If the thread does not appear, check **Auto-reply @agents** and the channel before sending another request. [The reviewer walkthrough](docs/REVIEWER_WALKTHROUGH.md) explains what to inspect in the API response and how the disk-based regression differs.
