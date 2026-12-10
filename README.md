# ⚡ Baton — Autonomous MCP Hub for Parallel Human + Coding Agent Teams

**Baton** is a real-time Orchestrator Brain & Autonomous MCP Server built for multi-user AI coding teams. Run **`baton init`** once inside a repository—every Claude Code, Cursor, Codex, and Antigravity agent autonomously syncs the latest PM rules, queries parallel peers across different users via live Agent Relay, updates the Brain as it builds, and compiles `<30s` Dual-Mode Handoffs with **zero CLI commands for humans**.

---

## Core Capabilities

1. **Autonomous 7-Tool MCP Server (`cli/baton-mcp.mjs`)**
   Zero-dependency JSON-RPC 2.0 stdio MCP server wired automatically by `baton init`:
   - `baton_sync_context` — Always called first before coding; pulls & auto-ACKs latest PM Global Rules (`vN`), checks unread peer questions, and returns peer answers + contracts.
   - `baton_publish_update` — Called in real time as the agent builds to update its current task, Living ADRs, and exposed API/event contracts in the Brain.
   - `baton_ask_peer` — Lets Pod A (User 1's agent) ask a live question directly to Pod B (User 2's agent) working in parallel across another repository.
   - `baton_reply_peer` — Lets Pod B answer Pod A from real codebase truth and optionally publish the verified contract.
   - `baton_list_pods` — Discovers every active human+agent pod, what they are building right now, and their exposed contracts.
   - `baton_log_dead_end` — Persists failed approaches into permanent `DO NOT REPEAT` memory.
   - `baton_get_handoff` — Compiles a `<30s` Human Brief + copyable Agent Context Payload.

2. **Parallel Multi-Pod Agent Relay (`/dashboard` → `Agent Relay`)**
   Live cross-pod Q&A feed & graph arcs (`AGENT Q&A • N OPEN` in violet → `PEER SYNCED` in cyan) connecting different human+agent pairs working simultaneously.

3. **Zero-Command Friction (`baton init`)**
   One command connects a repository and auto-writes `.mcp.json`, `.cursor/mcp.json`, `.baton/SKILL.md`, `CLAUDE.md`, `AGENTS.md`, and `.cursor/rules/baton.mdc` (non-destructively preserving existing user content and MCP servers). After init, humans just talk to their coding agents naturally.

4. **Explicit PM / Admin Global Rules Broadcast**
   PMs add, edit, or retire rules directly in the Orchestrator Brain (`PM Rules (Admin)`). The Brain increments `Rules vN`, broadcasts a notice to the Agent Relay, and every pod automatically pulls & ACKs `vN` on its next MCP sync.

5. **Dual-Mode Handoff Compiler + Ruled-Out Dead-End Memory**
   Click any pod to generate both a `<30s` Human Takeover Brief and a copyable Agent Context Payload containing PM rules, verified peer Q&As, owned files, and permanent `DO NOT REPEAT` guardrails.

---

## Quick Start

```bash
npm install
npm link          # Optional: exposes `baton` globally
npm run dev       # Launches Landing Page at http://localhost:3000 & Dashboard at /dashboard
```

Connect any repository once:
```bash
cd /path/to/your-repo
baton init . --agent "Claude Code (MCP)"
```

Run automated tests (CLI extractor, PM Admin Rules, `baton init` MCP auto-wiring, and all 7 autonomous MCP tools end-to-end):
```bash
npm test
```

Prepare the 2-repo parallel live demo environment:
```bash
npm run demo:setup
```
See [DEMO_SCRIPT.md](./DEMO_SCRIPT.md) for a step-by-step live presenter script.

---

## Tech Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, `@xyflow/react` v12, `mermaid` v11 (`securityLevel: "strict"`), `lucide-react`
- **Backend & Storage:** Next.js Route Handlers + Local SQLite (`better-sqlite3` in WAL mode with transactional writes)
- **Autonomous MCP & CLI:** Zero-dependency Node ESM (`cli/baton-mcp.mjs`, `cli/baton.mjs`)
- **Dual Execution Modes:** Offline `Recorded Run` (works out of the box with zero API keys) or `Live API` (`OPENAI_API_KEY`, `GEMINI_API_KEY`, or `ANTHROPIC_API_KEY` in `.env.local`).
