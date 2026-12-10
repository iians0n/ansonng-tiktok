# Baton — Living Context & Architecture Hub

> *Git tracks what changed in your code; Baton tracks **why** it changed, **who/which agent** owns it, and **what breaks** across the organization when a requirement shifts.*

---

## Positioning

Modern software teams operate as pods of **Humans + AI Coding Agents**. Architectural intent, non-negotiable constraints, interface contracts, and rejected dead ends stay trapped in local terminals and stale wikis—causing silent architectural drift and repeated failed approaches during handoffs or requirement pivots.

**Baton** solves this with:
- **Zero-Friction CLI Onboarding (`npm run join -- <repo-path>`):** Extracts a high-signal `IntentSnapshot` (depth-3 directory skeleton, deep depth-8 source annotation scan for `@intent`/`@constraint`/`@contract`/`@ruled-out`, deduplicated manifests/docs up to 50KB UTF-8, and recent git momentum) and writes global truth back to `<repo>/.baton/CURRENT_CONTEXT.md`.
- **2-Layer Dynamic Hub-and-Spoke Graph:** Layer 1 renders draggable Services & Contracts around a central **Orchestrator Brain** (plus an auto-updating strict-sandboxed **Mermaid Architecture** diagram); Layer 2 opens active **Human + Agent Pods**, **Living ADRs**, and **Ruled-Out Dead-End Memory** in a 480px slide-over drawer.
- **Dual-Mode Handoff Compiler:** Compiles any node's live state into both a <30-second **Human Takeover Brief** and a copyable **Agent Context Payload** with strict `DO NOT REPEAT` guardrails.
- **Blast-Radius Governance & Auto-Pause:** Injecting a changed global requirement traverses dependency edges, pulses `#FE2C55` outward only to affected nodes on hard constraints (or `#F59E0B` advisory flags on soft constraints), **auto-pauses** impacted agents, and requires human **"Approve Re-alignment"** (with inline custom resolution editing) before superseding ADRs and resuming work.

---

## Deliberate Non-Goals & Key Architectural Trade-Offs

### 3 Deliberate Non-Goals (What We Chose NOT to Build)
1. **No Full-Codebase Vector RAG:** Indexing raw code chunks creates noise and token bloat during active development. Baton extracts *high-signal intent* (skeleton, manifests, docs, intent comments, and git momentum) instead.
2. **No Free-Form Team Chat:** Chat streams bury architectural decisions and create information loss. Forcing updates into structured ADRs, Handoff Cards, and Conflict Diffs is the core product thesis.
3. **No Enterprise Auth / GitHub OAuth Webhooks:** Requiring OAuth apps or hosted databases breaks clean-machine evaluation. Local SQLite (`WAL` mode + `busy_timeout`) + local CLI delivers the full end-to-end workflow immediately.

### 2 Key Architectural Trade-Offs
1. **Skeleton + Intent Comments vs. Deep Multi-Language AST Parsing**
   - *Why:* Language-agnostic, executes in <100ms locally, and captures *why* decisions exist rather than just function signatures.
   - *Cost:* Cannot catch silent line-level regressions unless an engineer or agent updates docs or intent annotations.
2. **Approval-Gated Conflict Reconciliation vs. Autonomous Agent Self-Healing**
   - *Why:* Autonomous agents silently rewriting cross-service contracts cause cascading production outages.
   - *Cost:* Adds a brief human-in-the-loop approval click during requirement pivots.

---

## Quick Start (One-Command Run)

Requires Node.js `>= 20`.

```bash
npm install && npm run dev
```

Open **http://localhost:3000** for the interactive product landing page, or **http://localhost:3000/dashboard** for the live workspace directly. SQLite (`./data/baton.db`) initializes and seeds automatically on first request with zero external database setup.

### Run Automated Verification Tests

```bash
npm run typecheck && npm run build && npm test
```

