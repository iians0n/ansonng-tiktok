# Baton Testing & Regression Guide

> **Purpose:** Every time you add a feature, refactor a route, or update the CLI/MCP server, run `npm test` to guarantee **zero regressions** across all functionality, security boundaries, and edge cases.

---

## 1. Quick Commands

| Command | What It Runs | Isolation |
| :--- | :--- | :--- |
| `npm test` (or `npm run test:regression`) | Runs **all 29 tests** across the core, edge-case, auth, and agent-collaboration suites | Isolated ports (`3199` & `3198`) + isolated temp SQLite DBs |
| `npm run test:core` | Runs the 11 core full-stack functionality & regression tests in `tests/baton.test.mjs` | Port `3199`, temp DB |
| `npm run test:edge` | Runs the 11 deep edge-case, security & protocol tests in `tests/edge-cases.test.mjs` | Port `3198`, temp DB |
| `npm run build && npm run typecheck && npm test` | Full CI gate: Next.js production build + strict TypeScript check + all automated tests | Safe to run anytime |

> **Note:** Both test suites spawn an isolated Next.js server with `OPENAI_API_KEY=""`, `GEMINI_API_KEY=""`, `ANTHROPIC_API_KEY=""`, and a fresh temp `BATON_DB_PATH`, and automatically clean up all temp repos and databases on exit — your live `data/baton.db` is never touched.

---

## 2. Test Inventory — What Each File & Test Verifies

### File 1: `tests/baton.test.mjs` (11 Core Functionality & Regression Tests)

| # | Test Name | Category | What It Tests |
| :- | :--- | :--- | :--- |
| 1 | `baton init --dry-run scans depth-5 nested @intent comments, deduplicates README on macOS, preserves pipes in commits, and caps skeleton depth <= 3` | Regression + CLI | Verifies deep nested source scan, string-literal exclusion, macOS case-insensitive `README.md` deduplication, `|` characters inside Git commit messages, `.tsbuildinfo` exclusion, and directory tree depth `<= 3`. |
| 2 | `Landing page (/), live workspace (/dashboard), and legacy /?node= redirect all work cleanly` | Functionality | Confirms HTTP `200` on `/` and `/dashboard` plus `307`/`308` redirect from `/?node=auth-service` to `/dashboard?node=auth-service`. |
| 3 | `GET /api/state seeds 5 parallel pods, peer messages, edges, events, and valid Mermaid diagram` | Functionality | Confirms baseline `real_repos` seeding: 5 pods, Spaces, chat threads, peer messages, edges, valid `flowchart TD` Mermaid, and honest `llmStatus.configured: false`. |
| 4 | `OpenMeld-style Spaces, @Baton Brain live reply, Thread replies, and MCP baton_post_space_message work end-to-end` | Functionality | Creates a Space, triggers automatic `@Baton Brain` response, appends threaded replies, and verifies `POST /api/spaces/agent-respond` cites real pod files & contracts from SQLite. |
| 5 | `Malformed JSON returns 400 across all POST routes and unconfigured Live API returns 400 without faking` | Edge Case + Security | Confirms 7 core POST endpoints return `400` on invalid JSON and `mode: "live"` returns honest `400 LIVE_API_NOT_CONFIGURED` when no API key is set. |
| 6 | `Mermaid generator strips XSS payloads from onboarded owner & repoName` | Security Regression | Onboards a repo containing `<script>` and `<img onerror=...>` payloads and verifies they are stripped from `mermaidDiagram`. |
| 7 | `Stable node ordering prevents node teleporting after mutations` | Regression | Logs a dead end on a pod and verifies `nodes` keep exact radial ordering (`ORDER BY created_at ASC, rowid ASC`). |
| 8 | `PM / Admin Rules API adds, edits, and deletes rules, bumps contextVersion, marks all pods rule_update, and broadcasts message` | Functionality | Exercises full `add` (`v4 -> v5`), `update` (`v5 -> v6`), and `delete` (`v6 -> v7`) rule lifecycle, status propagation, and `rule_broadcast` creation. |
| 9 | `Zero-friction baton init wires .mcp.json, .cursor/mcp.json, .baton/SKILL.md, CLAUDE.md, AGENTS.md & .cursor/rules/baton.mdc preserving user content` | Functionality + Regression | Verifies pre-existing `.mcp.json` servers (e.g. `github`) and custom `CLAUDE.md` content survive `baton init`, all Skill files are created, and a live `baton_init` announcement posts to Space chat. |
| 10 | `Autonomous 7-Tool MCP Server: sync auto-ACKs PM rules v5, publish updates Brain live, Pod B asks Pod A & Pod A replies live, and Handoff includes Q&A + dead ends` | End-to-End MCP | Spawns real `cli/baton-mcp.mjs` over stdio JSON-RPC 2.0 and tests all 8 tools (`initialize`, `tools/list`, `baton_list_pods`, `baton_sync_context`, `baton_ask_peer`, `baton_reply_peer`, `baton_publish_update`, `baton_log_dead_end`, `baton_get_handoff`, `baton_post_space_message`) including bidirectional Space `@mention` -> MCP sync -> threaded reply. |
| 11 | `Real local disk repos: 1-click connect, safe file reading + path-traversal blocking, live disk edit code scanning, and baton connect --once daemon` | End-to-End Real Disk | Creates 2 real Git repos via `POST /api/repos/connect { createDemo: true }`, reads live TypeScript files, rejects `../../etc/passwd` (`404`), edits `store.ts` on disk (`MAX_SESSION_TTL = 7200`), bumps PM Rules to `v5`, runs `baton connect --once`, and proves both `CLAUDE.md` auto-updates to `v5` AND the thread reply cites the newly edited line from disk. |

