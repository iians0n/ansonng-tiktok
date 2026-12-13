"use client";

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
import toolCatalog from "../../cli/tools.json";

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
  /** Whether workspace passcode authentication is enabled on the server. */
  authEnabled?: boolean;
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

type AgentClientKind = "claude" | "codex" | "gemini" | "cursor";
type InteractiveCliKind = "claude" | "codex" | "gemini";

function escapeShellDoubleQuotes(value: string): string {
  return value.replace(/([\\"`$])/g, "\\$1");
}

/** Keep tool documentation synchronized with the CLI catalog. */
const MCP_TOOLS = toolCatalog as { name: string; description: string }[];

export function CliQuickstartModal({
  open,
  onClose,
  authEnabled = false,
  runtimeStatus,
  onReposConnected,
}: CliQuickstartModalProps) {
  /** Active modal tab: 1-Copy AI Agent vs. Local Folder vs. CLI & Tools reference. */
  const [tab, setTab] = useState<"agent" | "connect" | "terminal">("agent");
  /** Selected AI client for the 1-Copy AI Agent tab. */
  const [agentClient, setAgentClient] = useState<AgentClientKind>("claude");
  /** Selected local CLI for the Interactive CLI & Hooks tab. */
  const [cliAgent, setCliAgent] = useState<InteractiveCliKind>("claude");
  /** Optional teammate name & team/pod used to personalize the starter prompt. */
  const [memberName, setMemberName] = useState("");
  const [memberTeam, setMemberTeam] = useState("");
  /** Optional local-only passcode filled into copied snippets (never persisted or transmitted). */
  const [passcode, setPasscode] = useState("");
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
  const [previewPlan, setPreviewPlan] = useState<{ repoPath: string; owner: string; activeAgent: string; files: string[] } | null>(null);
  const [serverOrigin, setServerOrigin] = useState("");
  /** Most recently connected repositories shown in the green confirmation card. */
  const [connectedResults, setConnectedResults] = useState<
    ConnectedRepoResult[]
  >([]);
  /** Identifier of the most recently copied code block (`init`, `connect`, `json`). */
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  /** Timeout handle used to reset `copiedKey` after 1.8 seconds. */
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (typeof window !== "undefined") setServerOrigin(window.location.origin); }, []);
  const initCommand = `npm run baton -- init /abs/path --url ${serverOrigin || "<origin>"} --dry-run`;
  const planCommand = `npm run baton -- init /abs/path --url ${serverOrigin || "<origin>"} --plan`;

  const mcpUrl = serverOrigin ? `${serverOrigin}/api/mcp` : "/api/mcp";
  const isLoopbackOrigin = Boolean(serverOrigin) && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(serverOrigin);
  const needsToken = Boolean(authEnabled) || (Boolean(serverOrigin) && !isLoopbackOrigin);
  const rawToken = passcode.trim() || "<WORKSPACE_PASSCODE>";
  const safeToken = escapeShellDoubleQuotes(rawToken);

  const clientCommands: Record<Exclude<AgentClientKind, "cursor">, string> = {
    claude: needsToken
      ? `claude mcp add --transport http baton ${mcpUrl} --header "Authorization: Bearer ${safeToken}"`
      : `claude mcp add --transport http baton ${mcpUrl}`,
    codex: needsToken
      ? `export BATON_TOKEN="${safeToken}" && codex mcp add baton --url ${mcpUrl} --bearer-token-env-var BATON_TOKEN`
      : `codex mcp add baton --url ${mcpUrl}`,
    gemini: needsToken
      ? `gemini mcp add --transport http baton ${mcpUrl} -H "Authorization: Bearer ${safeToken}"`
      : `gemini mcp add --transport http baton ${mcpUrl}`,
  };

  const cursorConfigJson = JSON.stringify(
    {
      mcpServers: {
        baton: needsToken
          ? { url: mcpUrl, headers: { Authorization: `Bearer ${rawToken}` } }
          : { url: mcpUrl },
      },
    },
    null,
    2
  );

  const cleanMemberName = memberName.trim();
  const cleanMemberTeam = memberTeam.trim();
  const starterPrompt =
    cleanMemberName && cleanMemberTeam
      ? `Join Baton as ${cleanMemberName} on ${cleanMemberTeam}, then catch me up on what changed, who is blocked, and what I should do next.`
      : cleanMemberName
        ? `Join Baton as ${cleanMemberName}, then catch me up on what changed, who is blocked, and what I should do next.`
        : "Use Baton to catch me up. What changed, who is blocked, and what should I do next?";

  const fullInviteText =
    agentClient === "cursor"
      ? `# 1. Add Baton MCP (${mcpUrl}) to your Cursor / MCP config:\n${cursorConfigJson}\n\n# 2. Paste into your AI assistant:\n${starterPrompt}`
      : `# 1. Connect Baton MCP:\n${clientCommands[agentClient]}\n\n# 2. Paste into your AI assistant:\n${starterPrompt}`;

  const interactiveFlags = [
    `--url ${serverOrigin || "<origin>"}`,
    cleanMemberName ? `--owner "${escapeShellDoubleQuotes(cleanMemberName)}"` : "",
    `--agent ${cliAgent}`,
  ]
    .filter(Boolean)
    .join(" ");
  const interactiveCommand = needsToken
    ? `export BATON_TOKEN="${safeToken}" && baton connect . ${interactiveFlags}`
    : `baton connect . ${interactiveFlags}`;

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
   * two local sample repositories under Baton’s isolated temporary demo root.
   */
  const handleCreateDemoRepos = async () => {
    if (!window.confirm("Create two sample repositories under Baton’s isolated demo directory and write MCP/agent files there? Your existing project folders are not used.")) return;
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
    const normalizedPath = repoPath.trim();
    const planMatches = previewPlan?.repoPath === normalizedPath && previewPlan.owner === owner.trim() && previewPlan.activeAgent === activeAgent;
    if (!planMatches) {
      setConnectingFolder(true);
      try {
        const previewRes = await fetch("/api/repos/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repoPath: normalizedPath, owner: owner.trim() || undefined, activeAgent, preview: true }) });
        const previewData = await previewRes.json();
        if (!previewRes.ok) { setErrorMsg(previewData.error || "Could not preview this folder."); return; }
        setPreviewPlan({ repoPath: normalizedPath, owner: owner.trim(), activeAgent, files: Array.isArray(previewData.files) ? previewData.files : [] });
        return;
      } catch (err) { setErrorMsg(err instanceof Error ? err.message : "Network error previewing folder."); return; }
      finally { setConnectingFolder(false); }
    }
    setConnectingFolder(true);
    try {
      const res = await fetch("/api/repos/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoPath: normalizedPath, owner: owner.trim() || undefined, activeAgent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not connect that folder.");
        return;
      }
      const results = (data.connected || []) as ConnectedRepoResult[];
      setConnectedResults(results);
      setRepoPath("");
      setPreviewPlan(null);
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
                  Add AI Agent or Connect Repository
                </h2>
                <p className="text-[11.5px] text-[#6E6E77]">
                  Copy one command to connect an AI assistant via Streamable HTTP MCP, or wire a local repository folder.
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
                onClick={() => setTab("agent")}
                className={`px-3 py-1.5 rounded-[10px] transition-colors cursor-pointer ${
                  tab === "agent"
                    ? "bg-white text-[#111114] shadow-2xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                AI Agent (1-Copy)
              </button>
              <button
                type="button"
                onClick={() => setTab("connect")}
                className={`px-3 py-1.5 rounded-[10px] transition-colors cursor-pointer ${
                  tab === "connect"
                    ? "bg-white text-[#111114] shadow-2xs"
                    : "text-[#6E6E77] hover:text-[#111114]"
                }`}
              >
                Local Folder (Optional)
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
                Interactive CLI &amp; Hooks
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
          {tab === "agent" ? (
            <div className="space-y-4">
              <p className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2 text-[11.5px] text-[#065F46]">
                No <code className="font-mono font-semibold">baton init</code> required — your AI agent edits code locally, pushes to Git, and shares updates, questions, and handoffs in Baton over MCP.
              </p>
              {/* Optional Member Personalization + Local-Only Passcode Fill */}
              <div className="rounded-2xl bg-[#F7F7F8] border border-black/[0.07] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-[#111114]">
                      1. Personalize teammate invite (optional)
                    </h3>
                    <p className="text-[11px] text-[#6E6E77]">
                      Pre-fills the starter prompt so their agent registers and catches up in one step. No repo setup needed.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="invite-member-name" className="block text-[11px] font-medium text-[#52525B] mb-1">
                      Member name
                    </label>
                    <input
                      id="invite-member-name"
                      type="text"
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      placeholder="Alex"
                      maxLength={80}
                      className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                  <div>
                    <label htmlFor="invite-member-team" className="block text-[11px] font-medium text-[#52525B] mb-1">
                      Team / Pod
                    </label>
                    <input
                      id="invite-member-team"
                      type="text"
                      value={memberTeam}
                      onChange={(e) => setMemberTeam(e.target.value)}
                      placeholder="Payments"
                      maxLength={80}
                      className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                {needsToken && (
                  <div>
                    <label htmlFor="invite-passcode" className="block text-[11px] font-medium text-[#52525B] mb-1">
                      Passcode (optional, only for copy — never saved)
                    </label>
                    <input
                      id="invite-passcode"
                      type="password"
                      autoComplete="off"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Leave blank to use <WORKSPACE_PASSCODE> placeholder"
                      className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs font-mono text-[#111114] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                )}
              </div>

              {/* Client Selector + 1-Line Copyable Command */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#111114]">
                    2. Choose AI client &amp; copy command
                  </h3>
                  <div className="inline-flex flex-wrap items-center gap-1 bg-[#EFEFF2] p-0.5 rounded-xl text-[11.5px] font-medium">
                    {(
                      [
                        { id: "claude", label: "Claude Code" },
                        { id: "codex", label: "Codex CLI" },
                        { id: "gemini", label: "Gemini CLI" },
                        { id: "cursor", label: "Cursor / MCP" },
                      ] as const
                    ).map((client) => (
                      <button
                        key={client.id}
                        type="button"
                        onClick={() => setAgentClient(client.id)}
                        className={`px-2.5 py-1 rounded-[9px] transition-colors cursor-pointer ${
                          agentClient === client.id
                            ? "bg-white text-[#111114] shadow-2xs"
                            : "text-[#6E6E77] hover:text-[#111114]"
                        }`}
                      >
                        {client.label}
                      </button>
                    ))}
                  </div>
                </div>

                {agentClient === "cursor" ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-3 rounded-xl bg-[#18181B] px-3.5 py-2.5 text-white">
                      <span className="text-[11px] font-medium text-[#A1A1AA] shrink-0">MCP URL</span>
                      <code className="flex-1 break-all font-mono text-xs text-[#25F4EE]">
                        {mcpUrl}
                      </code>
                      <button
                        type="button"
                        aria-label="Copy MCP URL"
                        onClick={() => copyText("agent-url", mcpUrl)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer shrink-0"
                      >
                        {copiedKey === "agent-url" ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedKey === "agent-url" ? "Copied" : "Copy URL"}</span>
                      </button>
                    </div>
                    <div className="rounded-xl bg-[#18181B] p-3.5 text-white space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-[#A1A1AA]">
                          mcp.json (Streamable HTTP)
                        </span>
                        <button
                          type="button"
                          aria-label="Copy command"
                          onClick={() => copyText("agent-cmd", cursorConfigJson)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                        >
                          {copiedKey === "agent-cmd" ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedKey === "agent-cmd" ? "Copied" : "Copy command"}</span>
                        </button>
                      </div>
                      <pre className="overflow-x-auto font-mono text-xs leading-relaxed text-[#F4F4F5]">
                        {cursorConfigJson}
                      </pre>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 rounded-xl bg-[#18181B] p-3.5 text-white">
                    <code className="flex-1 break-all font-mono text-xs text-[#F4F4F5]">
                      {clientCommands[agentClient]}
                    </code>
                    <button
                      type="button"
                      aria-label="Copy command"
                      onClick={() => copyText("agent-cmd", clientCommands[agentClient])}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-medium text-white cursor-pointer shrink-0"
                    >
                      {copiedKey === "agent-cmd" ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedKey === "agent-cmd" ? "Copied" : "Copy command"}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Starter Prompt */}
              <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[#1D4ED8]">
                    3. Starter prompt for their assistant
                  </h3>
                  <button
                    type="button"
                    aria-label="Copy prompt"
                    onClick={() => copyText("agent-prompt", starterPrompt)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white hover:bg-[#DBEAFE] border border-[#BFDBFE] px-2.5 py-1 text-[11px] font-medium text-[#1D4ED8] cursor-pointer"
                  >
                    {copiedKey === "agent-prompt" ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedKey === "agent-prompt" ? "Copied" : "Copy prompt"}</span>
                  </button>
                </div>
                <p className="rounded-xl bg-white border border-[#BFDBFE]/80 px-3 py-2 text-xs font-mono text-[#111114] break-words">
                  {starterPrompt}
                </p>
              </div>

              {/* Primary CTA: Copy Full Invite */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-[#6E6E77]">
                  Exposes all 13 MCP tools + live <code className="font-mono">baton://team/updates</code> stream.
                </span>
                <button
                  type="button"
                  onClick={() => copyText("agent-full", fullInviteText)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#111114] hover:bg-[#FE2C55] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  {copiedKey === "agent-full" ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedKey === "agent-full" ? "Copied Full Invite" : "Copy Full Invite"}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-[#FAFAFB] px-3.5 py-2 text-[11px] text-[#52525B]">
                <span>
                  Want automatic repo hooks &amp; interactive terminal switching (<code className="font-mono">/claude</code>, <code className="font-mono">/codex</code>, <code className="font-mono">/gemini</code>)?
                </span>
                <button
                  type="button"
                  onClick={() => setTab("terminal")}
                  className="font-semibold text-[#2563EB] hover:underline cursor-pointer shrink-0"
                >
                  Open Interactive CLI &amp; Hooks →
                </button>
              </div>
            </div>
          ) : tab === "connect" ? (
            <>
              {/* Tab 1A: 1-Click Real Parallel Demo Repos */}
              <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8]">
                      <FolderGit2 className="w-4 h-4" />
                      <span>
                        Create &amp; connect isolated sample repositories
                      </span>
                    </div>
                    <p className="text-xs text-[#1E3A8A]/80 leading-relaxed">
                      Creates two sample TypeScript repositories in Baton’s temporary isolated demo directory, writes MCP and agent files there, and registers the pods in this workspace. Your chosen project folders are not used.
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
                      : "Create isolated sample repos"}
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
                    <label htmlFor="repo-path" className="block text-[11px] font-medium text-[#52525B] mb-1">
                      Absolute Folder Path
                    </label>
                    <input
                      id="repo-path"
                      type="text"
                      required
                      value={repoPath}
                      onChange={(e) => { setRepoPath(e.target.value); setPreviewPlan(null); }}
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
                        onChange={(e) => { setOwner(e.target.value); setPreviewPlan(null); }}
                        placeholder="Anson Ng"
                        className="w-full rounded-xl bg-white border border-black/[0.1] px-3 py-2 text-xs text-[#111114] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div>
                      <label htmlFor="paired-agent" className="block text-[11px] font-medium text-[#52525B] mb-1">
                        Paired Local Coding Agent
                      </label>
                      <select
                        id="paired-agent"
                        aria-label="Paired local coding agent"
                        value={activeAgent}
                        onChange={(e) => { setActiveAgent(e.target.value); setPreviewPlan(null); }}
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
                      ? (previewPlan ? "Connecting…" : "Previewing folder…")
                      : (previewPlan ? "Confirm connect & write files" : "Preview planned files")}
                  </span>
                </button>
              </form>

              {/* Inline API Error Banner */}
              {previewPlan && (
                <section aria-label="Planned local changes" className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3 space-y-2">
                  <div className="text-xs font-semibold text-[#1D4ED8]">Preview · {previewPlan.repoPath}</div>
                  <p className="text-[11px] text-[#1E3A8A]">This read-only preview lists planned Baton files. Nothing has been written and the pod is not registered.</p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 text-[10.5px] font-mono text-[#1E3A8A]">{previewPlan.files.map((file) => <li key={file}>• {file}</li>)}</ul>
                  <div className="space-y-1 text-[10.5px] text-[#1E3A8A]"><p><code>--plan</code> lists files the CLI intends to write. <code>--dry-run</code> prints the repository snapshot only; it makes no server request or file changes.</p><p className="font-mono break-all">{planCommand}</p><p className="font-mono break-all">{initCommand}</p></div>
                </section>
              )}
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
                      Connected {connectedResults.length}{" "}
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
            <div className="space-y-4">
              {/* Interactive Mode + Auto-Hooks Card */}
              <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8]">
                      <Terminal className="w-4 h-4" />
                      <span>Interactive Mode + Auto-Hooks</span>
                    </div>
                    <p className="text-[11.5px] text-[#1E3A8A]/85 leading-relaxed">
                      Running <code className="font-mono font-semibold">baton connect .</code> in your repo runs first-time <code className="font-mono">init</code>, installs lifecycle hooks &amp; MCP configs (omit <code className="font-mono">--no-agent-files</code>), and opens the interactive terminal prompt.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 bg-white/80 border border-[#BFDBFE] p-0.5 rounded-xl text-[11.5px] font-medium">
                    {(
                      [
                        { id: "claude", label: "Claude" },
                        { id: "codex", label: "Codex" },
                        { id: "gemini", label: "Gemini" },
                      ] as const
                    ).map((cli) => (
                      <button
                        key={cli.id}
                        type="button"
                        onClick={() => setCliAgent(cli.id)}
                        className={`px-2.5 py-1 rounded-[9px] transition-colors cursor-pointer ${
                          cliAgent === cli.id
                            ? "bg-[#1D4ED8] text-white shadow-2xs"
                            : "text-[#1E3A8A] hover:bg-white"
                        }`}
                      >
                        {cli.label}
                      </button>
                    ))}
                  </div>
                </div>

                {needsToken && (
                  <div>
                    <label htmlFor="cli-passcode" className="block text-[11px] font-medium text-[#1E3A8A] mb-1">
                      Passcode (optional, only for copy — never saved)
                    </label>
                    <input
                      id="cli-passcode"
                      type="password"
                      autoComplete="off"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="Leave blank to use <WORKSPACE_PASSCODE> placeholder"
                      className="w-full rounded-xl bg-white border border-[#BFDBFE] px-3 py-1.5 text-xs font-mono text-[#111114] focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                )}

                <div className="flex items-center gap-3 rounded-xl bg-[#18181B] p-3.5 text-white">
                  <code className="flex-1 break-all font-mono text-xs text-[#F4F4F5]">
                    {interactiveCommand}
                  </code>
                  <button
                    type="button"
                    aria-label="Copy interactive command"
                    onClick={() => copyText("interactive-cmd", interactiveCommand)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-medium text-white cursor-pointer shrink-0"
                  >
                    {copiedKey === "interactive-cmd" ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedKey === "interactive-cmd" ? "Copied" : "Copy command"}</span>
                  </button>
                </div>

                <p className="text-[11px] text-[#1E3A8A]/80">
                  Run inside your target repo after a one-time <code className="font-mono font-semibold">npm link</code> in the Baton repo (or replace <code className="font-mono">baton</code> with <code className="font-mono">node /path/to/baton/cli/baton.mjs</code>).
                </p>
              </div>

              {/* Auto-Installed Hooks & Env Card */}
              <div className="rounded-2xl bg-[#F7F7F8] border border-black/[0.07] p-4 space-y-2.5">
                <h3 className="text-xs font-semibold text-[#111114]">
                  What gets installed automatically
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px] text-[#3F3F46]">
                  <div className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
                    <div className="font-semibold text-[#111114]">Lifecycle Hooks (<code className="font-mono">baton hook</code>)</div>
                    <p className="font-mono text-[10.5px] text-[#52525B]">
                      .claude/settings.json · .codex/hooks.json · .gemini/settings.json
                    </p>
                    <p>Auto-injects live PM rules, tasks, and @mentions on session start &amp; every prompt.</p>
                  </div>
                  <div className="rounded-xl bg-white border border-black/[0.06] p-3 space-y-1">
                    <div className="font-semibold text-[#111114]">MCP &amp; Repo Context</div>
                    <p className="font-mono text-[10.5px] text-[#52525B]">
                      .mcp.json · .cursor/mcp.json · .baton/*
                    </p>
                    <p>Plus <code className="font-mono">CLAUDE.md</code>, <code className="font-mono">AGENTS.md</code>, <code className="font-mono">GEMINI.md</code>, and <code className="font-mono">.cursor/rules/baton.mdc</code>.</p>
                  </div>
                </div>
                {needsToken && (
                  <p className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E]">
                    Keep <code className="font-mono font-semibold">BATON_TOKEN</code> exported in your shell (e.g. <code className="font-mono">~/.zshrc</code>) — Baton never saves your passcode into repo files, and hooks read <code className="font-mono">BATON_TOKEN</code> from your shell environment.
                  </p>
                )}
              </div>

              {/* Interactive Mode Slash Commands Grid */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#111114]">
                  Interactive prompt commands
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  {[
                    ["/agents", "Show active & installed local CLIs"],
                    ["/claude · /codex · /gemini", "Switch active CLI for this terminal"],
                    ["/auth status · /auth <cli>", "Check or run provider sign-in"],
                    ["/pending · yes · skip", "Inspect, run, or dismiss incoming Baton work"],
                    ["/say <msg> · /brain <question>", "Post to General or ask Baton Brain"],
                    ["/quit", "Exit interactive mode"],
                  ].map(([cmd, desc]) => (
                    <div
                      key={cmd}
                      className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] px-3 py-2"
                    >
                      <div className="font-mono text-[11px] font-semibold text-[#111114]">
                        {cmd}
                      </div>
                      <div className="text-[#52525B]">{desc}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Existing Preview & Advanced CLI Commands */}
              <div className="space-y-2.5 pt-1 border-t border-[#E8E8EC]">
                <h3 className="text-xs font-semibold text-[#111114]">
                  Preview &amp; advanced CLI commands
                </h3>
                <p className="text-xs text-zinc-700">
                  Run these from the Baton checkout after <code className="font-mono">npm ci</code>. Replace <code className="font-mono">/abs/path</code> with a disposable repository to preview before writing files.
                </p>
                {[
                  ["Inspect the snapshot", initCommand],
                  ["Preview managed paths", planCommand],
                  ["Register the pod and install files", initCommand.replace("--dry-run", "--mode replay")],
                  ["Optional · process one inbox cycle", `npm run baton -- connect /abs/path --url ${serverOrigin} --once`],
                  ["Print the MCP client configuration", `node cli/baton.mjs mcp-config --url ${serverOrigin}`],
                ].map(([label, command], index) => (
                  <div key={label} className="space-y-2">
                    <h4 className="text-xs font-semibold text-zinc-900">{index + 1}. {label}</h4>
                    <div className="flex items-center gap-3 rounded-lg bg-zinc-900 p-3 text-white">
                      <code className="flex-1 break-all text-xs">{command}</code>
                      <button type="button" aria-label={`Copy ${label}`} onClick={() => copyText(label, command)}>
                        {copiedKey === label ? <Check size={16}/> : <Copy size={16}/>}
                      </button>
                    </div>
                  </div>
                ))}
                <p className="text-xs leading-5 text-zinc-600">
                  Add <code className="font-mono">--no-agent-files</code> to write only <code className="font-mono">.baton</code> files without native hooks.
                  Supply <code className="font-mono">BATON_TOKEN</code> privately in the client environment when the server requires a passcode.
                </p>
              </div>

              {/* Tab 2 Step 3: Catalog-backed MCP Tools Reference Grid */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114]">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C3AED]" />
                  <span>{MCP_TOOLS.length} MCP tools exposed to your coding agent</span>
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
                        {tool.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
