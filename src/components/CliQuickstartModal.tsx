"use client";

/**
 * ============================================================================
 * FILE: src/components/CliQuickstartModal.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Two-tab onboarding modal for connecting real local repositories and local
 *   coding agents to Baton over MCP. Supports (1) 1-click creation/connection
 *   of 2 parallel local demo git repos or any existing absolute folder path on
 *   disk, and (2) terminal reference commands (`baton init`, `baton connect`),
 *   the 8 MCP tools list, and copyable `.mcp.json` configuration.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - open / onClose: Controls modal visibility and backdrop/close dismissal.
 *   - runtimeStatus: Displays availability badges for installed local CLIs
 *     (`claude`, `codex`, `gemini`) detected by the server.
 *   - onReposConnected: Notifies `BatonApp` after repos are wired on disk so
 *     workspace state refreshes and optionally opens the Context & Handoff tab.
 *   - handleCreateDemoRepos / handleConnectFolder: Call `POST /api/repos/connect`
 *     to scaffold demo repos or scan an existing local directory + write MCP files.
 *   - copyText + timerRef: Clipboard helper with 1800ms visual confirmation and
 *     unmount cleanup.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Updating the local repository onboarding flow, agent dropdown options,
 *     CLI quickstart snippets, or the displayed 8-tool MCP capability grid.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing actual filesystem scanning, `.mcp.json` / `CLAUDE.md` file
 *     generation, or demo repo scaffolding (those live in `POST /api/repos/connect`
 *     and `src/lib/*`).
 *   - Maintain the light-mode dialog styling (`bg-white`, `#F7F7F8` surfaces,
 *     `#18181B` dark code pills).
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/BatonApp.tsx` (opened from `SpacesSidebar`,
 *     `MembersPane`, and `ContextHandoffTab`).
 *   - Calls: `POST /api/repos/connect`.
 * ============================================================================
 */

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  FolderGit2,
  FolderOpen,
  Loader2,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import type { DomainNode, LocalRuntimeStatus } from "@/lib/types";

/** Response entry returned by `POST /api/repos/connect` for each wired local repo. */
interface ConnectedRepoResult {
  /** Newly registered or updated pod node in SQLite. */
  node: DomainNode;
  /** Resolved absolute filesystem path on the host machine. */
  repoPath: string;
  /** List of MCP/skill files written on disk (e.g. `.mcp.json`, `CLAUDE.md`). */
  installedFiles: string[];
  /** Number of source/manifest files harvested during initial scan. */
  harvestedFiles: number;
  /** Number of `@intent` annotations discovered in the repository. */
  intentCount: number;
}

/** Props passed from `BatonApp` into the CLI & Repo Connection Quickstart modal. */
interface CliQuickstartModalProps {
  /** Whether the modal overlay is open. */
  open: boolean;
  /** Closes the modal. */
  onClose: () => void;
  /** Server-probed local CLI binaries (`claude`, `codex`, `gemini`) availability. */
  runtimeStatus?: LocalRuntimeStatus;
  /**
   * Fired after one or more local repos are connected on disk.
   * When `openInspectorForNodeId` is passed, `BatonApp` jumps directly to that
   * pod's Context & Handoff disk file viewer.
   */
  onReposConnected: (
    nodes: DomainNode[],
    openInspectorForNodeId?: string
  ) => Promise<void>;
}

/** Static reference catalog of the 8 stdio MCP tools exposed by `baton mcp`. */
const MCP_TOOLS = [
  {
    name: "baton_sync_context",
    desc: "Auto-called first: pulls & ACKs PM Rules vN, Space mentions, and open peer questions.",
  },
  {
    name: "baton_publish_update",
    desc: "Auto-updates the Brain and posts live contract/ADR updates into the Space.",
  },
  {
    name: "baton_post_space_message",
    desc: "Lets local agents reply directly in Space conversations and threads.",
  },
  {
    name: "baton_ask_peer",
    desc: "Asks another human+agent pod a live schema or contract question.",
  },
  {
    name: "baton_reply_peer",
    desc: "Answers a parallel pod from real local code truth and publishes the contract.",
  },
  {
    name: "baton_list_pods",
    desc: "Discovers all connected pods, active tasks, and exposed contracts.",
  },
  {
    name: "baton_log_dead_end",
    desc: "Saves rejected approaches permanently into DO NOT REPEAT memory.",
  },
  {
    name: "baton_get_handoff",
    desc: "Compiles <30s Human Brief + strict Agent Context Payload.",
  },
];

