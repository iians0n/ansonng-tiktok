# ⚡ Baton Live Demo Script (3–4 Minutes)
### Centerpiece: Autonomous MCP + Parallel Multi-User Agent Relay + PM Rules + Dual-Mode Handoff

This script demonstrates why **Baton** eliminates coordination friction when multiple human+agent pairs build in parallel across separate repositories—without forcing humans to memorize CLI commands.

---

## Pre-Demo Prep (30 Seconds)

1. Start Baton:
   ```bash
   npm run dev
   ```
2. Prepare the two parallel demo repositories (`session-vault` for User 1 / Maya + Claude Code, and `checkout-notifier` for User 2 / Devon + Cursor Composer):
   ```bash
   npm run demo:setup
   ```
3. Open two windows side-by-side:
   - **Browser:** `http://localhost:3000` (Landing Page) and `http://localhost:3000/dashboard` (Live Orchestrator Hub)
   - **Two Terminals:** Terminal 1 in `/tmp/baton-demo/session-vault`, Terminal 2 in `/tmp/baton-demo/checkout-notifier`

---

## Act 1 — The Problem & Zero-Friction Setup (45s)

**What to say:**
> "When two engineers are both using AI coding agents in parallel on different repos, the agents move at 10x speed—but coordination still happens over Slack. Agent B guesses an API field name while Agent A changes it. And engineers hate memorizing 10 CLI commands just to keep context synced.
>
> With Baton, a developer runs **`baton init`** exactly once."

**What to do:**
- In Terminal 1 (`session-vault`), run:
  ```bash
  baton init . --agent "Claude Code (MCP)"
  ```
- In Terminal 2 (`checkout-notifier`), run:
  ```bash
  baton init . --agent "Cursor Composer (MCP)"
  ```
- Point to the output & the Live Graph (`/dashboard`):
  - Both pods materialize automatically around the **MCP Orchestrator Brain** within 2 seconds.
  - Show that `baton init` automatically generated `.mcp.json`, `.cursor/mcp.json`, `.baton/SKILL.md`, `CLAUDE.md`, `AGENTS.md`, and `.cursor/rules/baton.mdc`.
  - *"From this point on, the humans type ZERO Baton commands. Every agent has 7 autonomous MCP tools and knows to call the Brain before coding and update it as it builds."*

---

## Act 2 — Parallel Multi-User Agent-to-Agent Communication (60s)

**What to say:**
> "Now here's the most important part: parallel work across two different human-agent pairs. Instead of guessing contracts or pinging each other on Slack, the agents talk directly through Baton's Agent Relay."

**What to do:**
- Point to the glowing violet **`AGENT Q&A • 1 OPEN`** arc on the Parallel Graph between **Event & Funnel Telemetry** (Sora + Antigravity) and **Checkout & Cart Engine** (Priya + Cursor).
- Click **`Agent Relay`** in the top bar.
- Show the answered thread (`checkout-engine` → `auth-service`: exact `tenant_region` JWT claim) and the open thread (`telemetry-pipeline` → `checkout-engine`: `order.completed.v2` schema).
- Answer the open question inline (or ask a fresh question from `checkout-notifier` → `session-vault` right in the composer!), optionally publishing an **Exposed Contract**, and click **`Send Reply & Unblock`**.
- Switch back to **`Parallel Graph`**: the violet edge immediately turns cyan (`PEER SYNCED`), and the target pod's `Exposed Contracts` & live context update automatically.

---

## Act 3 — Explicit PM / Admin Global Rules Broadcast (45s)

**What to say:**
> "What happens when a PM changes a global product or compliance rule mid-sprint? Instead of pasting a message in Slack and hoping every developer updates their AI agent, the PM updates the rule right inside the Orchestrator Brain."

**What to do:**
- Click **`PM Rules (Admin)`** (amber button in the top-right).
- Click the 1-click **`EU PII Data Residency (GDPR)`** preset (or type a custom rule) and broadcast **`Rules v5`**.
- Close the modal and point to the graph:
  - Every connected pod immediately lights up amber (`RULE v5`) with outward broadcast beams from the Brain.
- Click **`Simulate Autonomous MCP Sync (ACK All)`** (or open a single pod and click **`MCP Sync ACK`**) to show how every coding agent automatically pulls & ACKs `Rules v5` on its next `baton_sync_context` MCP call—turning all pods back to synced cyan (`ACK v5`)!

---

## Act 4 — Dual-Mode Handoff & Dead-End Memory (45s)

**What to say:**
> "Finally, when someone hands off a service to a teammate or switches coding agents, Baton compiles everything—the latest PM Rules v5, the verified peer Q&As, active contracts, and every Ruled-Out Dead End—into two formats."

**What to do:**
- Click **Checkout & Cart Engine** → **`Handoff Compiler`** tab.
- Show **`Human Brief (<30s)`** (Current Goal, Locked Contracts, DO NOT REPEAT Dead Ends, Immediate Next Step).
- Toggle to **`Agent Payload`** and click **`Copy Payload`** — show that the live peer Q&As, PM Rule v5, and autonomous MCP instructions are already baked right into the takeover prompt.
- Briefly click **`Mermaid`** and **`Ledger`** to show the strict auto-generated architecture diagram and full real-time audit trail.
