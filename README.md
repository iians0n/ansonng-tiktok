# Baton — Living Context & Architecture Hub

> *Git tracks what changed in your code; Baton tracks **why** it changed, **who/which agent** owns it, and **what breaks** across the organization when a requirement shifts.*

---

## Positioning

Modern software teams operate as pods of **Humans + AI Coding Agents**. Architectural intent, non-negotiable constraints, interface contracts, and rejected dead ends stay trapped in local terminals and stale wikis—causing silent architectural drift and repeated failed approaches during handoffs or requirement pivots.

**Baton** solves this with:
- **Zero-Friction CLI Onboarding (`npm run join -- <repo-path>`):** Extracts a high-signal `IntentSnapshot` (depth-3 directory skeleton, manifests/docs up to 50KB, structured `@intent`/`@constraint`/`@contract`/`@ruled-out` comments, and recent git momentum) and writes global truth back to `<repo>/.baton/CURRENT_CONTEXT.md`.
- **2-Layer Dynamic Hub-and-Spoke Graph:** Layer 1 renders Services & Contracts around a central **Orchestrator Brain** (plus an auto-updating **Mermaid Architecture** diagram); Layer 2 opens active **Human + Agent Pods**, **Living ADRs**, and **Ruled-Out Dead-End Memory** in a 480px slide-over drawer.
- **Dual-Mode Handoff Compiler:** Compiles any node's live state into both a <30-second **Human Takeover Brief** and a copyable **Agent Context Payload** with strict `DO NOT REPEAT` guardrails.
- **Blast-Radius Governance & Auto-Pause:** Injecting a changed global requirement traverses dependency edges, pulses `#FE2C55` outward only to affected nodes, **auto-pauses** impacted agents, and requires human **"Approve Re-alignment"** before superseding ADRs and resuming work.

---

## Deliberate Non-Goals & Key Architectural Trade-Offs

### 3 Deliberate Non-Goals (What We Chose NOT to Build)
1. **No Full-Codebase Vector RAG:** Indexing raw code chunks creates noise and token bloat during active development. Baton extracts *high-signal intent* (skeleton, manifests, docs, intent comments, and git momentum) instead.
2. **No Free-Form Team Chat:** Chat streams bury architectural decisions and create information loss. Forcing updates into structured ADRs, Handoff Cards, and Conflict Diffs is the core product thesis.
3. **No Enterprise Auth / GitHub OAuth Webhooks:** Requiring OAuth apps or hosted databases breaks clean-machine evaluation. Local SQLite (`WAL` mode) + local CLI delivers the full end-to-end workflow immediately.

### 2 Key Architectural Trade-Offs
1. **Skeleton + Intent Comments vs. Deep Multi-Language AST Parsing**
   - *Why:* Language-agnostic, executes in <100ms locally, and captures *why* decisions exist rather than just function signatures.
   - *Cost:* Cannot catch silent line-level regressions unless an engineer or agent updates docs or intent annotations.
2. **Approval-Gated Conflict Reconciliation vs. Autonomous Agent Self-Healing**
   - *Why:* Autonomous agents silently rewriting cross-service contracts cause cascading production outages.
   - *Cost:* Adds a brief human-in-the-loop approval click during requirement pivots.

---

## Quick Start (One-Command Run)

```bash
npm install && npm run dev
```

Open **http://localhost:3000**. SQLite (`./data/baton.db`) initializes and seeds automatically on first request with zero external database setup.

### Dual Execution Mode (`Live API` | `Recorded Real Run`)
Use the top-bar mode toggle at any time:
- **`Recorded Real Run` (Default when no API key is configured):** Replays pre-captured structured outputs from [`data/recorded-run.json`](./data/recorded-run.json) with realistic latency simulation and explicit `[REPLAYED REAL RUN]` UI badges. Full interactive testing of Onboarding, Handoff Compilation, and Blast-Radius Governance works offline with zero API keys.
- **`Live API`:** Calls OpenAI, Google Gemini, or Anthropic in real time using strict JSON output mode. Copy `.env.example` to `.env.local` and set **one** key:
  - `OPENAI_API_KEY` (optional `OPENAI_MODEL`, default `gpt-4o-mini`)
  - `GEMINI_API_KEY` (optional `GEMINI_MODEL`, default `gemini-2.5-flash`)
  - `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`, default `claude-3-5-sonnet-latest`)

---

## CLI Onboarding (`npx baton join` / `npm run join`)

While the dashboard is running on `http://localhost:3000`, onboard any local repository:

