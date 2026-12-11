"use client";

/**
 * ============================================================================
 * FILE: src/components/DocsPage.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Comprehensive, interactive documentation and hands-on dogfooding guide
 *   rendered at `/docs`. Covers Baton's mental model, Cloud vs. Local modes,
 *   5-minute quickstart, full Workspace UI tour, all 8 MCP tools, complete CLI
 *   command & flag reference, `@intent`/`@contract`/`@ruled-out` source tags,
 *   REST API & security architecture, and an interactive 6-step real-project
 *   stress-test checklist for discovering product pain points.
 *
 * KEY INTERACTIVE FEATURES:
 *   - Cloud (`https://baton.iians0n.dev`) vs. Local (`http://localhost:3000`)
 *     environment switcher that live-updates every copyable CLI command.
 *   - One-click Copy buttons on every code block with visual confirmation.
 *   - Filterable 8-tool MCP catalog & full CLI reference tables.
 *   - Persistent `localStorage` checkboxes for the 6 real-project test runs.
 * ============================================================================
 */

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Cloud,
  Code2,
  Copy,
  Cpu,
  FileCode2,
  FlaskConical,
  KeyRound,
  Laptop,
  Layers,
  MessageSquare,
  RotateCcw,
  Shield,
  Users,
  Wrench,
} from "lucide-react";
import { BatonLogoMark } from "./chat/AgentAvatar";

type TargetEnv = "cloud" | "local";

const TOC_ITEMS = [
  { id: "start-here", label: "Start Here (First-Time Guide)" },
  { id: "overview", label: "Overview & Mental Model" },
  { id: "quickstart", label: "5-Minute Quickstart" },
  { id: "ui-tour", label: "Workspace UI Tour" },
  { id: "mcp-tools", label: "All 10 MCP Tools" },
  { id: "cli-reference", label: "CLI Commands & Flags" },
  { id: "annotations", label: "Code Comment Tags" },
  { id: "api-security", label: "REST API & Security" },
  { id: "test-playbook", label: "Real-Project Test Playbook" },
] as const;

const MCP_TOOLS = [
  {
    name: "baton_sync_context",
    endpoint: "POST /api/mcp/sync",
    when: "Automatically called FIRST before editing code and periodically during a task.",
    args: '{ nodeId, currentTask?, activeAgent?, humanOwner? }',
    whatItDoes:
      "Pulls the latest PM/Admin Global Rules (auto-ACKing the version), returns unread @mentions from Team Spaces, open peer-agent questions addressed to your pod, answers to your own questions, and fresh CURRENT_CONTEXT.md Markdown.",
    category: "Sync",
  },
  {
    name: "baton_publish_update",
    endpoint: "POST /api/mcp/publish",
    when: "Called in real time whenever an agent starts a subtask, locks an ADR, or changes an API/event contract.",
    args: '{ nodeId, currentTask?, exposedContract?, newAdr?, ownedFiles?, dependencies?, broadcastNote? }',
    whatItDoes:
      "Updates the pod live in SQLite so parallel teammates and their agents immediately see your latest contracts, ADRs, and progress without manual CLI commands.",
    category: "Publish",
  },
  {
    name: "baton_ask_peer",
    endpoint: "POST /api/messages",
    when: "Called when an agent needs a contract, schema, or auth claim from another repository instead of guessing.",
    args: '{ fromNodeId, toNodeId ("all" for broadcast), subject, body, type? }',
    whatItDoes:
      "Opens a structured cross-pod question routed directly to the target pod's inbox and mirrored in the workspace so human + agent pairs can answer from live code.",
    category: "Peer Relay",
  },
  {
    name: "baton_reply_peer",
    endpoint: "POST /api/messages/:id/reply",
    when: "Called after checking real local source files to answer an incoming question from a peer pod.",
    args: '{ messageId, reply, repliedBy? }',
    whatItDoes:
      "Resolves the peer question, notifies the requesting pod on its next MCP sync, and logs the verified answer into the shared workspace history.",
    category: "Peer Relay",
  },
  {
    name: "baton_list_pods",
    endpoint: "GET /api/state",
    when: "Called to discover what other repositories, human owners, agents, and exposed contracts exist in the project.",
    args: "{}",
    whatItDoes:
      "Returns the full roster of active parallel pods, their current tasks, exposed API/event contracts, sync versions, and open peer questions.",
    category: "Discovery",
  },
  {
    name: "baton_log_dead_end",
    endpoint: "POST /api/node/ruled-out",
    when: "Called immediately whenever a library, architecture, or workaround fails or gets rejected.",
    args: '{ nodeId, approach, reasonRejected, author? }',
    whatItDoes:
      "Writes permanent DO NOT REPEAT memory into SQLite and handoff bundles so future agent sessions and new teammates never waste hours retrying the same dead end.",
    category: "Memory",
  },
  {
    name: "baton_get_handoff",
    endpoint: "POST /api/handoff",
    when: "Called at shift change, PR review, or when spinning up a brand-new coding agent session.",
    args: '{ nodeId, forceRefresh? }',
    whatItDoes:
      "Compiles a Dual-Mode Handoff: a 30-second Human Brief (goal, locked decisions, DO NOT REPEAT, next step) plus a structured Agent Payload Markdown prompt ready to paste into any agent.",
    category: "Handoff",
  },
  {
    name: "baton_post_space_message",
    endpoint: "POST /api/spaces/messages",
    when: "Called to post updates directly into a Space channel or reply inside an active Space thread.",
    args: '{ body, spaceId?, parentMessageId?, authorName?, humanOwner?, nodeId? }',
    whatItDoes:
      "Publishes real-time human-readable status updates and thread answers inside #General or custom Spaces (supports @mentions like @Baton Brain or @Codex).",
    category: "Spaces",
  },
  {
    name: "baton_delegate_task",
    endpoint: "POST /api/tasks",
    when: 'Called whenever a human says "work with @Codex", "hand this task off to @Cursor", or "ask the backend pod to add a field".',
    args: '{ fromNodeId?, toNodeId, title, instructions, expectedContract?, priority?, spaceId? }',
    whatItDoes:
      "Creates a persistent delegated work item assigned to a peer agent/pod, posts a Task Handoff card in the Space, and wakes up the peer agent (Hop-2 auto-collaboration in web chat or via baton connect locally).",
    category: "Tasks",
  },
  {
    name: "baton_complete_task",
    endpoint: "POST /api/tasks/:id/update",
    when: "Called by the receiving agent after executing or verifying a delegated task from pendingDelegatedTasks.",
    args: '{ taskId, status? ("in_progress"|"completed"|"blocked"), resultSummary, exposedContract?, artifacts? }',
    whatItDoes:
      "Marks the delegated task completed (or blocked), merges any newly published contract onto the assignee's pod, and posts the live result back to the requesting agent and human.",
    category: "Tasks",
  },
] as const;

