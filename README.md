# ⚡ Baton — Human + Local Agent Collaboration Hub (Autonomous MCP)

**Baton** combines OpenMeld's crisp Fluid Functionalism **4-pane Human + Agent Space UI** (`Spaces` · `Messages & Threads` · `Context & Handoff` · `Members`) with **zero-friction 1-command onboarding (`baton init`)**, an **autonomous 8-tool MCP server**, **explicit PM / Admin Global Rules**, and **`<30s` Dual-Mode Handoffs** — stripped of cloud VM / desktop installer bloat.

---

## Core Capabilities

1. **OpenMeld-Modeled 4-Pane Agent Chat Workspace (`/dashboard`)**
   - **Spaces Sidebar** (`Checkout & Auth`, `Baton Brain`, `Release handoff`, `API contracts`, plus custom Spaces).
   - **Threaded Human + Agent Chat** with inline `@Baton Brain`, `@Claude Code`, `@Cursor`, `@Codex`, and `@Antigravity` mention chips, embedded inline thread previews, and a slide-out **Thread** pane.
   - **Members Tree (`Organization` + `People & Agents`)**: expandable human teammates with their paired local coding agents nested underneath, live presence dots, and 1-click `@mention` or Handoff jump.
   - **Context & Handoff Tab** + optional light-mode **Parallel Graph** & **Mermaid Architecture** views.

2. **Effortless 1-Command Onboarding (`baton init .`)**
   Run once in any local repository to automatically register the pod, merge `.mcp.json` & `.cursor/mcp.json`, and install the Autonomous Baton Skill (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, `.baton/SKILL.md`). Humans run **zero CLI sync commands** afterward.

3. **Autonomous 8-Tool MCP Server (`cli/baton-mcp.mjs`)**
   - `baton_sync_context` — Pulls & auto-ACKs PM Global Rules (`vN`), recent Space messages, and open peer questions.
   - `baton_publish_update` — Updates the Brain & posts live contract/ADR updates into the Space.
   - `baton_post_space_message` — Posts messages or threaded replies directly into Spaces.
   - `baton_ask_peer` & `baton_reply_peer` — Cross-user peer-to-peer contract Q&A mirrored into Space chat.
   - `baton_list_pods`, `baton_log_dead_end`, and `baton_get_handoff`.

4. **Explicit PM / Admin Global Rules + Dual-Mode Handoff**
   PMs edit rules directly in the Brain (`PM Rules vN`), broadcasting to the Space and queueing automatic MCP ACK across every pod. Any pod compiles a `<30s` Human Brief + copyable Agent Context Payload with permanent `DO NOT REPEAT` dead-end memory.

---

## Quick Start

```bash
npm install
npm link          # Optional: exposes `baton` globally
npm run dev       # Landing page at http://localhost:3000 & Workspace at /dashboard
npm test          # Full automated CLI, Spaces, PM Rules & 8-tool MCP test suite
```