---

### File 2: `tests/edge-cases.test.mjs` (11 Deep Edge-Case, Security & Regression Tests)

| # | Test Name | Category | What It Tests |
| :- | :--- | :--- | :--- |
| 1.1 | `Empty non-git directory initializes cleanly without crashing` | Edge Case | `baton init --dry-run` on an empty folder with no `.git`, no `package.json`, and no files defaults safely (`branch: "main"`, empty arrays). |
| 1.2 | `Extracts annotations across TS, Python, SQL & YAML comments while ignoring binaries, node_modules, >160KB files & string literals` | Edge Case | Verifies `//`, `/* */`, `#`, and `--` comment extractors while skipping `node_modules`, `.png` binaries, `>160KB` source files, and tags inside string literals. |
| 1.3 | `baton mcp-config outputs valid parseable MCP JSON pointing to baton-mcp.mjs` | Functionality | Verifies `baton mcp-config --url ...` prints valid JSON with exact `baton-mcp.mjs` script path and server URL. |
| 2.1 | `Security regression: blocks symlink file escape, symlink dir escape, ../ traversal, and absolute paths on GET /api/repos/files` | Security Regression | Creates real symlinks pointing outside `repoPath` (`evil-link.ts -> ../secret.txt` and `parent-link -> ..`), verifies ALL escape attempts (`evil-link.ts`, `parent-link/secret.txt`, `../secret.txt`, `../../etc/passwd`, `/etc/passwd`) return `404`, and verifies `>24KB` files safely return `truncated: true`. |
| 2.2 | `POST /api/repos/connect and GET /api/repos/files validate missing/nonexistent paths & non-disk pod fallback` | Edge Case | Tests `400` on missing/nonexistent/file-not-dir `repoPath`, `400`/`404` on invalid `nodeId` queries, and graceful `connectedOnDisk: false` fallback for metadata-only seeded pods. |
| 2.3 | `Regression: repeated baton init is idempotent (no duplicate markers), preserves custom notes above/below, and COALESCE keeps repo_path across MCP sync & rule bumps` | Regression + CLI | Runs `baton init` twice confirming zero duplicate `BATON:START` blocks and intact custom text above/below; bumps PM rules + syncs + publishes confirming `COALESCE` preserves `repoPath`; confirms `searchLiveRepoCode` ranks `src/tags/normalizer.ts` ahead of `README.md`; exercises `baton status`, `baton dead-end`, and `baton handoff --agent --write`. |
| 3.1 | `Malformed JSON & missing fields return 400 and unknown IDs return 404 across all Space, Repo, Rule & Peer APIs` | Edge Case | Verifies strict `400` input validation and `404` missing-resource guards across all remaining API endpoints (`/api/spaces`, `/api/spaces/messages`, replies, `agent-respond`, `repos/connect`, `node/ruled-out`, `messages/[id]/reply`, `admin/rules`, `context`, `mcp/sync`, `mcp/publish`, `handoff`). |
| 3.2 | `Empty workspace (Clean Slate) handles state, Mermaid, honest 404 on agent-respond, and fresh onboarding smoothly` | Edge Case | Resets workspace to `seedProfile: "empty"` (`0` pods), confirms valid Mermaid, confirms `404` on `agent-respond`, and proves greenfield onboarding immediately restores full functionality. |
| 3.3 | `Regression: multi-pod same-agent disambiguation routes @Repo Alpha strictly to repo-alpha and deduplicates contracts` | Regression | Connects two repos both running `Claude Code (MCP)`, proves case-insensitive contract deduplication, and confirms `@Repo Alpha` routes strictly to `repo-alpha` without colliding with `repo-beta`. |
| 4.1 | `Stdio MCP server handles ping, notifications, unknown method (-32601), unknown tool (isError), malformed noise recovery, and UTF-8 Content-Length framing` | Protocol Edge Case | Tests JSON-RPC 2.0 resilience over stdio: silent notifications, recovering from non-JSON garbage lines, `ping`, `-32601`, `isError: true`, and exact UTF-8 byte-counted LSP `Content-Length` framing with multi-byte emojis (`⚡🚀`). |
| 4.2 | `Parallel Gemini + Codex repos: baton connect answers direct peer-relay questions from disk AND auto-re-initializes seamlessly after a Brain reset` | End-to-End Recovery | Initializes two parallel repos (`Gemini` + `Codex`), sends a Peer Relay question from Codex to Gemini, verifies `baton connect --once` answers directly from Gemini's live disk code (`MAX_NOTE_TAGS = 8`), wipes the Brain to `empty`, and verifies `baton connect --once` detects `404` and auto-re-registers seamlessly. |