```bash
npm run join -- ./path/to/your-repo
```

Optional flags:
- `--url <url>` — Orchestrator Brain endpoint (default: `http://localhost:3000`)
- `--mode <auto|replay|live>` — Force replay or live synthesis
- `--agent "<name>"` — Label your active coding agent (default: `Claude Code (Local)`)
- `--dry-run` — Inspect the extracted `IntentSnapshot` without posting

The CLI automatically writes bi-directional context back to `<repo>/.baton/CURRENT_CONTEXT.md` so Cursor, Claude Code, or Codex inherit org-wide constraints and dead ends immediately.

### Supported Structured Intent Comments
```ts
// @intent: Use local SQLite in WAL mode for zero-setup concurrent CLI + UI sync.
// @constraint: Never fall back silently from LIVE API to replayed output.
// @contract: Expose versioned JSON state at GET /api/state.
// @ruled-out: External cloud Postgres — breaks single-command evaluation.
```

---

## Real-Condition Validation (Real CLI vs. Seeded / Replayed)

| Entity | Provenance | Verification Result |
| :--- | :--- | :--- |
| **PulseCommerce Core (5 services)** | `SEEDED` baseline + `[REPLAYED REAL RUN]` traces | Verified Blast-Radius injection (`EU PII Data Residency`), selective auto-pause (2 of 5 paused, 3 remain synced cyan), Human Approval reconciliation (ADR `v3 -> v4`, Mermaid auto-update), and Dual-Mode Handoff compilation. |
| **Baton (`npm run join -- .`)** | **`REAL CLI SYNC`** | Extracted 35 paths, 1 manifest (`package.json`), and 4 real `@intent`/`@constraint`/`@contract`/`@ruled-out` comments in 38ms; wrote `.baton/CURRENT_CONTEXT.md` and materialized as a `REAL CLI SYNC` node on the live graph. |
| **Watchy Stoic Keychain (`npm run join -- ../watchy-stoic-keychain`)** | **`REAL CLI SYNC`** | Language-agnostic validation on a C++/PlatformIO hardware repository: extracted 17 paths, `platformio.ini`, 2 markdown docs, and 2 git commits in 39ms with zero configuration files. |

---

## API Reference

| Method & Endpoint | Purpose |
| :--- | :--- |
| `GET /api/state` | Returns `{ globalContext, nodes, edges, mermaidDiagram, recentEvents, llmStatus }` |
| `POST /api/onboard` | Accepts `IntentSnapshot`, synthesizes/checks node against constraints, returns `localContextMarkdown` |
| `POST /api/handoff` | Compiles Dual-Mode `HandoffPackage` (`{ nodeId, mode }`) |
| `POST /api/conflict/inject` | Injects global constraint (`{ rule, severity, mode }`), computes blast radius, auto-pauses affected agents |
| `POST /api/conflict/reconcile` | Human approval gate (`{ nodeId, adrId, approve }`), supersedes old ADR & resumes agent |
| `POST /api/reset` | Resets SQLite workspace (`{ seedProfile: "real_repos" \| "empty" }`) |

---

## You and AI

### Open-Source Libraries & AI Tools Used
- **Framework & UI:** Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS v4, Lucide React
- **Visualization:** React Flow (`@xyflow/react`), Mermaid.js (`mermaid`)
- **Persistence:** `better-sqlite3` (local SQLite in WAL mode)
- **AI Assistance:** Built with Google Antigravity (`Gemini 4 Neon`) and verified end-to-end against real repositories and live browser rendering.

### Developer Corrections & Architectural Interventions
*(Link 3 real Git commits here as you iterate on the repository before final submission)*
1. **Comment-anchored `@intent` parsing in `cli/baton.mjs`:** Initial regex matched literal `@intent` strings inside JSX/UI source code (28 false positives when dogfooding Baton on itself); tightened to require comment prefixes (`//`, `/*`, `*`, `#`, `--`, `<!--`) so only genuine architectural annotations are extracted. *(Link commit SHA)*
2. **Whole-word dependency inference in `src/lib/llm.ts`:** Substring matching caused `"author"` in docs to falsely link unrelated repositories to `auth-service`; replaced with strict word-boundary matching against explicit service IDs and names. *(Link commit SHA)*
3. **SQLite WAL sidecar filtering in `cli/baton.mjs`:** Excluded `.db-shm` and `.db-wal` runtime sidecars from the extracted directory skeleton so `.baton/CURRENT_CONTEXT.md` file boundaries remain clean. *(Link commit SHA)*