`npm test` runs an 11-test automated regression suite (`tests/baton.test.mjs`) against an isolated temporary SQLite database covering CLI extraction, native agent rule syncing (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`), `baton pull` diffs, `baton check` physical pause/dead-end blocking, `baton mcp` stdio JSON-RPC tools, Mermaid XSS sanitization, stable node ordering, hard vs. soft constraints, Hold + custom resolution approval, post-reconcile handoff freshness, and non-destructive CLI re-onboarding.

### Dual Execution Mode (`Live API` | `Recorded Real Run`)
Use the top-bar mode toggle at any time:
- **`Recorded Real Run` (Default when no API key is configured):** Replays pre-captured structured outputs from [`data/recorded-run.json`](./data/recorded-run.json) with explicit `[REPLAYED REAL RUN]` badges for recorded scenarios and `[LOCAL DETERMINISTIC SYNTHESIS]` badges for offline local CLI synthesis/custom rules. Full interactive testing works offline with zero API keys.
- **`Live API`:** Calls OpenAI, Google Gemini, or Anthropic in real time using strict JSON output mode with 30s request timeouts and runtime schema sanitization. Copy `.env.example` to `.env.local` and set **one** key:
  - `OPENAI_API_KEY` (optional `OPENAI_MODEL`, default `gpt-4o-mini`)
  - `GEMINI_API_KEY` (optional `GEMINI_MODEL`, default `gemini-2.5-flash`)
  - `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`, default `claude-3-5-sonnet-latest`)

---

## CLI & MCP Agent Workflow (Baton CLI v2)

Link `baton` globally once (optional) so you can run `baton` cleanly from any repository directory:

```bash
npm link
```

While the dashboard is running on `http://localhost:3000`:

| Command | Purpose |
| :--- | :--- |
| `baton join [path] --agent "Claude Code" --hook` | Onboards repo, writes `.baton/CURRENT_CONTEXT.md`, auto-syncs managed blocks in **`CLAUDE.md`**, **`AGENTS.md`**, and **`.cursor/rules/baton.mdc`**, and installs a non-destructive Git pre-commit guard |
| `baton watch [path]` | Live terminal daemon — flashes red **`⛔ AGENT AUTO-PAUSED`** + writes `.baton/PAUSE.lock` on blast radius and cyan **`✓ AGENT RESUMED`** on human approval |
| `baton pull [path]` | Pulls latest global constraints & contracts and prints a colored **`v4 -> v5`** context diff while updating native agent rule files |
| `baton status [path]` | Instant terminal HUD showing service status, context drift (`UP TO DATE` vs `STALE`), and upstream dependency health |
| `baton check [path] [--staged]` | Physical alignment guard (`exit 1` if `PAUSED`, if diff violates hard EU residency, or if diff re-introduces a recorded `@ruled-out` dead end) |
| `baton handoff [nodeId] [--human \| --agent] [--copy] [--write]` | Compiles `<30s` Human Brief or strict copyable Agent Context Payload directly in the terminal |
| `baton dead-end "<approach>" --reason "<why>"` | Logs a Ruled-Out Dead End straight from the terminal and syncs local agent files |
| `baton mcp` / `baton mcp-config` | Zero-dependency stdio MCP server exposing `baton_list_services`, `baton_get_context`, `baton_check_status`, `baton_get_handoff`, and `baton_log_dead_end` |

### Live Two-Terminal Interview Demo
```bash
npm run demo:setup   # Creates clean Agent 1 & Agent 2 repos in /tmp/baton-demo/ and resets workspace
```
Follow the step-by-step 3-minute spoken walkthrough in [`DEMO_SCRIPT.md`](./DEMO_SCRIPT.md).

### Supported Structured Intent Comments
```ts
// @intent: Use local SQLite in WAL mode with busy_timeout for safe concurrent CLI + UI writes.
// @constraint: Never fall back silently from LIVE API to replayed output.
// @contract: All AI pipelines support dual LIVE API and RECORDED REAL RUN execution.
// @ruled-out: External cloud Postgres — breaks single-command evaluation.
```

---

## Real-Condition Validation (Real CLI vs. Seeded / Replayed)

| Entity | Provenance | Verification Result |
| :--- | :--- | :--- |
| **PulseCommerce Core (5 services)** | `SEEDED` baseline + `[REPLAYED REAL RUN]` traces | Verified Blast-Radius injection (`EU PII Data Residency` hard → 2/5 auto-paused, 3 remain cyan; soft → 2/5 advisory flagged, 0 paused), Human Approval reconciliation (`v3 SUPERSEDED → v4 ACTIVE`, Mermaid auto-update), and fresh post-reconciliation Dual-Mode Handoff compilation. |
| **Baton (`npm run join -- .`)** | **`REAL CLI SYNC`** (`[LOCAL DETERMINISTIC SYNTHESIS]`) | Extracted 36 paths, 1 manifest (`package.json`), 1 deduplicated doc (`README.md`), 4 genuine `@intent`/`@constraint`/`@contract`/`@ruled-out` comments across 32 scanned source files, and 4 real git commits in 77ms; wrote `.baton/CURRENT_CONTEXT.md`. |
| **Watchy Stoic Keychain (`npm run join -- ../watchy-stoic-keychain`)** | **`REAL CLI SYNC`** (`[LOCAL DETERMINISTIC SYNTHESIS]`) | Language-agnostic validation on a C++/PlatformIO hardware repository: extracted 17 paths, 1 manifest (`platformio.ini`), 1 deduplicated doc (`README.md`), and 2 git commits across 11 scanned source files in 75ms with zero config files. |

### Captured Real CLI Traces

```text
$ npm run join -- .

⚡ BATON Living Context Sync
Target: /path/to/baton
Extracted: 36 paths • 1 manifests • 1 docs • 4 @intent annotations (32 source files scanned) • 4 commits (77ms)

  Domain Node:   Baton (baton)
  Status:        PENDING REVIEW (REAL CLI SYNC)
  Pod:           iians0n + Claude Code (Local)
  ADRs / Dead:   3 Living ADR(s) • 1 Ruled-Out Dead End(s) • 0 Dependency Edge(s)
  Execution:     [LOCAL DETERMINISTIC SYNTHESIS] (Offline Replay Mode) (557ms total)
  Local Context: /path/to/baton/.baton/CURRENT_CONTEXT.md
  Inspect UI:    http://localhost:3000/?node=baton
```

```text
$ npm run join -- ../watchy-stoic-keychain

⚡ BATON Living Context Sync
Target: /path/to/home/.gemini/antigravity/scratch/watchy-stoic-keychain
Extracted: 17 paths • 1 manifests • 1 docs • 0 @intent annotations (11 source files scanned) • 2 commits (75ms)

  Domain Node:   Watchy Stoic Keychain (watchy-stoic-keychain)
  Status:        PENDING REVIEW (REAL CLI SYNC)
  Pod:           iians0n + Claude Code (Local)
  ADRs / Dead:   1 Living ADR(s) • 0 Ruled-Out Dead End(s) • 0 Dependency Edge(s)
  Execution:     [LOCAL DETERMINISTIC SYNTHESIS] (Offline Replay Mode) (557ms total)
  Local Context: /path/to/home/.gemini/antigravity/scratch/watchy-stoic-keychain/.baton/CURRENT_CONTEXT.md
  Inspect UI:    http://localhost:3000/?node=watchy-stoic-keychain
```

---

## API Reference

| Method & Endpoint | Purpose |
| :--- | :--- |
| `GET /api/state` | Returns `{ globalContext, nodes, edges, mermaidDiagram, recentEvents, llmStatus }` |
| `GET /api/context/[nodeId]` | Returns live node context, neighbor health, pause status, and freshly rendered `localContextMarkdown` |
| `POST /api/onboard` | Accepts `IntentSnapshot`, non-destructively merges/checks node, returns `localContextMarkdown` |
| `POST /api/handoff` | Compiles Dual-Mode `HandoffPackage` (`{ nodeId, mode, force? }`) with SQLite caching |
| `POST /api/conflict/inject` | Injects global constraint (`{ rule, severity, mode }`), computes surgical blast radius, auto-pauses on `hard` |
| `POST /api/conflict/reconcile` | Human approval gate (`{ nodeId, adrId, approve, customResolution? }`), supersedes old ADR & resumes agent |
| `POST /api/reset` | Resets SQLite workspace (`{ seedProfile: "real_repos" \| "empty" }`) |

---

## You and AI

### Open-Source Libraries & AI Tools Used
- **Framework & UI:** Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS v4, Lucide React
- **Visualization:** React Flow (`@xyflow/react`), Mermaid.js (`mermaid`)
- **Persistence:** `better-sqlite3` (local SQLite in WAL mode with `busy_timeout`)
- **AI Assistance:** Built and independently audited with Google Antigravity (`Gemini 4 Neon`), validated end-to-end with automated tests (`npm test`) and real repository onboarding.

### Specific Engineering Corrections & Architectural Interventions (Linked to Git Commits)
1. **Hardened Mermaid XSS escaping, non-destructive CLI re-onboarding, soft vs. hard governance & LLM validation (`2bc2828`):**
   - Rejected initial `securityLevel: "loose"` + raw label interpolation in Mermaid (Stored XSS risk from CLI metadata); replaced with strict label sanitization (`escapeMermaidLabel`), SQLite transactions + stable `created_at` ordering, whole-word scenario matching without blind `api-gateway` fallback, soft-constraint non-pausing semantics, non-destructive re-onboarding that preserves active conflicts & `pending_review`, and runtime LLM response sanitization with 30s timeouts.
2. **Decoupled deep `@intent` comment scanning from depth-3 tree & fixed macOS duplicate README harvest (`549b30c`):**
   - Caught that coupling comment grepping to the depth-3 directory walk silently missed depth-4/5 source files (`src/app/api/**/route.ts`), and that listing both `README.md` and `readme.md` harvested the same file twice on case-insensitive macOS APFS. Decoupled source scanning to depth 8, added canonical realpath deduplication, switched `git log` to `\x1f` separators, and enforced strict UTF-8 byte capping.
3. **Eliminated infinite Handoff retry storm, enabled React Flow node dragging & added custom resolution editing (`47d5a62`):**
   - Caught that `NodeContextDrawer`'s `useEffect` depending on `isCompilingHandoff` triggered an infinite request/toast loop when `/api/handoff` returned an error (e.g., Live API without key), and that controlled React Flow nodes lacked `onNodesChange`. Replaced with a per-node `idle | loading | ready | error` state machine with request-ID race guards, persisted dragged node coordinates across visibility-aware polls, switched Mermaid to `securityLevel: "strict"` + `htmlLabels: false`, and added inline custom resolution editing on conflicted ADRs plus a React `ErrorBoundary`.
