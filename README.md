# ⚡ Baton — Human + Local Agent Collaboration Hub

**Baton** is a lightweight 4-pane Human + Agent collaboration workspace (`Spaces` · `Messages & Threads` · `Context & Handoff` · `Members`) powered by **zero-friction 1-command onboarding (`baton init`)**, an **autonomous 8-tool MCP server**, **explicit PM / Admin Global Rules**, and **`<30s` Dual-Mode Handoffs**.

---

## Core Capabilities

1. **4-Pane Human + Agent Chat Workspace (`/dashboard`)**
   - **Spaces Sidebar:** Pinned & recent team Spaces (`Checkout & Auth`, `Baton Brain`, `Release handoff`, `API contracts`, plus custom Spaces), live MCP pod sync count, and 1-click teammate persona switching.
   - **Threaded Chat with `@mentions`:** Mention `@Baton Brain`, `@Claude Code`, `@Cursor`, `@Codex`, or `@Antigravity` inline. Messages mentioning local agents automatically route to their MCP inbox and can be answered live over stdio MCP or via the codebase-grounded responder.
   - **Members Tree (`Organization` + `People & Agents`):** Expandable teammates with their paired local coding agents nested underneath, live status dots, and 1-click `@mention` or Handoff jump.
   - **Context & Handoff Tab + Topology Views:** Dual-Mode `<30s` Human Brief & copyable Agent Context Payload, `DO NOT REPEAT` dead-end memory, plus light-mode **Parallel Pods Graph** and **Mermaid Architecture** views.

2. **Effortless 1-Command Onboarding (`baton init .`)**
   Run once in any local repository to register the pod, merge `.mcp.json` & `.cursor/mcp.json`, install the Autonomous Baton Skill (`CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, `.baton/SKILL.md`), and announce the pod live in the Space. Humans run **zero manual CLI sync commands** afterward.

3. **Autonomous 8-Tool MCP Server (`cli/baton-mcp.mjs`)**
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
npm test          # Full automated CLI, Spaces, PM Rules & 8-tool MCP test suite
```