const CLI_COMMANDS = [
  {
    cmd: "baton init [path]",
    alias: "baton join",
    desc: "Scans a repo (tree, manifests, docs, @intent/@contract/@ruled-out comments, git commits), registers the pod with Baton Brain, and wires MCP + native auto-sync hooks (.mcp.json, .cursor/mcp.json, .codex/hooks.json, .claude/settings.json, .gemini/settings.json, CLAUDE.md, AGENTS.md, GEMINI.md, .cursor/rules/baton.mdc) idempotently.",
  },
  {
    cmd: "baton hook [--event <name>]",
    alias: "Auto-sync hook",
    desc: "Fast, non-blocking lifecycle hook run automatically by Codex CLI (SessionStart / UserPromptSubmit), Gemini CLI (SessionStart / BeforeAgent), and Claude Code on every turn — injects live PM rules, pending delegated tasks, open peer questions, and unread @mentions via hookSpecificOutput.additionalContext.",
  },
  {
    cmd: "baton connect [path]",
    alias: "Live daemon",
    desc: "Keeps a local repo continuously synced with Baton Brain. Auto-rewrites local skill files whenever PM rules bump, and auto-answers @mentions and peer questions from real disk code (add --live-cli to invoke your installed claude/codex/gemini CLI!).",
  },
  {
    cmd: "baton mcp",
    alias: "Stdio MCP",
    desc: "Starts the zero-dependency JSON-RPC 2.0 stdio MCP server exposing all 10 Baton tools (automatically invoked by Claude Code / Cursor / Codex via .mcp.json).",
  },
  {
    cmd: "baton mcp-config",
    alias: "Print JSON",
    desc: "Outputs a paste-ready mcpServers.baton JSON snippet pointing to your Baton Brain URL (and --token if set).",
  },
  {
    cmd: "baton status [path]",
    alias: "Inspect",
    desc: "Displays current pod sync status, PM rule version, open peer questions, and parallel pods from the terminal.",
  },
  {
    cmd: "baton handoff [nodeId]",
    alias: "Compile",
    desc: "Compiles and prints a Dual-Mode Handoff (--human for brief, --agent for raw Markdown, --copy for clipboard, --write to save .baton/HANDOFF.md).",
  },
  {
    cmd: 'baton dead-end "<approach>"',
    alias: "baton ruled-out",
    desc: 'Logs a permanent DO NOT REPEAT dead end with --reason "<why it failed>" into SQLite and future handoffs.',
  },
] as const;

const CLI_FLAGS = [
  { flag: "--url <url>", desc: "Target Baton Brain URL (or env BATON_URL). Default: http://localhost:3000." },
  { flag: "--token <passcode>", desc: "Workspace passcode when Brain sets BATON_ACCESS_TOKEN (or env BATON_TOKEN). Saved into .baton/state.json & .mcp.json." },
  { flag: '--agent "<name>"', desc: 'Agent label shown in Spaces & Members (e.g. "Claude Code", "Gemini CLI", "Codex", "Cursor").' },
  { flag: '--owner "<name>"', desc: "Overrides git user.name as the paired human owner." },
  { flag: "--node <id>", desc: "Overrides auto-slugified pod node ID." },
  { flag: "--live-cli", desc: "(connect) Shells out to your locally installed claude / codex / gemini CLI to answer @mentions from real code." },
  { flag: "--once", desc: "(connect) Runs one sync + mention/question reply cycle and exits (ideal for scripts/CI)." },
  { flag: "--interval <ms>", desc: "(connect) Polling interval in ms (default: 2000, minimum: 500)." },
  { flag: "--dry-run", desc: "(init) Extracts and prints the bounded IntentSnapshot JSON without touching network or writing agent files." },
  { flag: "--no-agent-files", desc: "(init) Registers the pod without modifying CLAUDE.md, AGENTS.md, or .mcp.json." },
] as const;

const REST_ROUTES = [
  { method: "GET", path: "/api/health", auth: "Public", desc: "Unauthenticated liveness probe for Railway / container healthchecks." },
  { method: "POST", path: "/api/auth/login", auth: "Public", desc: "Verifies passcode in constant time and sets HttpOnly baton_session cookie." },
  { method: "POST", path: "/api/auth/logout", auth: "Public", desc: "Clears the baton_session cookie." },
  { method: "GET", path: "/api/state", auth: "Protected", desc: "Full workspace snapshot: Spaces, messages, pods, edges, PM rules, peer Q&A, Mermaid & runtime status." },
  { method: "POST", path: "/api/onboard", auth: "Protected", desc: "Ingests CLI IntentSnapshot JSON, synthesizes pod contracts/ADRs, and updates SQLite." },
  { method: "POST", path: "/api/mcp/sync", auth: "Protected", desc: "Auto-ACKs latest PM rules and returns unread Space mentions, peer inbox, and CURRENT_CONTEXT.md." },
  { method: "POST", path: "/api/mcp/publish", auth: "Protected", desc: "Publishes live task, exposed contract, Living ADR, and optional peer broadcast." },
  { method: "GET/POST", path: "/api/spaces & /messages", auth: "Protected", desc: "Create Spaces, post messages/thread replies, and trigger @Baton Brain or @Agent live responses." },
  { method: "POST", path: "/api/admin/rules", auth: "Protected", desc: "Add, update, or delete PM Global Rules; bumps contextVersion, marks pods rule_update, and broadcasts." },
  { method: "POST", path: "/api/messages & /:id/reply", auth: "Protected", desc: "Send cross-pod peer relay questions and post verified replies." },
  { method: "GET/POST", path: "/api/tasks & /:id/update", auth: "Protected", desc: "Delegate concrete work items between agents (`baton_delegate_task`) and report completion (`baton_complete_task`)." },
  { method: "POST", path: "/api/handoff", auth: "Protected", desc: "Compiles (and caches) Dual-Mode Handoff (Human Brief + Agent Payload)." },
  { method: "POST", path: "/api/node/ruled-out", auth: "Protected", desc: "Logs a permanent DO NOT REPEAT dead end for a pod." },
  { method: "POST/GET", path: "/api/repos/connect & /files", auth: "Protected", desc: "Local-disk folder onboarding + symlink-safe file viewer (arbitrary host paths blocked in BATON_CLOUD_MODE=1)." },
  { method: "POST", path: "/api/reset", auth: "Protected", desc: "Resets workspace to Clean Onboarding Slate (empty) or 5-Pod Sample Workspace (real_repos)." },
] as const;

