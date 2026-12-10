# Baton Live 3-Minute Interview Demo Script

> **Goal:** Make the **Problem → Silent Drift Failure Mode → Baton Fix** unmistakably obvious using **2 live terminals + the Baton Web UI** side-by-side.

---

## Pre-Demo Prep (15 seconds before screen share)

1. Ensure Baton is running (`npm run dev` → Landing page at **http://localhost:3000**, Live Workspace at **http://localhost:3000/dashboard**).
2. Run one command to create clean demo repos and reset the workspace:
   ```bash
   npm run demo:setup
   ```
3. Arrange one screen cleanly:
   - **Left 60%:** Chrome at `http://localhost:3000/dashboard` (5 cyan services around `Orchestrator Brain CTX v4`). *(Or start at `http://localhost:3000` for a 10-second pitch on the landing page, then click **Launch Live Workspace**!)*
   - **Top-Right 40% (Terminal 1 — Agent 1: Claude Code / Maya):** `cd /tmp/baton-demo/session-vault`
   - **Bottom-Right 40% (Terminal 2 — Agent 2: Cursor Composer / Devon):** `cd /tmp/baton-demo/checkout-notifier`

---

## Act 0 — The Hook (20s)

> **Voiceover:**
> *"Modern engineering teams operate as pods of humans plus multiple AI coding agents—Claude Code, Cursor, Codex. Git tracks **what** changed in source code, but not **why** a decision was made, what approaches already failed, or what breaks across other services when a product requirement shifts. Baton is a Living Context & Architecture Hub that keeps humans, agents, and terminals physically aligned."*

---

## Act 1 — Zero-Friction Onboarding & Native Agent Rule Sync (40s)

**Terminal 1 (`session-vault` — Agent 1 / Claude Code):**
```bash
cat src/sessions/store.ts
baton join --owner "Maya Lin" --agent "Claude Code (Local)" --hook
```

- **Point out in Terminal 1:**
  - Zero config files. Extracts `@intent`, `@contract`, and `@ruled-out` (`localStorage` XSS dead end) in `<50ms`.
  - Automatically writes `.baton/CURRENT_CONTEXT.md` **AND** native rule blocks into **`CLAUDE.md`**, **`AGENTS.md`**, and **`.cursor/rules/baton.mdc`** so coding agents read Baton truth automatically on every prompt.
  - Installs a non-destructive Git pre-commit guard (`--hook`).
- **Point out in Baton UI:**
  - `Session Vault` materializes live within 2 seconds (`REAL CLI SYNC`), automatically linked to `Auth & Identity Service`.
  - Click **`Session Vault`** → click **`Approve Node`** (turns cyan `SYNCED`).

**Start Live Guard in Terminal 1:**
```bash
baton watch
```

---

## Act 2 — The "Aha!" Moment: Requirement Pivot, Live Auto-Pause & Physical Enforcement (60s)

> **Voiceover:**
> *"Now watch what usually causes a 2,000-line broken PR when an AI agent doesn't know requirements just changed: legal mandates GDPR EU PII residency."*

**In Baton UI:**
1. Click red **`Inject Requirement Change`** → keep **`EU PII Data Residency (GDPR)`** (`Hard Constraint`) → click **`Inject & Analyze Blast Radius`**.

**Point to BOTH UI & Terminal 1 at the exact same moment:**
- **In Baton UI:** Crimson `#FE2C55` shockwaves auto-pause **only 3 of 6** impacted services (`Auth`, `Telemetry`, and Agent 1's `Session Vault`). The other 3 services (`Gateway`, `Checkout`, `Ledger`) stay cyan and keep shipping.
- **In Terminal 1 (`baton watch`):** Immediately flashes the full-width red **`⛔ AGENT AUTO-PAUSED — BLAST RADIUS DETECTED (CONTEXT v5)`** banner, writes `.baton/PAUSE.lock`, and updates `CLAUDE.md` with a hard `STOP` notice!

**Prove the physical enforcement (optional 10s killer beat — hit `Ctrl+C` in Terminal 1 or open a sub-pane):**
```bash
baton check
```
- **Interviewer sees:** `✖ BLOCKED: Service 'Session Vault' is AUTO-PAUSED by Orchestrator Brain (Context v5)` with exit code `1` (meaning even a `git commit` is blocked!).
*(Restart `baton watch` if you want them to see the live cyan unlock banner next!)*

**In Baton UI (Human-in-the-Loop Governance):**
1. Click **`Reconcile Session Vault →`** in the top red banner.
2. Point out: *"AI detects the conflict and drafts a migration proposal, but never silently rewrites production contracts—a human stays in the loop."*
3. Click **`Edit`** → refine to `"Partition EU buyer session audit logs into an isolated eu-central-1 Aurora cell; store only SHA-256 subject routing keys globally."` → click **`Approve Custom Resolution`**.
4. `Session Vault` flips back to cyan **`SYNCED`** (`v1 SUPERSEDED → v2 ACTIVE`), and **Terminal 1 flashes cyan `✓ AGENT RESUMED` and removes `.baton/PAUSE.lock`!**

---

## Act 3 — Lossless Handoff to Agent 2 (Different Agent!) (55s)

> **Voiceover:**
> *"Now Agent 1 hits a performance dead end and rotates off. A completely different engineer and agent—Devon using Cursor Composer—needs to build downstream without repeating Maya's mistakes."*

**Terminal 1 (Agent 1 logs dead end directly from terminal):**
```bash
baton dead-end "Cross-region read-replica write forwarding" --reason "Added 190ms p99 write jitter across Atlantic"
```

**Terminal 2 (`checkout-notifier` — Agent 2 / Cursor Composer):**
```bash
baton join --owner "Devon Brooks" --agent "Cursor Composer" --hook
baton handoff session-vault --human
baton handoff session-vault --agent --copy
```

- **Point out in Terminal 2:**
  - `checkout-notifier` auto-links to **both** `Checkout & Cart Engine` AND Agent 1's `Session Vault (SYNCED)`.
  - `.cursor/rules/baton.mdc` and `.baton/CURRENT_CONTEXT.md` **automatically inherit Context `v5` (EU PII Residency)** without anyone copy-pasting Slack messages.
  - `baton handoff session-vault --human` gives Devon a `<30s` brief with the newly approved `v2` EU-Central contract + **both** dead ends.
  - `--agent --copy` puts the strict machine prompt with `DO NOT REPEAT` guardrails straight on the clipboard for Cursor.

**Optional 10s Bonus Beat (If Interviewer Asks About Autonomous Agent Tool-Use):**
```bash
baton mcp-config
```
> *"And if teams don't even want to run CLI commands, Baton ships a zero-dependency stdio MCP server (`baton mcp`) exposing `baton_check_status`, `baton_get_context`, `baton_get_handoff`, and `baton_log_dead_end` so Claude Code and Cursor can query the Brain autonomously before editing a single file."*

---

## Act 4 — Closing (15s)

Click **`Mermaid`** (auto-updated strict SVG architecture diagram) and **`Ledger`** (immutable timeline of Agent 1, Human, and Agent 2).

> **Closing line:**
> *"Git tracks what changed in code; Baton tracks **why** it changed, **which human or agent** owns it, and **what breaks** across the org when a requirement shifts."*
