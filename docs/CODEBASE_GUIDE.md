# Baton Codebase Architecture & Ownership Guide (For Humans & AI Agents)

> **Purpose:** Read this file first to understand every layer of Baton at a glance — what each file handles, where data flows, **when to touch** a file, and **when NOT to touch** it. Every individual source file also contains its own top-of-file guide and line-by-line inline comments.

---

## 1. High-Level System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Local Developer Machine (Repo A: Gemini / Repo B: Codex / Claude)      │
│                                                                         │
│  cli/baton.mjs (CLI)         cli/baton-mcp.mjs (10-tool stdio MCP)       │
│  ├─ baton init .             ├─ baton_sync_context                      │
│  ├─ baton connect .          ├─ baton_publish_update                    │
│  ├─ baton status             ├─ baton_post_space_message                │
│  ├─ baton handoff            ├─ baton_ask_peer / baton_reply_peer       │
│  └─ baton dead-end           └─ baton_list_pods / dead_end / handoff    │
└──────────────────────────┬──────────────────────────────────────────────┘
                           │ HTTP JSON (http://localhost:3000/api/*)
                           ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Next.js 15 Full-Stack Brain (src/app/api/**)                           │
│  ├─ src/lib/db.ts          (SQLite WAL persistence + transactions)      │
│  ├─ src/lib/repo-reader.ts (Safe realpathSync disk reader + grep)       │
│  ├─ src/lib/llm.ts         (Live API / Local CLI / Live Disk synthesis) │
│  ├─ src/lib/mermaid.ts     (XSS-safe Mermaid flowchart generator)       │
│  └─ src/lib/seed.ts        (Deterministic 5-pod & empty seed profiles)  │
└──────────────────────────┬──────────────────────────────────────────────┘
                           │ 2s smart-fingerprinted polling + mutations
                           ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  4-Pane Light Fluid Functionalism Workspace (src/components/**)         │
│  ├─ SpacesSidebar (left rail + Spaces list + persona switcher)          │
│  ├─ SpaceChatView (messages, @mentions, Auto-reply, Local CLI toggle)   │
│  ├─ ContextHandoffTab (PM rules, Live Disk File Inspector, Handoffs)    │
│  ├─ ThreadPane (right slide-out thread + targeted agent runner)         │
│  ├─ MembersPane (far-right Organization + People & Agents tree)         │
│  └─ DynamicGraphView / MermaidView (topology & architecture diagrams)   │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. File-by-File Ownership Map ("When to Touch / When NOT to Touch")

### A. Configuration & CLI / MCP Layer

| File | What It Handles | Touch When… | Do NOT Touch When… |
| :--- | :--- | :--- | :--- |
| `next.config.ts` | Next.js build config (`devIndicators: false`, `serverExternalPackages: ["better-sqlite3"]`) | Adding native Node external packages or Next.js build flags | Changing app business logic or styles (never re-enable `devIndicators` — it overlaps the bottom-left persona avatar) |
| `cli/baton.mjs` | Zero-friction CLI (`init`, `connect`, `status`, `handoff`, `dead-end`, `mcp`, `mcp-config`), repo scanner, `.mcp.json` & Skill file writer, and live daemon bridge | Adding CLI flags/subcommands, updating auto-generated Skill instructions, or tuning `baton connect` polling/reply behavior | Changing server-side persistence or Web UI; keep `#!/usr/bin/env node` on line 1, depth cap `< 3`, and non-destructive `.mcp.json` / `CLAUDE.md` merging |
| `cli/baton-mcp.mjs` | Zero-dependency JSON-RPC 2.0 stdio MCP server exposing 8 autonomous tools (`baton_sync_context` … `baton_get_handoff`) | Adding/updating MCP tool schemas or forwarding new fields to `/api/*` | Implementing database queries or filesystem reads directly (all state mutations go through Next.js API routes; NEVER write non-JSON logs to `stdout`) |

### B. Core Backend Libraries (`src/lib/`)

| File | What It Handles | Touch When… | Do NOT Touch When… |
| :--- | :--- | :--- | :--- |
| `src/lib/types.ts` | Single source of truth for all TypeScript interfaces shared across DB, API routes, and React components | Adding a new field to `DomainNode`, `GlobalContext`, `ChatMessage`, `Space`, `HandoffPackage`, or `WorkspaceStateResponse` | Writing runtime code (keep this file 100% pure types with zero runtime imports) |
| `src/lib/db.ts` | SQLite (`better-sqlite3`) WAL schema, automatic column migrations, transactions, Clean Onboarding Slate (`empty`) default boot, and `getWorkspaceState()` | Adding tables/columns, fixing query ordering, or adding DB helper functions | Adding UI formatting or HTTP status handling; NEVER drop `COALESCE` for `repo_path` or unstable sort orders (radial graph ordering must remain deterministic) |
| `src/lib/repo-reader.ts` | Safe local disk operations: `detectLocalRuntimeStatus()`, `resolveContainedFile()` (`realpathSync` path-traversal guard), `listSafeRepoFiles()`, `readSafeRepoFile()`, `searchLiveRepoCode()`, `scanLocalRepository()`, and `wireLocalRepoMcpAndSkill()` | Improving live code search ranking, supporting new manifest/source extensions, or extending local CLI binary detection | Handling HTTP responses or SQLite queries; NEVER weaken `resolveContainedFile` path/symlink containment |
| `src/lib/llm.ts` | Multi-provider LLM wrapper (OpenAI / Gemini / Anthropic), safe `execFile` local CLI runner (`claude` / `codex` / `gemini`), live disk-grounded synthesis (`generateGroundedAgentReply`), Brain synthesis, handoff compilation, and `buildLocalContextMarkdown()` | Tuning prompts, adding a new LLM provider or CLI runner, or adjusting handoff/reply formatting | Touching SQLite directly; NEVER use shell string interpolation (`exec`) when running local CLIs (always `execFile`), and NEVER fake Live API mode when keys are unset |
| `src/lib/mermaid.ts` | Generates XSS-safe `flowchart TD` Mermaid diagrams from live pods, dependencies, and open peer questions | Adjusting diagram styling, node shapes, or edge annotations | Rendering Mermaid in the browser (see `MermaidView.tsx`); NEVER remove `sanitizeMermaidText` HTML/quote stripping |
| `src/lib/seed.ts` | Deterministic seed data for `empty` (default Clean Onboarding Slate: `General` + `Baton Brain`) and `real_repos` (optional 5-pod Atlas Open Notes sample) | Updating sample workspace data or adding default channels | Changing runtime persistence logic |

### C. App Shell & Pages (`src/app/`)

| File | What It Handles | Touch When… | Do NOT Touch When… |
| :--- | :--- | :--- | :--- |
| `src/app/layout.tsx` | Root HTML shell, Google Fonts (`Inter`, `JetBrains Mono`), and page metadata | Updating site title/description or global fonts | Adding page-specific state or modals |
| `src/app/page.tsx` | Product landing page entry point + legacy `/?node=<id>` deep-link redirect to `/dashboard?node=<id>` | Updating redirect behavior or landing route props | Editing landing page layout/copy (see `LandingPage.tsx`) |
| `src/app/dashboard/page.tsx` | Main `/dashboard` route wrapped in `ErrorBoundary` | Adding route-level providers or top-level error boundaries | Implementing workspace state or chat logic (see `BatonApp.tsx`) |
| `src/app/globals.css` | Light Fluid Functionalism design tokens, `.composer-surface` styling, scrollbars, and subtle motion animations | Tweaking light-mode color tokens, composer surface shadows, or typography defaults | Adding component-specific layouts (use Tailwind utility classes inside components) |

### D. REST & MCP API Routes (`src/app/api/`)

| Route File | Method(s) | What It Handles | Touch When… |
| :--- | :--- | :--- | :--- |
| `api/state/route.ts` | `GET` | Returns full hydrated `WorkspaceStateResponse` (nodes, edges, Spaces, chat threads, PM rules, LLM & CLI runtime status, Mermaid) | Adding new top-level state slices polled by the UI |
| `api/reset/route.ts` | `POST` | Resets SQLite cleanly to `real_repos` (5-pod baseline) or `empty` (clean slate) | Supporting new workspace seed profiles |
| `api/onboard/route.ts` | `POST` | Receives `IntentSnapshot` from `baton init`, synthesizes contracts/ADRs/dead ends, binds `repoPath`, and announces the pod in Space chat | Updating CLI onboarding synthesis or Space announcement copy |
| `api/repos/connect/route.ts` | `POST` | 1-click Web UI local repo connector (arbitrary local path OR `{ createDemo: true }` creating 2 real Git repos on disk + writing `.mcp.json` & Skill files) | Updating 1-click demo repos or disk onboarding flow |
| `api/repos/files/route.ts` | `GET` | Lists (`?nodeId=`) or reads (`?nodeId=&path=`) live files from a pod's `repoPath` with strict containment | Updating file browsing limits or metadata returned to UI |
| `api/context/[nodeId]/route.ts` | `GET` | Returns a single pod's live context, PM rule sync status, inbox, neighbors, and compiled `CURRENT_CONTEXT.md` | Extending `baton status` or per-pod context payload |
| `api/handoff/route.ts` | `POST` | Compiles `<30s` Dual-Mode Handoff (Human Brief + Agent Context Payload) via Live LLM or deterministic synthesis | Modifying handoff caching, validation, or payload schema |
| `api/admin/rules/route.ts` | `POST` | Explicit PM/Admin rule CRUD (`add` / `update` / `delete`), bumps `contextVersion`, marks all pods `rule_update`, and broadcasts to Spaces & Peer Relay | Changing rule governance semantics or admin broadcast format |
| `api/mcp/sync/route.ts` | `POST` | Autonomous agent pull endpoint: auto-ACKs `contextVersion`, returns `unreadSpaceMentions` (matching pod ID/name/agent) & open peer questions | Updating MCP sync behavior or unread mention matching |
| `api/mcp/publish/route.ts` | `POST` | Autonomous agent push endpoint: updates task, exposed contracts, ADRs, and mirrors updates into Space chat | Expanding what agents can publish to the Brain |
| `api/messages/route.ts` | `GET`, `POST` | Lists or posts cross-pod Peer Relay questions/updates (`baton_ask_peer`) and mirrors them to `# Core & Auth` | Updating peer-to-peer message routing |
| `api/messages/[id]/reply/route.ts` | `POST` | Answers an open Peer Relay question (`baton_reply_peer`), optionally publishing a new contract and mirroring the reply to Spaces | Updating peer reply resolution |
| `api/node/ruled-out/route.ts` | `POST` | Logs a permanent `DO NOT REPEAT` dead end onto a pod | Changing dead-end validation or logging |
| `api/spaces/route.ts` | `GET`, `POST` | Lists or creates team Spaces (`# ...`) | Adding Space metadata (visibility, pinning, archiving) |
| `api/spaces/messages/route.ts` | `GET`, `POST` | Posts Space messages, extracts `@mentions` (agents, pods, humans, `@Baton Brain`), auto-answers `@Baton Brain`, routes `@agent` mentions to peer inbox, and returns `mentionedNodeIds` | Updating mention parsing or Brain auto-response logic |
| `api/spaces/messages/[id]/replies/route.ts` | `POST` | Appends a human or MCP agent reply inside an existing message thread | Modifying threaded reply persistence |
| `api/spaces/agent-respond/route.ts` | `POST` | Executes a real pod response (Live Disk Scan, Configured Live LLM, or Real Local CLI `claude`/`codex`/`gemini`), auto-ACKs PM rules, resolves open peer inbox items, and posts the reply into the thread | Tuning agent invocation, target pod resolution, or reply side-effects |

### E. React UI Components (`src/components/`)

| Component File | What It Handles | Touch When… | Do NOT Touch When… |
| :--- | :--- | :--- | :--- |
| `BatonApp.tsx` | Top-level workspace state controller: 2s fingerprinted polling, Space/Tab/Thread/Persona selection, Auto-reply `@agents` orchestration, `Local CLI` toggle, PM rule mutations, handoff compilation cache, and modals | Wiring new workspace-wide actions, polling behavior, or keyboard shortcuts | Styling individual chat bubbles or modals (keep presentation in child components) |
| `chat/SpacesSidebar.tsx` | Far-left 52px icon rail (`Channels` / `Graph` / `Mermaid` / `Rules` / `Connect`) + 208px `[⚡] Baton` channel list + live MCP sync badge + persona switcher | Adding sidebar navigation items, channel creation UX, or persona menu options | Modifying message stream or thread panes (preserve 52px + 208px widths so `1440×900` never truncates headers) |
| `chat/SpaceChatView.tsx` | Inline **Quick Onboarding & Configuration** canvas (on Clean Slate), center message stream, PM rule pending banner, inline thread previews, `Queued in MCP inbox` / `Run Agent Now` strips, live typing indicator, and composer with `@mention` menu, `+` actions, `Auto-reply @agents`, and `Local CLI` toggle | Updating inline onboarding, chat bubble presentation, composer controls, or quick prompt templates | Fetching `/api/state` directly (all mutations flow through callback props from `BatonApp`) |
| `chat/ThreadPane.tsx` | Right 308px slide-out thread view with targeted pod selector (`[disk]` tags), `CLI` toggle, `Run` button, and thread reply composer | Updating thread layout or targeted agent responder controls | Changing top-level Space stream logic |
| `chat/MembersPane.tsx` | Far-right 232px `Members` tree (`Organization: Baton Brain` + expandable `People & Agents` pods with green `disk` badges, sync icons, and `Add Agent` footer) | Adjusting member grouping, search filter, or pod action icons | Changing Space routing (preserve 232px width and unique `@mention` disambiguation when multiple pods share an agent) |
| `chat/ContextHandoffTab.tsx` | `Context & Handoff` tab: PM Global Rules summary, **Live Disk Repo File Inspector** (`Rescan Disk` + clickable file pills + live source viewer), Dual-Mode Handoff viewer (`Human Brief` / `Agent Context Payload`), `Live API` vs `Local Synthesis` switch, and Dead-End logger | Adding file viewer features, handoff formatting, or pod context cards | Changing PM rule CRUD modals (`PmAdminRulesModal.tsx`) |
| `chat/AgentAvatar.tsx` | Branded circular avatars (Baton Brain, Claude, Cursor, Codex, Antigravity, Human initials), timestamp formatter, and safe inline markdown/mention renderer (`renderRichChatBody`) | Adding a new agent brand icon or tuning markdown/code pill rendering (keep `break-all` on inline `<code>` pills so long paths wrap cleanly in narrow threads!) | Handling network calls or state |
| `CliQuickstartModal.tsx` | 2-tab onboarding modal: **Connect Folder (1-Click)** (2 real demo repos OR arbitrary local path) + **Terminal & MCP Setup** (`baton init`, `baton connect --live-cli`, detected local CLIs, 8 MCP tools, `.mcp.json`) | Updating onboarding UX or CLI copy snippets | Modifying server-side repo scanning (`src/lib/repo-reader.ts`) |
| `PmAdminRulesModal.tsx` | Explicit PM/Admin rule editor modal (`Add`, `Edit`, `Retire` rules with `HARD`/`SOFT` severity) | Updating rule authoring UX or validation hints | Modifying rule broadcast persistence (`api/admin/rules/route.ts`) |
| `LandingPage.tsx` | Product landing page at `/` matching the light Fluid Functionalism aesthetic with live workspace preview and CTA to `/dashboard` | Updating marketing copy, feature highlights, or CTA links | Modifying `/dashboard` workspace functionality |
| `graph/DynamicGraphView.tsx`, `OrchestratorBrainNode.tsx`, `DomainServiceNode.tsx`, `BatonEdge.tsx` | Interactive light-mode React Flow topology showing the Brain hub, parallel human+agent pods, dependency edges, and live peer message beams | Updating graph layout, node card styling, or edge animation | Changing underlying graph data generation (`src/lib/db.ts`) |
| `MermaidView.tsx` | Strict-mode (`securityLevel: "strict"`) client Mermaid SVG renderer with copy/download | Adjusting SVG zoom/export UX | Changing diagram text syntax (`src/lib/mermaid.ts`) |
| `NodeContextDrawer.tsx` | Shared `HandoffSlot` type definition and optional slide-out drawer component | Updating `HandoffSlot` state interface | Adding main tab UI (use `ContextHandoffTab.tsx`) |
| `ErrorBoundary.tsx` | React Error Boundary catching render crashes gracefully on `/dashboard` | Customizing crash recovery UI | Adding domain business logic |

---

## 3. Golden Rules & Invariants (Never Break These!)

1. **Path-Traversal Security (`src/lib/repo-reader.ts`):** Every disk read MUST go through `resolveContainedFile()` using `fs.realpathSync` so neither `../` nor symlinks can read files outside a connected pod's `repoPath`.
2. **No Shell Injection (`src/lib/llm.ts`):** Running local CLIs (`claude`, `codex`, `gemini`) MUST use `execFile` with argument arrays — NEVER `exec` string interpolation.
3. **Zero Fake Live Mode (`src/lib/llm.ts`):** If `mode === "live"` and no API key is configured, fail honestly with `LIVE_API_NOT_CONFIGURED` (`400`) instead of returning synthetic output disguised as Live API.
4. **Stdio MCP Protocol Hygiene (`cli/baton-mcp.mjs`):** `stdout` is strictly reserved for newline-delimited JSON-RPC 2.0 frames; never `console.log` debug text to `stdout`.
5. **Non-Destructive Local Wiring (`cli/baton.mjs`, `src/lib/repo-reader.ts`):** Always merge `.mcp.json` preserving pre-existing MCP servers, and only overwrite content inside `<!-- BATON:START -->` … `<!-- BATON:END -->` markers in `CLAUDE.md` / `AGENTS.md`.
6. **Persistent `repo_path` (`src/lib/db.ts`):** `upsertDomainNode` uses `COALESCE(excluded.repo_path, domain_nodes.repo_path)` so MCP syncs or PM rule broadcasts never accidentally erase a pod's bound disk path.
7. **Deterministic Layout & XSS Safety (`src/lib/db.ts`, `src/lib/mermaid.ts`, `src/components/MermaidView.tsx`):** Keep node ordering stable across mutations, sanitize all Mermaid labels, and keep Mermaid `securityLevel: "strict"`.
