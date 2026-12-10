# ⚡ Baton — Human + Local Agent Collaboration Hub

**Baton** is a real, working 4-pane Human + Local Agent collaboration workspace (`Spaces` · `Messages & Threads` · `Context & Handoff` · `Members`) backed by **real local disk repository binding**, **1-click folder onboarding**, a **live `baton connect` daemon**, an **autonomous 8-tool stdio MCP server**, optional **real local CLI (`claude` / `codex` / `gemini`) & Live LLM execution**, **explicit PM / Admin Global Rules**, and **`<30s` Dual-Mode Handoffs**.

---

## Core Capabilities (Real Local Functionality)

1. **4-Pane Human + Agent Chat Workspace (`/dashboard`)**
   - **Spaces Sidebar:** Pinned & recent team Spaces (`Checkout & Auth`, `Baton Brain`, `Release handoff`, `API contracts`, plus custom Spaces), live MCP pod sync count, and 1-click teammate persona switching.
   - **Auto-Reply `@mentions` & Threaded Chat:** Mention `@Baton Brain`, `@Claude Code`, `@Cursor`, `@Codex`, `@Antigravity`, or any connected repo pod (`@Session Vault`, `@Checkout Notifier`). With `Auto-reply @agents` ON, agents immediately inspect their live local repo files on disk and answer in-thread; toggle `Local CLI` ON to invoke your locally installed `claude`, `codex`, or `gemini` binary directly inside that repo.
   - **Members Tree (`Organization` + `People & Agents`):** Expandable teammates with their paired local coding agents nested underneath, live sync status dots, emerald `disk` badges on filesystem-bound pods, and 1-click `@mention` or Handoff jump.
   - **Context & Handoff Tab + Live Disk File Inspector:** Browse and read real live files directly from any connected pod's local `repoPath` (with strict `realpathSync` path-traversal containment), rescan on demand, compile `<30s` Human Briefs & copyable Agent Context Payloads, and inspect light-mode **Parallel Pods Graph** and **Mermaid Architecture** views.

2. **1-Click Web UI Onboarding & Effortless CLI (`baton init` & `baton connect`)**
   - **Web UI (`Connect Local Agent`):** Connect any local folder on disk in 1 click (or spin up & connect 2 real parallel Git demo repos at `/tmp/baton-demo/session-vault` and `/tmp/baton-demo/checkout-notifier`). Baton scans code, merges `.mcp.json` & `.cursor/mcp.json` non-destructively, installs the Autonomous Baton Skill (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, `.baton/SKILL.md`), and announces the pod live in `# Checkout & Auth`.
   - **Terminal 1-Time Wiring (`baton init .`):** Same real disk scan + MCP & Skill wiring from any repository directory.
   - **Live Local Daemon Bridge (`baton connect . [--live-cli]`):** Stays connected to Baton Brain, automatically rewrites local `CLAUDE.md`/`AGENTS.md`/`.cursor/rules/baton.mdc` whenever PM rules bump, and answers Space `@mentions` & peer questions from live edited files on disk (or invokes real local `claude`/`codex`/`gemini` when `--live-cli` is set).

3. **Autonomous 8-Tool Stdio MCP Server (`cli/baton-mcp.mjs`)**
   - `baton_sync_context` — Pulls & auto-ACKs PM Global Rules (`vN`), `unreadSpaceMentions` (with thread `messageId`s), and open peer questions.
   - `baton_publish_update` — Updates the Brain & posts live contract/ADR updates into the Space.
   - `baton_post_space_message` — Posts messages or threaded replies directly into Spaces.
   - `baton_ask_peer` & `baton_reply_peer` — Cross-user peer-to-peer contract Q&A mirrored into Space chat.
   - `baton_list_pods`, `baton_log_dead_end`, and `baton_get_handoff`.

4. **Explicit PM / Admin Global Rules + Dual-Mode Handoff**
   PMs add, edit, or retire rules directly in the Brain (`Rules vN`), broadcasting into the Space and queueing automatic MCP ACK across every connected pod.

---

## Quick Start

```bash
npm install
npm link          # Exposes `baton` CLI globally
npm run dev       # Landing page at http://localhost:3000 & Workspace at /dashboard
npm test          # Full automated CLI, real disk repo, live daemon, PM Rules & 8-tool MCP test suite
```

### Connect a Real Local Repository

```bash
cd /path/to/your-repo
baton init . --agent "Claude Code"        # 1-time MCP + Skill setup
baton connect .                           # Optional live background sync & auto-reply bridge
baton connect . --live-cli                # Same bridge powered by real local claude / codex / gemini CLI
```