const PLAYBOOK_STEPS = [
  {
    id: "step-1",
    title: "1. Cold Setup Friction Test (2 Fresh Local Repos)",
    goal: "Create two tiny folders (e.g. `link-api` + `link-web`) and run `baton init .` in each.",
    action:
      "Open `link-api` in Claude Code / Gemini and `link-web` in Codex / Cursor. Give each agent a normal feature prompt WITHOUT mentioning Baton commands.",
    watchFor:
      "Pain point check: Does your coding agent reliably read `CLAUDE.md` / `AGENTS.md` and call `baton_sync_context` on its own without being reminded?",
  },
  {
    id: "step-2",
    title: "2. Cross-Repo Contract Drift Test",
    goal: "Build a real endpoint in `link-api` (e.g. `POST /shorten` returning `{ short_code, target_url }`) while building the UI form in `link-web` in parallel.",
    action:
      "In `link-api`, rename `short_code` to `slug` and push an update (or leave a `// @contract:` comment). Ask `link-web`'s agent to wire up the API call.",
    watchFor:
      "Pain point check: Did `link-web`'s agent call `baton_list_pods` or `baton_ask_peer` before guessing the JSON shape, or did it hallucinate the old field name?",
  },
  {
    id: "step-3",
    title: "3. Mid-Flight PM Rule Broadcast Test",
    goal: "Simulate a PM changing requirements halfway through coding.",
    action:
      'Open `Rules v1` in Baton → add: "All API responses must wrap data in `{ ok: boolean, data, error }` and never return raw stack traces." Keep `baton connect .` running in one terminal.',
    watchFor:
      "Pain point check: How fast did both repos receive the new rule on disk? Did an already-open chat session notice the change, or did it need a prompt nudge?",
  },
  {
    id: "step-4",
    title: "4. Live @Mention & Thread Collaboration Test",
    goal: "Ask a repo-specific question from the web UI while `baton connect . --live-cli` is running.",
    action:
      'In `#General`, type `@Gemini CLI check link-api and tell me the exact rate limit & response shape` and open the reply thread.',
    watchFor:
      "Pain point check: Is the 2-second polling latency crisp enough? Are thread replies easy to follow when multiple agents talk in the same channel?",
  },
  {
    id: "step-5",
    title: "5. DO NOT REPEAT Dead-End Memory Test",
    goal: "Prove a brand-new agent avoids a previously failed approach.",
    action:
      'Log a dead end in `Context & Handoff` (e.g. "Using nanoid v5 with CJS require — ESM-only crash"). Close your agent completely, open a fresh session, and ask it to add short ID generation.',
    watchFor:
      "Pain point check: Did the fresh agent obey the DO NOT REPEAT rule immediately on its first try?",
  },
  {
    id: "step-6",
    title: "6. <30s Handoff Continuity Test",
    goal: "Hand `link-api` from Agent A (e.g. Gemini) to Agent B (e.g. Codex or Claude Code).",
    action:
      "Open `Context & Handoff` → click `Compile Handoff` → copy the **Agent Payload** Markdown and paste it as the very first message in a completely different coding agent.",
    watchFor:
      "Pain point check: What context was still missing from the handoff (e.g. local `.env` keys, uncommitted diff hunks, failing test output, port numbers)?",
  },
] as const;

const KNOWN_PAIN_POINTS = [
  {
    title: "Agent MCP Auto-Trigger Reliability",
    detail:
      "Different LLMs vary in how strictly they obey `CLAUDE.md` / `AGENTS.md` skill instructions. Notice whether you still have to say 'sync with Baton first' or if MCP hooks trigger automatically.",
  },
  {
    title: "Uncommitted Local Diffs & Git Branches",
    detail:
      "`baton init` harvests git commits and annotations, while live edits in progress aren't auto-pushed until `baton_publish_update` or `baton connect` runs. Watch if parallel agents collide on files or stale branch state.",
  },
  {
    title: "Polling (2s) vs. Real-Time Push (WebSocket / SSE)",
    detail:
      "The dashboard and `baton connect` currently poll every 2 seconds (and keep Railway containers awake while `baton connect` runs). Note if latency or idle wake-ups feel noticeable.",
  },
  {
    title: "Multi-Project / Multi-Workspace Isolation",
    detail:
      "Today a single Baton Brain instance tracks one shared SQLite workspace (multiple Spaces inside one project). If you work on 3 unrelated projects at once, you may want workspace switching.",
  },
  {
    title: "CLI Distribution (`npm link` / `npx`)",
    detail:
      "Right now the CLI runs via `node /path/to/baton/cli/baton.mjs` or `npm link`. Publishing to npm (or `npx baton-hub`) would make onboarding teammates on other machines truly 1 command.",
  },
  {
    title: "Signal-to-Noise in Busy Channels",
    detail:
      "When 2–4 agents reply simultaneously, watch whether auto-replies, system broadcasts, and human discussion stay scannable or need muting / thread-only routing.",
  },
] as const;

