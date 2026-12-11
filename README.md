# ⚡ Baton — Human + Local Agent Collaboration Hub

**Baton** is a real, working 4-pane Human + Local Agent collaboration workspace (`Baton Channels` · `Messages & Threads` · `Context & Handoff` · `Members`) backed by **clean zero-demo-data quick onboarding**, **real local disk repository binding**, a **live `baton connect` daemon**, an **autonomous 10-tool stdio MCP server**, optional **real local CLI (`claude` / `codex` / `gemini`) & Live LLM execution**, **explicit PM / Admin Global Rules**, and **`<30s` Dual-Mode Handoffs**.

---

## Core Capabilities

1. **Clean Quick Onboarding & Configuration by Default (`/dashboard`)**
   - Fresh workspaces boot on a spotless **Clean Onboarding Slate** (`General` + `Baton Brain`, `0/0 · v1` — zero pre-loaded demo clutter).
   - Displays an inline **Quick Onboarding & Configuration** panel right in `# General`:
     - **Detected Local CLIs:** Live detection pills for installed `claude`, `codex`, and `gemini` binaries.
     - **1-Command Terminal Setup:** Copyable `baton init . --agent "Claude Code"` and `baton connect . --live-cli`.
     - **Inline Folder Connector:** Connect any local folder on your machine (`Claude Code`, `Gemini`, `Codex`, `Cursor`, or `Antigravity`) directly from the UI.
     - **Optional Showcase Loaders:** Explicit 1-click buttons to **Try with 2 Real Local Repos** (`/tmp/baton-demo/session-vault` & `realtime-notifier`) or **Load 5-Pod Sample** (`Atlas Open Notes`), switchable anytime from the top-right workspace menu.

2. **4-Pane Human + Local Agent Chat Workspace**
   - **Baton Sidebar:** `[⚡] Baton` brand header, pinned/recent channels, inline `+` channel creator, live `MCP Live` pod sync counter, and teammate persona switcher.
   - **Auto-Reply `@mentions` & Threaded Chat:** Mention `@Baton Brain`, `@Claude Code`, `@Gemini`, `@Codex`, `@Cursor`, `@Antigravity`, or any connected repo pod (`@Session Vault`, `@Realtime Notifier`). With `Auto-reply @agents` ON, agents scan their live files on disk and answer in-thread; toggle `Local CLI` ON to invoke your installed `claude`, `codex`, or `gemini` binary inside that repo.
   - **Members Tree (`Organization` + `People & Agents`):** Expandable teammates with their paired local coding agents nested underneath, live sync status dots, emerald `disk` badges on filesystem-bound pods, and 1-click `@mention` or Handoff jump.
   - **Context & Handoff Tab + Live Disk File Inspector:** Browse and read real live files directly from any connected pod's local `repoPath` (protected by strict `realpathSync` path-traversal & symlink-escape containment), rescan on demand, compile `<30s` Human Briefs & copyable Agent Context Payloads, and inspect light-mode **Parallel Pods Graph** and **Mermaid Architecture** views.

3. **Effortless CLI (`baton init` & `baton connect`) + 10-Tool Stdio MCP Server (`cli/baton-mcp.mjs`)**
   - `baton init .` scans your repo, merges `.mcp.json` & `.cursor/mcp.json` non-destructively, installs the Autonomous Baton Skill (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, `.baton/SKILL.md`), and announces the pod live.
   - `baton connect . [--live-cli]` stays connected to Baton Brain, automatically rewrites local skill files whenever PM rules bump (`vN`), and auto-answers `@mentions` and peer questions from live disk code or local CLIs.
   - Autonomous 10-tool stdio MCP server: `baton_sync_context`, `baton_publish_update`, `baton_post_space_message`, `baton_ask_peer`, `baton_reply_peer`, `baton_list_pods`, `baton_log_dead_end`, `baton_get_handoff`, `baton_delegate_task`, and `baton_complete_task`.

4. **Explicit PM / Admin Global Rules + Dual-Mode Handoff**
   - PMs add, edit, or retire rules directly in the Brain (`Rules vN`), broadcasting into chat and queueing automatic MCP ACK across every connected pod.

---

## Documentation & Architecture

- **Review the demo:** [Reviewer walkthrough](docs/REVIEWER_WALKTHROUGH.md) — what to try, how the handoff travels through the code, and what the tests prove.

- **Codebase Architecture & Ownership Guide:** [`docs/CODEBASE_GUIDE.md`](docs/CODEBASE_GUIDE.md) — file-by-file map of what every file handles, when to touch it, when NOT to touch it, and security invariants (every source file also contains its own top-of-file guide and detailed inline comments).
- **Testing & Regression Guide:** [`docs/TESTING_GUIDE.md`](docs/TESTING_GUIDE.md) — breakdown of the automated suites (functionality, security, edge cases, protocol resilience, and regressions) and expected output.

---

## Quick Start

On a fresh clone with Node.js 20 or later:

```bash
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [the workspace](http://127.0.0.1:3000/dashboard). No provider key or global CLI install is needed to inspect the dashboard or load the sample workspace. In the fresh **# General** view, choose **Load 5-Pod Sample** to populate the sample, then open a pod in **Context & Handoff**. Use replay mode for an offline handoff, not as evidence of a live model call.

If you want to inspect the CLI without installing it globally, run `npm run baton -- --help`. Only run `baton init` against a disposable repo for an initial demo; it writes agent configuration and context files.

### Run Build, Typecheck & Full Regression Suite

```bash
npm run build && npm run typecheck && npm test
```

Individual test scripts:
- `npm run test:core` — 11 core full-stack CLI, Spaces, PM Rules & MCP tests (`tests/baton.test.mjs`)
- `npm run test:edge` — 11 deep edge-case, symlink-security, MCP framing & daemon recovery tests (`tests/edge-cases.test.mjs`)
- `npm run test:regression` — runs the full suite, including workspace auth and two-hop collaboration

### Connect a Real Local Repository

```bash
cd /path/to/your-repo
baton init . --agent "Claude Code"        # 1-time MCP + Skill setup
baton connect .                           # Optional live background sync & auto-reply bridge
baton connect . --live-cli                # Same bridge powered by real local claude / codex / gemini CLI
```