---

## 3. Expected Output (`npm test`)

Running `npm test` should exit with **code `0`** and report **29 passed, 0 failed**:

```text
> baton@3.0.0 test
> node --test tests/*.test.mjs

▶ Baton CLI Extractor & Regression Suite
  ✔ baton init --dry-run scans depth-5 nested @intent comments, deduplicates README on macOS, preserves pipes in commits, and caps skeleton depth <= 3
✔ Baton CLI Extractor & Regression Suite
▶ Baton Full-Stack Autonomous MCP, Peer Relay & PM Rules Suite
  ✔ Landing page (/), live workspace (/dashboard), and legacy /?node= redirect all work cleanly
  ✔ GET /api/state seeds 5 parallel pods, peer messages, edges, events, and valid Mermaid diagram
  ✔ OpenMeld-style Spaces, @Baton Brain live reply, Thread replies, and MCP baton_post_space_message work end-to-end
  ✔ Malformed JSON returns 400 across all POST routes and unconfigured Live API returns 400 without faking
  ✔ Mermaid generator strips XSS payloads from onboarded owner & repoName
  ✔ Stable node ordering prevents node teleporting after mutations
  ✔ PM / Admin Rules API adds, edits, and deletes rules, bumps contextVersion, marks all pods rule_update, and broadcasts message
  ✔ Zero-friction baton init wires .mcp.json, .cursor/mcp.json, .baton/SKILL.md, CLAUDE.md, AGENTS.md & .cursor/rules/baton.mdc preserving user content
  ✔ Autonomous 7-Tool MCP Server: sync auto-ACKs PM rules v5, publish updates Brain live, Pod B asks Pod A & Pod A replies live, and Handoff includes Q&A + dead ends
  ✔ Real local disk repos: 1-click connect, safe file reading + path-traversal blocking, live disk edit code scanning, and baton connect --once daemon
✔ Baton Full-Stack Autonomous MCP, Peer Relay & PM Rules Suite
▶ Suite 1 — CLI Extractor & Comment Parsing Edge Cases
  ✔ 1.1 Empty non-git directory initializes cleanly without crashing
  ✔ 1.2 Extracts annotations across TS, Python, SQL & YAML comments while ignoring binaries, node_modules, >160KB files & string literals
  ✔ 1.3 baton mcp-config outputs valid parseable MCP JSON pointing to baton-mcp.mjs
✔ Suite 1 — CLI Extractor & Comment Parsing Edge Cases
▶ Suites 2–4 — Full-Stack Edge Cases, Security & Regressions
  ✔ 2.1 Security regression: blocks symlink file escape, symlink dir escape, ../ traversal, and absolute paths on GET /api/repos/files
  ✔ 2.2 POST /api/repos/connect and GET /api/repos/files validate missing/nonexistent paths & non-disk pod fallback
  ✔ 2.3 Regression: repeated baton init is idempotent (no duplicate markers), preserves custom notes above/below, and COALESCE keeps repo_path across MCP sync & rule bumps
  ✔ 3.1 Malformed JSON & missing fields return 400 and unknown IDs return 404 across all Space, Repo, Rule & Peer APIs
  ✔ 3.2 Empty workspace (Clean Slate) handles state, Mermaid, honest 404 on agent-respond, and fresh onboarding smoothly
  ✔ 3.3 Regression: multi-pod same-agent disambiguation routes @Repo Alpha strictly to repo-alpha and deduplicates contracts
  ✔ 4.1 Stdio MCP server handles ping, notifications, unknown method (-32601), unknown tool (isError), malformed noise recovery, and UTF-8 Content-Length framing
  ✔ 4.2 Parallel Gemini + Codex repos: baton connect answers direct peer-relay questions from disk AND auto-re-initializes seamlessly after a Brain reset
✔ Suites 2–4 — Full-Stack Edge Cases, Security & Regressions
…
ℹ tests 29
ℹ suites 6
ℹ pass 29
ℹ fail 0
```

### Replay without the recorded fixture

`tests/replay-fallback.test.mjs` starts the production build in a temporary directory without the recorded fixture, confirms the handoff is labeled **local deterministic synthesis**, then restarts against the same temporary SQLite database and verifies the persisted handoff is reused. It does not use live model credentials or the reviewer's project files.