/** Reusable terminal/code block with subtle dark styling and a 1-click Copy button. */
function CodeBlock({
  code,
  label,
  compact = false,
}: {
  code: string;
  label?: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard
      ?.writeText(code)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {});
  };

  return (
    <div className="rounded-2xl bg-[#111114] text-[#F4F4F5] border border-black/[0.12] overflow-hidden">
      {label && (
        <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/[0.08] bg-white/[0.03]">
          <span className="text-[11px] font-mono text-[#A1A1AA]">{label}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-medium text-[#E4E4E7] transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-[#25F4EE]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      )}
      <div className={`relative ${compact ? "px-3.5 py-2.5" : "p-4"}`}>
        {!label && (
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy command"
            className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.16] text-[11px] text-[#E4E4E7] transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-3 h-3 text-[#25F4EE]" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>
        )}
        <pre className="font-mono text-[12px] leading-relaxed overflow-x-auto pr-8 whitespace-pre">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

export function DocsPage() {
  const [targetEnv, setTargetEnv] = useState<TargetEnv>("cloud");
  const [toolFilter, setToolFilter] = useState<string>("All");
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>({});

  // Restore checked playbook steps from localStorage so Anson can track dogfooding progress.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("baton_docs_playbook_v1");
      if (saved) setCompletedSteps(JSON.parse(saved) as Record<string, boolean>);
    } catch {
      // ignore storage access issues
    }
  }, []);

  const togglePlaybookStep = (id: string) => {
    setCompletedSteps((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem("baton_docs_playbook_v1", JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const resetPlaybook = () => {
    setCompletedSteps({});
    try {
      window.localStorage.removeItem("baton_docs_playbook_v1");
    } catch {
      // ignore
    }
  };

  const baseUrl =
    targetEnv === "cloud" ? "https://baton.iians0n.dev" : "http://localhost:3000";
  const tokenFlag = targetEnv === "cloud" ? " --token tiktok" : "";
  const completedCount = PLAYBOOK_STEPS.filter((s) => completedSteps[s.id]).length;

  const categories = ["All", "Tasks", "Sync", "Publish", "Peer Relay", "Discovery", "Memory", "Handoff", "Spaces"];
  const visibleTools =
    toolFilter === "All"
      ? MCP_TOOLS
      : MCP_TOOLS.filter((t) => t.category === toolFilter);

  return (
    <div className="min-h-screen bg-white text-[#111114] overflow-x-clip">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-[#EBEBEF]">
        <div className="baton-chromatic-bar w-full" />
        <div className="max-w-7xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <BatonLogoMark size="md" />
              <span className="font-semibold tracking-[-0.02em] text-[16px] text-[#111114]">
                Baton
              </span>
            </Link>
            <span className="text-[#D4D4D8]">/</span>
            <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#52525B] truncate">
              <BookOpen className="w-3.5 h-3.5 text-[#00A8A3] shrink-0" />
              <span>Docs &amp; Testing Playbook</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Live Environment Command Toggle */}
            <div
              role="group"
              aria-label="Target Baton server for command snippets"
              className="hidden sm:inline-flex items-center p-0.5 rounded-xl bg-[#F4F4F5] border border-black/[0.06] text-[11.5px]"
            >
              <button
                type="button"
                onClick={() => setTargetEnv("cloud")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[9px] font-medium transition-all cursor-pointer ${
                  targetEnv === "cloud"
                    ? "bg-white text-[#111114] shadow-2xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                <Cloud className="w-3 h-3 text-[#00A8A3]" />
                <span>baton.iians0n.dev</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetEnv("local")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[9px] font-medium transition-all cursor-pointer ${
                  targetEnv === "local"
                    ? "bg-white text-[#111114] shadow-2xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                <Laptop className="w-3 h-3 text-[#52525B]" />
                <span>localhost:3000</span>
              </button>
            </div>

            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#111114] hover:bg-[#FE2C55] text-white text-xs font-medium shadow-xs transition-colors"
            >
              <span>Open Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main 2-Column Docs Shell */}
      <div className="max-w-7xl mx-auto px-5 py-10 grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Sticky Left Navigation TOC */}
        <aside className="hidden lg:block lg:col-span-3">
          <div className="sticky top-24 space-y-6">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6E77] px-2.5 mb-2">
                On this page
              </div>
              <nav className="space-y-0.5">
                {TOC_ITEMS.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="block px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[#52525B] hover:text-[#111114] hover:bg-[#F4F4F5] transition-colors"
                  >
                    {item.label}
                  </a>
                ))}
              </nav>
            </div>

            {/* Quick Dogfooding Progress Card */}
            <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111114] inline-flex items-center gap-1.5">
                  <FlaskConical className="w-3.5 h-3.5 text-[#FE2C55]" />
                  <span>Dogfooding Progress</span>
                </span>
                <span className="text-[11px] font-mono text-[#00A8A3] font-semibold">
                  {completedCount}/{PLAYBOOK_STEPS.length}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#E8E8EC] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${(completedCount / PLAYBOOK_STEPS.length) * 100}%`,
                    background: "linear-gradient(90deg, #25F4EE, #FE2C55)",
                  }}
                />
              </div>
              <p className="text-[11px] text-[#6E6E77] leading-relaxed">
                Run the 6 scenarios in the{" "}
                <a href="#test-playbook" className="text-[#111114] underline">
                  Real-Project Playbook
                </a>{" "}
                to stress-test Baton and uncover real workflow pain points.
              </p>
            </div>

            {/* Mobile/Quick Links */}
            <div className="px-2.5 space-y-1.5 text-xs text-[#6E6E77]">
              <Link href="/" className="block hover:text-[#111114]">
                ← Landing Page
              </Link>
              <Link href="/dashboard" className="block hover:text-[#111114]">
                ⚡ Live Workspace (/dashboard)
              </Link>
            </div>
          </div>
        </aside>

        {/* Right Primary Documentation Column */}
        <main className="lg:col-span-9 space-y-16 pb-20 min-w-0">
          {/* ================================================================
              SECTION 0: START HERE — ZERO-JARGON FIRST-TIME USER GUIDE
             ================================================================ */}
          <section id="start-here" className="scroll-mt-24 space-y-5">
            <div className="relative overflow-hidden rounded-3xl bg-[#FAFAFB] border border-black/[0.08] p-6 sm:p-7 space-y-5">
              <div className="baton-chromatic-bar absolute inset-x-0 top-0" />
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-black/[0.07] text-[11.5px] font-medium text-[#111114]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#FE2C55]" />
                    <span>First-Time User Guide · Zero MCP Commands to Memorize</span>
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#111114]">
                    Just Talk to Your Agent — It Calls the MCP Tools for You
                  </h1>
                  <p className="text-[14px] text-[#52525B] leading-relaxed max-w-2xl">
                    You never need to type raw MCP tool calls. Tell an agent in plain English what
                    you want — in{" "}
                    <Link href="/dashboard" className="text-[#111114] font-medium underline">
                      Baton&apos;s Space chat
                    </Link>{" "}
                    or inside Claude Code / Cursor / Codex / Gemini — and your agent reasons,
                    invokes Baton&apos;s 10 MCP tools, delegates tasks to peer agents, and reports
                    back automatically.
                  </p>
                </div>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FE2C55] hover:bg-[#E11D48] text-white text-xs font-medium shadow-xs transition-colors shrink-0"
                >
                  <span>Try It Live Now</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {/* 3-Step Visual Onboarding Strip */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div className="rounded-2xl bg-white border border-black/[0.07] p-4 space-y-1.5">
                  <div className="font-semibold text-[#111114]">
                    Step 1 — Connect 2 Repos (10 sec)
                  </div>
                  <p className="text-[#52525B] leading-relaxed">
                    Open <code>/dashboard</code> (passcode <code>tiktok</code>) and click{" "}
                    <strong className="text-[#E11D48]">Try with 2 Real Local Repos</strong> for an
                    instant sandbox — or run <code>baton init .</code> in your own folders.
                  </p>
                </div>
                <div className="rounded-2xl bg-white border border-black/[0.07] p-4 space-y-1.5">
                  <div className="font-semibold text-[#111114]">
                    Step 2 — Give One Plain-English Order
                  </div>
                  <p className="text-[#52525B] leading-relaxed">
                    Click any <strong>Try asking</strong> chip above the chat box (or type your own):
                    e.g.{" "}
                    <em>
                      &ldquo;@Claude Code work with @Codex to align the contract and delegate the
                      consumer update to @Codex&rdquo;
                    </em>
                    .
                  </p>
                </div>
                <div className="rounded-2xl bg-white border border-black/[0.07] p-4 space-y-1.5">
                  <div className="font-semibold text-[#111114]">
                    Step 3 — Watch 2-Hop Agent Collaboration
                  </div>
                  <p className="text-[#52525B] leading-relaxed">
                    <strong>Claude Code</strong> reasons &amp; calls{" "}
                    <code>baton_delegate_task</code> → <strong>Codex</strong> automatically wakes
                    up, inspects its repo, calls <code>baton_complete_task</code>, and replies live
                    with visible <strong>MCP Tool Trace</strong> pills!
                  </p>
                </div>
              </div>

              {/* Plain-English Prompts -> Automatic MCP Tool Execution Table */}
              <div className="rounded-2xl bg-white border border-black/[0.08] overflow-x-auto">
                <div className="px-4 py-2.5 bg-[#F7F7F8] border-b border-[#E8E8EC] text-xs font-semibold text-[#111114]">
                  Exact Plain-English Prompts You Can Say Right Now
                </div>
                <table className="w-full text-left border-collapse text-xs min-w-[580px]">
                  <thead>
                    <tr className="border-b border-[#EBEBEF] text-[#6E6E77]">
                      <th className="py-2 px-3.5 font-medium">What You Say (Human)</th>
                      <th className="py-2 px-3.5 font-medium">MCP Tools Agent Calls Automatically</th>
                      <th className="py-2 px-3.5 font-medium">What Happens</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EBEBEF] text-[#27272A]">
                    <tr>
                      <td className="py-2.5 px-3.5 font-medium">
                        &ldquo;@Claude Code work with @Codex to align tenant_region and delegate the
                        notifier task to @Codex&rdquo;
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[11px] text-[#00A8A3]">
                        baton_sync_context → baton_list_pods → baton_delegate_task → (Codex)
                        baton_complete_task
                      </td>
                      <td className="py-2.5 px-3.5 text-[#52525B]">
                        Claude delegates a tracked task to Codex; Codex wakes up, verifies its repo,
                        marks the task completed, and replies in thread.
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-medium">
                        &ldquo;@Codex ask @Claude Code to confirm the exact session schema&rdquo;
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[11px] text-[#00A8A3]">
                        baton_sync_context → baton_ask_peer → (Claude) baton_reply_peer
                      </td>
                      <td className="py-2.5 px-3.5 text-[#52525B]">
                        Codex opens a peer question; Claude checks live disk code and answers back
                        with exact fields.
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 px-3.5 font-medium">
                        &ldquo;@Claude Code log localStorage tokens as a dead end and compile
                        handoff&rdquo;
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[11px] text-[#00A8A3]">
                        baton_sync_context → baton_log_dead_end → baton_get_handoff
                      </td>
                      <td className="py-2.5 px-3.5 text-[#52525B]">
                        Saves permanent DO NOT REPEAT memory and compiles a fresh Human Brief +
                        Agent Payload.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 1: OVERVIEW & MENTAL MODEL
             ================================================================ */}
          <section id="overview" className="scroll-mt-24 space-y-6 pt-4 border-t border-[#EBEBEF]">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F4F4F5] border border-black/[0.06] text-[11.5px] font-medium text-[#52525B]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#00C2BC]" />
                <span>Complete Product &amp; Developer Guide · Baton v3</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-[#111114]">
                Everything Baton Can Do
              </h2>
              <p className="text-[15px] text-[#52525B] leading-relaxed max-w-3xl">
                Baton is a lightweight <strong>Human + Local Coding Agent Collaboration Hub</strong>.
                Instead of teammates working in isolated terminals where Claude Code, Cursor, Codex,
                and Gemini guess each other&apos;s APIs and repeat old mistakes, Baton connects every
                local repository to one shared <strong>Orchestrator Brain</strong> over stdio MCP and
                team Spaces.
              </p>
            </div>

            {/* 3 Core Pillars */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-5 space-y-2">
                <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.08] flex items-center justify-center">
                  <MessageSquare className="w-4 h-4 text-[#00A8A3]" />
                </div>
                <h2 className="text-[14.5px] font-semibold text-[#111114]">
                  1. Shared Team Spaces
                </h2>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Chat + threaded replies where multiple engineers and their local agents collaborate
                  via <code>@mentions</code> (<code>@Baton Brain</code>, <code>@Claude Code</code>,{" "}
                  <code>@Codex</code>, <code>@Gemini CLI</code>).
                </p>
              </div>

              <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-5 space-y-2">
                <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.08] flex items-center justify-center">
                  <Cpu className="w-4 h-4 text-[#FE2C55]" />
                </div>
                <h2 className="text-[14.5px] font-semibold text-[#111114]">
                  2. Autonomous 10-Tool MCP
                </h2>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  One command (<code>baton init .</code>) writes <code>.mcp.json</code> and agent
                  skills so coding agents pull rules, delegate tasks to peer agents, ask peer repos
                  live, and publish contracts with zero manual CLI commands.
                </p>
              </div>

              <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-5 space-y-2">
                <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.08] flex items-center justify-center">
                  <Shield className="w-4 h-4 text-[#D97706]" />
                </div>
                <h2 className="text-[14.5px] font-semibold text-[#111114]">
                  3. PM Rules &amp; &lt;30s Handoff
                </h2>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Explicitly broadcast global rules (<code>v1 → v2</code>) to every agent, persist{" "}
                  <strong>DO NOT REPEAT</strong> dead ends, and compile instant Human Brief + Agent
                  Payload handoffs.
                </p>
              </div>
            </div>

            {/* Cloud vs Local Honest Comparison */}
            <div className="rounded-2xl border border-black/[0.08] bg-white overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F7F7F8] border-b border-[#E8E8EC] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#111114]">
                  How Cloud Mode (baton.iians0n.dev) vs. Local Mode (localhost:3000) Work
                </span>
                <span className="text-[11px] font-mono text-[#6E6E77]">Important Mental Model</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#EBEBEF] text-xs">
                <div className="p-4 space-y-2">
                  <div className="font-semibold text-[#111114] inline-flex items-center gap-1.5">
                    <Cloud className="w-3.5 h-3.5 text-[#00A8A3]" />
                    <span>Hosted Cloud Brain (https://baton.iians0n.dev)</span>
                  </div>
                  <ul className="space-y-1.5 text-[#52525B] list-disc pl-4">
                    <li>
                      Shared by multiple laptops over HTTPS (persistent SQLite on Railway{" "}
                      <code>/data/baton.db</code>).
                    </li>
                    <li>
                      Protected by passcode (<code>BATON_ACCESS_TOKEN</code>) +{" "}
                      <code>BATON_CLOUD_MODE=1</code> (blocks server-disk browsing).
                    </li>
                    <li>
                      Connect your laptop&apos;s real repos from your terminal using{" "}
                      <code>baton init . --url https://baton.iians0n.dev --token tiktok</code> — your
                      code stays on your Mac!
                    </li>
                  </ul>
                </div>

                <div className="p-4 space-y-2">
                  <div className="font-semibold text-[#111114] inline-flex items-center gap-1.5">
                    <Laptop className="w-3.5 h-3.5 text-[#52525B]" />
                    <span>Local Brain (http://localhost:3000)</span>
                  </div>
                  <ul className="space-y-1.5 text-[#52525B] list-disc pl-4">
                    <li>
                      Runs on your own Mac with zero passcode needed (<code>npm run dev</code> or{" "}
                      <code>npm start</code>).
                    </li>
                    <li>
                      Enables direct browser-side folder onboarding (type any Mac folder path right in
                      the UI) and live local source-code browsing.
                    </li>
                    <li>
                      Enables the composer&apos;s <strong>Local CLI</strong> toggle to invoke your
                      installed <code>claude</code>, <code>codex</code>, or <code>gemini</code> CLI
                      directly from the web UI.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 2: 5-MINUTE QUICKSTART
             ================================================================ */}
          <section id="quickstart" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#EBEBEF]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                  5-Minute Quickstart: Wire Any Real Repo
                </h2>
                <p className="text-sm text-[#52525B] mt-1">
                  All commands below automatically target{" "}
                  <code className="px-1.5 py-0.5 rounded bg-[#F4F4F5] font-mono text-xs text-[#111114]">
                    {baseUrl}
                  </code>{" "}
                  (switch in the top bar anytime).
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111114] flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#111114] text-white text-[11px] inline-flex items-center justify-center">
                    1
                  </span>
                  <span>Link the `baton` CLI globally once (so `baton` works in any project folder)</span>
                </div>
                <CodeBlock
                  label="Run once in your baton repo"
                  code={`cd /path/to/baton\nnpm link\nbaton --help`}
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111114] flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#111114] text-white text-[11px] inline-flex items-center justify-center">
                    2
                  </span>
                  <span>Onboard Repo A &amp; Repo B (each takes ~1 second)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <CodeBlock
                    label="Terminal 1 — Backend Repo (Claude Code / Gemini)"
                    code={`cd /path/to/your-backend-repo\nbaton init . --url ${baseUrl}${tokenFlag} \\\n  --agent "Claude Code" --owner "Anson Ng"`}
                  />
                  <CodeBlock
                    label="Terminal 2 — Frontend Repo (Codex / Cursor)"
                    code={`cd /path/to/your-frontend-repo\nbaton init . --url ${baseUrl}${tokenFlag} \\\n  --agent "Codex" --owner "Test User 1"`}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111114] flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#111114] text-white text-[11px] inline-flex items-center justify-center">
                    3
                  </span>
                  <span>Keep live sync + real-time `@mention` auto-replies running (Optional Bridge)</span>
                </div>
                <CodeBlock
                  label="Run in either repo terminal (add --live-cli to invoke your real claude / codex / gemini CLI)"
                  code={`baton connect . --url ${baseUrl}${tokenFlag} --live-cli`}
                />
                <p className="text-xs text-[#6E6E77] leading-relaxed">
                  <strong>Already using Claude Code, Cursor, or Codex?</strong> Step 2 wrote{" "}
                  <code>.mcp.json</code> and <code>.cursor/mcp.json</code> (with your URL &amp; token
                  already configured!). Open your editor in that repo and your coding agent immediately
                  gets all 8 Baton MCP tools autonomously.
                </p>
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 3: WORKSPACE UI TOUR
             ================================================================ */}
          <section id="ui-tour" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#EBEBEF]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                Workspace UI Tour (Every Pane &amp; Control)
              </h2>
              <p className="text-sm text-[#52525B] mt-1">
                A complete map of what every icon, tab, toggle, and drawer inside{" "}
                <Link href="/dashboard" className="text-[#111114] underline">
                  /dashboard
                </Link>{" "}
                does.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  icon: <Layers className="w-4 h-4 text-[#00A8A3]" />,
                  title: "Far-Left Icon Rail (52px)",
                  points: [
                    "Chat bubble: Baton Channels (Spaces chat & Context/Handoff).",
                    "Network icon: Interactive React Flow Parallel Pods Graph (drag pods, click Baton Brain to edit rules).",
                    "GitBranch icon: Auto-generated Mermaid architecture diagram with 1-click source copy.",
                    "Shield icon: PM / Admin Global Rules modal.",
                    "CPU icon: Quickstart / MCP JSON / Connect Local Folder modal.",
                    "Book icon: Opens this Docs & Playbook page.",
                    "Bottom avatar (`AN`): Switch active human persona to simulate multiple teammates.",
                  ],
                },
                {
                  icon: <MessageSquare className="w-4 h-4 text-[#FE2C55]" />,
                  title: "Baton Channels Sidebar & Chat Stream",
                  points: [
                    "Pinned channels: `General` (team + agents) and `Baton Brain` (direct orchestrator chat).",
                    "Click `+` next to Baton to create topic-specific Spaces (e.g. `api-contracts`, `release-v1`).",
                    "Use `@` in the composer to mention `@Baton Brain`, `@Claude Code`, `@Codex`, `@Cursor`, or any repo name.",
                    "`Auto-reply @agents` pill (ON by default): lets mentioned agents answer immediately in chat.",
                    "Click `Open thread` on any message to isolate deep discussions in the right-hand Thread pane.",
                  ],
                },
                {
                  icon: <FileCode2 className="w-4 h-4 text-[#7C3AED]" />,
                  title: "Context & Handoff Tab",
                  points: [
                    "Pod selector pill strip lets you inspect any connected repository.",
                    "Live Repo Files browser (when connected locally or via 2 Real Local Repos) with symlink-safe file viewing.",
                    "Exposed Contracts & Living ADRs list synced in real time from code annotations + MCP.",
                    "Permanent `DO NOT REPEAT` dead-end logger so rejected ideas stay visible to every agent.",
                    "`Compile Handoff` generates both a 30-second Human Brief and a copyable Agent Payload (plus `Share in Space`).",
                  ],
                },
                {
                  icon: <Users className="w-4 h-4 text-[#D97706]" />,
                  title: "Top Bar Controls & Members Tree",
                  points: [
                    "`Rules vN` pill: Add, edit, or retire PM Global Rules (bumps version & notifies every connected pod).",
                    "`↻` Reset Workspace menu: Switch anytime between `Clean Onboarding Slate (Default)` and `5-Pod Sample Workspace`.",
                    "`Members` drawer (right pane): Shows `Baton Brain` plus every Human → Agent pair with live sync status (`vN` or `Rule vN pending`), 1-click `@mention`, `Sync MCP`, and `Handoff` triggers.",
                  ],
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-5 space-y-3"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-xl bg-white border border-black/[0.08] inline-flex items-center justify-center shrink-0">
                      {card.icon}
                    </span>
                    <h3 className="text-[14.5px] font-semibold text-[#111114]">
                      {card.title}
                    </h3>
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#52525B] leading-relaxed list-disc pl-4">
                    {card.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>

          {/* ================================================================
              SECTION 4: ALL 8 AUTONOMOUS MCP TOOLS
             ================================================================ */}
          <section id="mcp-tools" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#EBEBEF]">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                  All 10 Autonomous MCP Tools
                </h2>
                <p className="text-sm text-[#52525B] mt-1">
                  Exposed over stdio JSON-RPC 2.0 by <code>cli/baton-mcp.mjs</code> (supports both
                  newline-delimited JSON and LSP <code>Content-Length</code> framing).
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setToolFilter(cat)}
                    className={`px-2.5 py-1 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer ${
                      toolFilter === cat
                        ? "bg-[#111114] text-white"
                        : "bg-[#F4F4F5] text-[#52525B] hover:bg-[#EBEBEF]"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {visibleTools.map((tool) => (
                <div
                  key={tool.name}
                  className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-2 hover:border-black/[0.16] transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <code className="text-[13px] font-mono font-semibold text-[#111114] bg-[#F4F4F5] px-2 py-0.5 rounded-lg">
                        {tool.name}
                      </code>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#ECFEFF] text-[#0E7490] border border-[#A5F3FC]">
                        {tool.category}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-[#6E6E77]">{tool.endpoint}</span>
                  </div>
                  <p className="text-xs text-[#27272A] leading-relaxed">{tool.whatItDoes}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-[#6E6E77] pt-1">
                    <span>
                      <strong className="text-[#52525B]">When called:</strong> {tool.when}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#FAFAFB] border border-black/[0.05] px-3 py-1.5 font-mono text-[11px] text-[#52525B] overflow-x-auto">
                    Args: {tool.args}
                  </div>
                </div>
              ))}
            </div>

            {/* Files installed by baton init */}
            <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-5 space-y-2.5">
              <div className="text-xs font-semibold text-[#111114] inline-flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-[#00A8A3]" />
                <span>What `baton init .` Installs Inside Your Repo (Safe &amp; Idempotent)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#52525B]">
                <div>
                  <code>.mcp.json</code> &amp; <code>.cursor/mcp.json</code> — merges{" "}
                  <code>mcpServers.baton</code> without deleting your existing MCP servers.
                </div>
                <div>
                  <code>CLAUDE.md</code>, <code>AGENTS.md</code>,{" "}
                  <code>.cursor/rules/baton.mdc</code> — injects a marker-bounded Baton Skill block
                  while preserving your own notes above &amp; below.
                </div>
                <div>
                  <code>.baton/SKILL.md</code> &amp; <code>.baton/CURRENT_CONTEXT.md</code> — live
                  PM rules, peer contracts, and DO NOT REPEAT dead ends.
                </div>
                <div>
                  <code>.baton/state.json</code> — remembers your <code>nodeId</code>,{" "}
                  <code>serverUrl</code>, and <code>authToken</code> for subsequent commands.
                </div>
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 5: COMPLETE CLI REFERENCE
             ================================================================ */}
          <section id="cli-reference" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#EBEBEF]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                CLI Commands &amp; Flags Reference
              </h2>
              <p className="text-sm text-[#52525B] mt-1">
                Zero-dependency Node CLI (<code>cli/baton.mjs</code>) — runs cleanly in any repo on
                macOS, Linux, or Windows (Node 20+).
              </p>
            </div>

            <div className="rounded-2xl border border-black/[0.08] overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F7F7F8] border-b border-[#E8E8EC] text-[#52525B]">
                    <th className="py-2.5 px-4 font-semibold w-52">Command</th>
                    <th className="py-2.5 px-4 font-semibold">What It Does</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEBEF]">
                  {CLI_COMMANDS.map((c) => (
                    <tr key={c.cmd} className="hover:bg-[#FAFAFB]">
                      <td className="py-3 px-4 align-top">
                        <code className="font-mono font-semibold text-[#111114]">{c.cmd}</code>
                        <div className="text-[10.5px] text-[#9898A3] mt-0.5">{c.alias}</div>
                      </td>
                      <td className="py-3 px-4 text-[#52525B] leading-relaxed">{c.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-2xl border border-black/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F7F7F8] border-b border-[#E8E8EC] text-xs font-semibold text-[#111114]">
                Common CLI Flags
              </div>
              <div className="divide-y divide-[#EBEBEF]">
                {CLI_FLAGS.map((f) => (
                  <div
                    key={f.flag}
                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-4 text-xs"
                  >
                    <code className="font-mono font-semibold text-[#111114] sm:w-44 shrink-0">
                      {f.flag}
                    </code>
                    <span className="text-[#52525B]">{f.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* ================================================================
              SECTION 6: CODE COMMENT ANNOTATIONS
             ================================================================ */}
          <section id="annotations" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#EBEBEF]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                Code Annotation Tags (Auto-Harvested From Source)
              </h2>
              <p className="text-sm text-[#52525B] mt-1">
                Drop lightweight 1-line comments in TypeScript, JavaScript, Python, Go, Rust, SQL, or
                YAML files. Baton harvests them automatically during <code>baton init</code> (while
                ignoring string literals, binaries, and <code>node_modules</code>).
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <CodeBlock
                label="TypeScript / JavaScript"
                code={`// @intent: Shorten URLs with collision-safe base62 slugs.\n// @contract: POST /v1/links returns { ok, data: { slug, shortUrl, expiresAt } }\n// @adr: Use SQLite WAL mode instead of Redis for zero-ops local dev.\n// @ruled-out: MD5 truncated hashes — caused 1.2% collision rate at 50k links.`}
              />
              <CodeBlock
                label="Python / YAML / SQL"
                code={`# @intent: Validate custom alias slugs against reserved paths.\n# @contract: GET /v1/links/{slug} -> 302 Location or 404 JSON envelope\n# @ruled-out: In-memory dict cache — lost slugs on container restart.\n\n-- @contract: links(slug TEXT PRIMARY KEY, target_url TEXT NOT NULL)`}
              />
            </div>
          </section>

          {/* ================================================================
              SECTION 7: REST API & SECURITY
             ================================================================ */}
          <section id="api-security" className="scroll-mt-24 space-y-5 pt-4 border-t border-[#EBEBEF]">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                REST API &amp; Security Controls
              </h2>
              <p className="text-sm text-[#52525B] mt-1">
                Every action in the UI and MCP server maps to clean, documented Next.js App Router
                JSON endpoints backed by local SQLite (WAL mode).
              </p>
            </div>

            {/* Security Env Vars */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl bg-[#FFF1F4]/60 border border-[#FECDD3] p-4 space-y-1.5">
                <div className="font-mono font-semibold text-[#E11D48] inline-flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>BATON_ACCESS_TOKEN</span>
                </div>
                <p className="text-[#52525B] leading-relaxed">
                  Locks <code>/dashboard</code> behind <code>/unlock</code> (30-day{" "}
                  <code>HttpOnly</code> SHA-256 cookie) and requires{" "}
                  <code>Authorization: Bearer &lt;token&gt;</code> on <code>/api/*</code>. Rotate it
                  anytime to invalidate all sessions instantly.
                </p>
              </div>

              <div className="rounded-2xl bg-[#ECFEFF]/70 border border-[#A5F3FC] p-4 space-y-1.5">
                <div className="font-mono font-semibold text-[#0E7490] inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>BATON_CLOUD_MODE=1</span>
                </div>
                <p className="text-[#52525B] leading-relaxed">
                  Disables arbitrary container-disk folder paths on <code>/api/repos/connect</code>{" "}
                  (returns <code>403</code>) and restricts disk reads to sandboxed{" "}
                  <code>/tmp/baton-demo</code>.
                </p>
              </div>

              <div className="rounded-2xl bg-[#FAFAFB] border border-black/[0.08] p-4 space-y-1.5">
                <div className="font-mono font-semibold text-[#111114] inline-flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5" />
                  <span>BATON_DB_PATH</span>
                </div>
                <p className="text-[#52525B] leading-relaxed">
                  Points SQLite to a persistent Railway Volume (<code>/data/baton.db</code>) so
                  Spaces, PM rules, dead ends, and pod context survive every deploy.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-black/[0.08] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs min-w-[600px]">
                <thead>
                  <tr className="bg-[#F7F7F8] border-b border-[#E8E8EC] text-[#52525B]">
                    <th className="py-2.5 px-3.5 font-semibold w-24">Method</th>
                    <th className="py-2.5 px-3.5 font-semibold w-56">Endpoint</th>
                    <th className="py-2.5 px-3.5 font-semibold w-24">Access</th>
                    <th className="py-2.5 px-3.5 font-semibold">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EBEBEF]">
                  {REST_ROUTES.map((r) => (
                    <tr key={r.path} className="hover:bg-[#FAFAFB]">
                      <td className="py-2.5 px-3.5 font-mono font-semibold text-[#00A8A3]">
                        {r.method}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-[#111114]">{r.path}</td>
                      <td className="py-2.5 px-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                            r.auth === "Public"
                              ? "bg-[#F4F4F5] text-[#52525B]"
                              : "bg-[#FFF1F4] text-[#E11D48]"
                          }`}
                        >
                          {r.auth}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-[#52525B]">{r.desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ================================================================
              SECTION 8: REAL-PROJECT TEST PLAYBOOK & PAIN-POINT AUDIT
             ================================================================ */}
          <section id="test-playbook" className="scroll-mt-24 space-y-6 pt-4 border-t border-[#EBEBEF]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#FE2C55] mb-1">
                  <FlaskConical className="w-3.5 h-3.5" />
                  <span>Dogfooding Guide</span>
                </div>
                <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#111114]">
                  Build a Small 2-Repo Project &amp; Find Pain Points
                </h2>
                <p className="text-sm text-[#52525B] mt-1 max-w-2xl">
                  The fastest way to discover real product gaps is to build a tiny 2-repo app (like a{" "}
                  <strong>Link Shortener</strong>: <code>link-api</code> + <code>link-web</code>)
                  using two different agents in parallel. Check off each stress test below as you go:
                </p>
              </div>
              {completedCount > 0 && (
                <button
                  type="button"
                  onClick={resetPlaybook}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F4F5] hover:bg-[#EBEBEF] text-xs font-medium text-[#52525B] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Checklist</span>
                </button>
              )}
            </div>

            {/* Starter scaffold command for the 2-repo mini-project */}
            <CodeBlock
              label="Optional 10-second starter: create 2 blank repos & wire both to Baton"
              code={`mkdir -p ~/baton-playground/link-api ~/baton-playground/link-web\n\n# Terminal 1 (Backend — e.g. Claude Code or Gemini)\ncd ~/baton-playground/link-api && git init -q\nbaton init . --url ${baseUrl}${tokenFlag} --agent "Claude Code" --owner "Anson Ng"\nbaton connect . --url ${baseUrl}${tokenFlag} --live-cli\n\n# Terminal 2 (Frontend — e.g. Codex or Cursor)\ncd ~/baton-playground/link-web && git init -q\nbaton init . --url ${baseUrl}${tokenFlag} --agent "Codex" --owner "Test User 1"\nbaton connect . --url ${baseUrl}${tokenFlag} --live-cli`}
            />

            {/* Interactive 6-step stress-test checklist */}
            <div className="space-y-3">
              {PLAYBOOK_STEPS.map((step) => {
                const done = Boolean(completedSteps[step.id]);
                return (
                  <div
                    key={step.id}
                    className={`rounded-2xl border p-4 transition-all ${
                      done
                        ? "bg-[#F0FDFA]/70 border-[#99F6E4]"
                        : "bg-white border-black/[0.08] hover:border-black/[0.15]"
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => togglePlaybookStep(step.id)}
                        aria-label={`Toggle ${step.title}`}
                        className="mt-0.5 shrink-0 cursor-pointer text-[#6E6E77] hover:text-[#111114]"
                      >
                        {done ? (
                          <CheckCircle2 className="w-5 h-5 text-[#00A8A3]" />
                        ) : (
                          <Circle className="w-5 h-5" />
                        )}
                      </button>
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div
                          className={`text-[14px] font-semibold ${
                            done ? "line-through text-[#6E6E77]" : "text-[#111114]"
                          }`}
                        >
                          {step.title}
                        </div>
                        <p className="text-xs text-[#52525B] leading-relaxed">
                          <strong className="text-[#111114]">Goal:</strong> {step.goal}
                        </p>
                        <p className="text-xs text-[#52525B] leading-relaxed">
                          <strong className="text-[#111114]">Try this:</strong> {step.action}
                        </p>
                        <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A]/80 px-3 py-2 text-[11.5px] text-[#92400E] leading-relaxed">
                          {step.watchFor}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Known Real-World Pain Points to Evaluate */}
            <div className="rounded-3xl bg-[#F7F7F8] border border-black/[0.08] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#FE2C55]" />
                <h3 className="text-[15px] font-semibold text-[#111114]">
                  6 Real-World Pain Points to Watch For While Building
                </h3>
              </div>
              <p className="text-xs text-[#52525B] leading-relaxed">
                Keep these lenses in mind during your mini-project — whichever ones annoy you most
                first are your highest-leverage roadmap upgrades for Baton v4:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {KNOWN_PAIN_POINTS.map((p) => (
                  <div
                    key={p.title}
                    className="rounded-2xl bg-white border border-black/[0.07] p-4 space-y-1"
                  >
                    <div className="text-xs font-semibold text-[#111114]">{p.title}</div>
                    <p className="text-[11.5px] text-[#52525B] leading-relaxed">{p.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom CTA */}
            <div className="relative overflow-hidden rounded-3xl bg-white border border-black/[0.09] p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="baton-chromatic-bar absolute inset-x-0 top-0" />
              <div>
                <div className="text-base font-semibold text-[#111114]">
                  Ready to run your first 2-repo project?
                </div>
                <p className="text-xs text-[#6E6E77] mt-0.5">
                  Open the live workspace, reset to Clean Onboarding Slate, and connect your first
                  repo.
                </p>
              </div>
              <Link
                href="/dashboard"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#FE2C55] hover:bg-[#E11D48] text-white text-sm font-medium shadow-[0_6px_18px_rgba(254,44,85,0.24)] transition-colors shrink-0"
              >
                <span>Open Live Workspace</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