/** Copyable `.mcp.json` configuration snippet pointing agents at local Baton. */
const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "baton": {
      "command": "baton",
      "args": ["mcp", "--url", "http://localhost:3000"]
    }
  }
}`;

/**
 * Interactive onboarding dialog for connecting real local folders on disk or
 * copying CLI/MCP setup commands.
 */
export function CliQuickstartModal({
  open,
  onClose,
  runtimeStatus,
  onReposConnected,
}: CliQuickstartModalProps) {
  /** Active modal tab: 1-click folder connection vs. manual terminal reference. */
  const [tab, setTab] = useState<"connect" | "terminal">("connect");
  /** User-entered absolute path to an existing local repository folder. */
  const [repoPath, setRepoPath] = useState("");
  /** Optional human owner override (server falls back to git config user.name). */
  const [owner, setOwner] = useState("");
  /** Selected local coding agent paired with the repository pod. */
  const [activeAgent, setActiveAgent] = useState("Claude Code");
  /** Loading flag for the 1-click 2-demo-repos scaffolding action. */
  const [connectingDemo, setConnectingDemo] = useState(false);
  /** Loading flag for connecting a user-specified folder path. */
  const [connectingFolder, setConnectingFolder] = useState(false);
  /** Inline error message surfaced when `/api/repos/connect` fails. */
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** Most recently connected repositories shown in the green confirmation card. */
  const [connectedResults, setConnectedResults] = useState<
    ConnectedRepoResult[]
  >([]);
  /** Identifier of the most recently copied code block (`init`, `connect`, `json`). */
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  /** Timeout handle used to reset `copiedKey` after 1.8 seconds. */
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear any pending copy-confirmation timeout when the modal unmounts.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  // Do not render backdrop or dialog nodes while closed.
  if (!open) return null;

  /** Copies a command/JSON snippet to clipboard and briefly shows a checkmark badge. */
  const copyText = (key: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedKey(key);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopiedKey(null), 1800);
      })
      .catch(() => {});
  };

  /**
   * Triggers `POST /api/repos/connect` with `{ createDemo: true }` to scaffold
   * two real local TypeScript git repos under `/tmp/baton-demo/` and wire MCP.
   */
  const handleCreateDemoRepos = async () => {
    setErrorMsg(null);
    setConnectingDemo(true);
    try {
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createDemo: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to create demo repositories.");
        return;
      }
      const results = (data.connected || []) as ConnectedRepoResult[];
      setConnectedResults(results);
      await onReposConnected(results.map((r) => r.node));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error connecting demo repos."
      );
    } finally {
      setConnectingDemo(false);
    }
  };

  /**
   * Triggers `POST /api/repos/connect` for a user-supplied absolute path on disk,
   * registering the pod and writing `.mcp.json` / agent instruction files.
   */
  const handleConnectFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoPath.trim()) return;
    setErrorMsg(null);
    setConnectingFolder(true);
    try {
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoPath: repoPath.trim(),
          owner: owner.trim() || undefined,
          activeAgent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not connect that folder.");
        return;
      }
      const results = (data.connected || []) as ConnectedRepoResult[];
      setConnectedResults(results);
      setRepoPath("");
      await onReposConnected(results.map((r) => r.node));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error connecting folder."
      );
    } finally {
      setConnectingFolder(false);
    }
  };

  /** Normalized list of local coding agent CLI binaries probed on the host. */
  const detectedClis = [
    { name: "claude", active: Boolean(runtimeStatus?.claudeCli) },
    { name: "codex", active: Boolean(runtimeStatus?.codexCli) },
    { name: "gemini", active: Boolean(runtimeStatus?.geminiCli) },
  ];

  return (
    /* Modal Backdrop (dismisses on outside click) */
    <div
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      {/* Modal Dialog Card */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Connect Local Coding Agent via Autonomous MCP"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white border border-black/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.16)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header: Title, Close Button, Mode Switcher Tabs, and Detected Local CLI Badges */}
        <div className="px-5 pt-4 pb-3 border-b border-[#E8E8EC] bg-[#FAFAFB] space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center text-[#2563EB]">
                <Cpu className="w-4.5 h-4.5" />
              </span>
              <div>
                <h2 className="text-[14.5px] font-semibold text-[#111114]">
                  Connect Real Local Repositories &amp; Agents
                </h2>
                <p className="text-[11.5px] text-[#6E6E77]">
                  Scan real code on disk, auto-write{" "}
                  <code className="font-mono text-[#111114]">.mcp.json</code>{" "}
                  &amp; Baton Skill files, and enable live disk-grounded replies.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Modal Tab Bar + Host CLI Detection Status */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 bg-[#EFEFF2] p-0.5 rounded-xl text-xs font-medium">
              <button
                type="button"
                onClick={() => setTab("connect")}
                className={`px-3 py-1.5 rounded-[10px] transition-colors cursor-pointer ${
                  tab === "connect"
                    ? "bg-white text-[#111114] shadow-2xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                Connect Folder (1-Click)
              </button>
              <button
                type="button"
                onClick={() => setTab("terminal")}
                className={`px-3 py-1.5 rounded-[10px] transition-colors cursor-pointer ${
                  tab === "terminal"
                    ? "bg-white text-[#111114] shadow-2xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                Terminal &amp; MCP Setup
              </button>
            </div>

            {/* Detected Real Local CLIs */}
            <div className="hidden sm:flex items-center gap-1 text-[10.5px] font-mono text-[#6E6E77]">
              <span>Local CLIs:</span>
              {detectedClis.map((cli) => (
                <span
                  key={cli.name}
                  className={`px-1.5 py-0.5 rounded-md border ${
                    cli.active
                      ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
                      : "bg-[#F4F4F5] border-black/[0.06] text-[#9898A3]"
                  }`}
                >
                  {cli.name}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {tab === "connect" ? (
            <>
              {/* Tab 1A: 1-Click Real Parallel Demo Repos */}
              <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8]">
                      <FolderGit2 className="w-4 h-4" />
                      <span>
                        Instant Live Proof — Create &amp; Connect 2 Real Git
                        Repos
                      </span>
                    </div>
                    <p className="text-xs text-[#1E3A8A]/80 leading-relaxed">
                      Creates two real local TypeScript repositories on disk (
                      <code className="font-mono text-[#1E40AF]">
                        /tmp/baton-demo/session-vault
                      </code>{" "}
                      &amp;{" "}
                      <code className="font-mono text-[#1E40AF]">
                        realtime-notifier
                      </code>
                      ), writes{" "}
                      <code className="font-mono text-[#1E40AF]">
                        .mcp.json
                      </code>{" "}
                      +{" "}
                      <code className="font-mono text-[#1E40AF]">
                        CLAUDE.md
                      </code>
                      , and connects both live so you can inspect files and ask
                      their agents about real code immediately.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={connectingDemo || connectingFolder}
                  onClick={() => void handleCreateDemoRepos()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {connectingDemo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-[#60A5FA]" />
                  )}
                  <span>
                    {connectingDemo
                      ? "Creating & wiring repos on disk…"
                      : "Create & Connect 2 Real Parallel Demo Repos"}
                  </span>
                </button>
              </div>

              {/* Tab 1B: Connect Any Existing Folder on Disk */}
              <form
                onSubmit={handleConnectFolder}
                className="rounded-2xl bg-[#F7F7F8] border border-black/[0.07] p-4 space-y-3"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
                  <FolderOpen className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Connect any existing local folder on this machine</span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#52525B] mb-1">
                      Absolute Folder Path
                    </label>
                    <input
                      type="text"
                      required
                      value={repoPath}
                      onChange={(e) => setRepoPath(e.target.value)}
                      placeholder="/Users/you/projects/notes-api"
                      className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs font-mono text-[#111114] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[#52525B] mb-1">
                        Human Owner (optional — defaults to git user)
                      </label>
                      <input
                        type="text"
                        value={owner}
                        onChange={(e) => setOwner(e.target.value)}
                        placeholder="Maya Lin"
                        className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#52525B] mb-1">
                        Paired Local Coding Agent
                      </label>
                      <select
                        value={activeAgent}
                        onChange={(e) => setActiveAgent(e.target.value)}
                        className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
                      >
                        <option value="Claude Code">Claude Code</option>
                        <option value="Gemini">Gemini</option>
                        <option value="Codex">Codex</option>
                        <option value="Cursor">Cursor</option>
                        <option value="Antigravity">Antigravity</option>
                      </select>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={
                    connectingFolder || connectingDemo || !repoPath.trim()
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {connectingFolder ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cpu className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {connectingFolder
                      ? "Scanning & wiring MCP…"
                      : "Scan Folder, Wire MCP & Connect"}
                  </span>
                </button>
              </form>

              {/* Inline API Error Banner */}
              {errorMsg && (
                <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3.5 py-2.5 text-xs text-[#9F1239]">
                  {errorMsg}
                </div>
              )}

              {/* Tab 1C: Real Disk Wiring Confirmation Card */}
              {connectedResults.length > 0 && (
                <div className="rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] p-4 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#047857]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Connected {connectedResults.length} real{" "}
                      {connectedResults.length === 1
                        ? "repository"
                        : "repositories"}{" "}
                      on disk &amp; wired MCP!
                    </span>
                  </div>

                  <div className="space-y-2">
                    {connectedResults.map((res) => (
                      <div
                        key={res.node.id}
                        className="rounded-xl bg-white border border-[#A7F3D0]/70 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold text-[#111114]">
                              {res.node.name}
                            </span>
                            <span className="ml-2 text-[11px] text-[#52525B]">
                              {res.node.humanOwner} · {res.node.activeAgent}
                            </span>
                          </div>
                          {/* Jump directly to the Context & Handoff disk file viewer for this pod */}
                          <button
                            type="button"
                            onClick={async () => {
                              await onReposConnected([res.node], res.node.id);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[11px] font-medium cursor-pointer"
                          >
                            Inspect Files →
                          </button>
                        </div>
                        <div className="text-[11px] font-mono text-[#52525B] truncate">
                          {res.repoPath}
                        </div>
                        <div className="text-[10.5px] text-[#047857]">
                          Written on disk: {res.installedFiles.join(", ")}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-3.5 py-1.5 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
                    >
                      Done — Open Space Chat
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Tab 2 Step 1: One-command CLI setup */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
                  <Terminal className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>1. One-time MCP + Skill wiring inside any repo</span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#18181B] px-4 py-2.5 font-mono text-xs text-white">
                  <span className="truncate">
                    baton init . --agent &quot;Claude Code&quot;
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText("init", 'baton init . --agent "Claude Code"')
                    }
                    aria-label="Copy baton init command"
                    className="shrink-0 p-1 rounded hover:bg-white/10 text-white/70 hover:text-white cursor-pointer"
                  >
                    {copiedKey === "init" ? (
                      <Check className="w-3.5 h-3.5 text-[#34D399]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Tab 2 Step 2: Live Local Bridge Daemon */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
                  <Sparkles className="w-3.5 h-3.5 text-[#059669]" />
                  <span>
                    2. Optional: Live local daemon bridge (auto-syncs rules &amp;
                    replies from disk)
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#18181B] px-4 py-2.5 font-mono text-xs text-white">
                  <span className="truncate">baton connect . --live-cli</span>
                  <button
                    type="button"
                    onClick={() =>
                      copyText("connect", "baton connect . --live-cli")
                    }
                    aria-label="Copy baton connect command"
                    className="shrink-0 p-1 rounded hover:bg-white/10 text-white/70 hover:text-white cursor-pointer"
                  >
                    {copiedKey === "connect" ? (
                      <Check className="w-3.5 h-3.5 text-[#34D399]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <p className="text-xs text-[#6E6E77] leading-relaxed">
                  Keeps <code className="font-mono text-[#111114]">CLAUDE.md</code>,{" "}
                  <code className="font-mono text-[#111114]">AGENTS.md</code>, and{" "}
                  <code className="font-mono text-[#111114]">
                    .cursor/rules/baton.mdc
                  </code>{" "}
                  auto-updated whenever PM rules bump, and answers{" "}
                  <code className="font-mono text-[#111114]">@mentions</code>{" "}
                  directly from local files or your installed{" "}
                  <code className="font-mono text-[#111114]">claude</code> /{" "}
                  <code className="font-mono text-[#111114]">codex</code> /{" "}
                  <code className="font-mono text-[#111114]">gemini</code> CLI.
                </p>
              </div>

              {/* Tab 2 Step 3: 8 Autonomous MCP Tools Reference Grid */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C3AED]" />
                  <span>3. 8 Autonomous MCP tools exposed to your coding agent</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {MCP_TOOLS.map((tool) => (
                    <div
                      key={tool.name}
                      className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] p-3"
                    >
                      <div className="font-mono text-[11.5px] font-semibold text-[#1D4ED8] mb-0.5">
                        {tool.name}
                      </div>
                      <p className="text-[11px] text-[#52525B] leading-relaxed">
                        {tool.desc}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tab 2 Step 4: Auto-generated .mcp.json Snippet */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#52525B]">
                    Auto-generated .mcp.json
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("json", MCP_CONFIG_SNIPPET)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-[#2563EB] hover:underline cursor-pointer"
                  >
                    {copiedKey === "json" ? (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy JSON</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="rounded-xl bg-[#F7F7F8] border border-black/[0.08] p-3 text-[11px] font-mono text-[#18181B] overflow-x-auto">
                  {MCP_CONFIG_SNIPPET}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
