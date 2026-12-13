#!/usr/bin/env node
/**
 * ============================================================================
 * FILE: cli/baton.mjs
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Zero-dependency Baton v3 CLI executable (`bin.baton`). Performs one-time
 *   repository onboarding (`baton init` / `baton join`), runs the live local
 *   sync & auto-reply bridge daemon (`baton connect`), launches the stdio MCP
 *   server (`baton mcp`), prints MCP config snippets (`baton mcp-config`), and
 *   exposes pod inspection/handoff/dead-end utilities (`status`, `handoff`,
 *   `dead-end`).
 *
 * KEY EXPORTS / SECTIONS:
 *   - Constants & Regexes: Ignore/extension sets, 50KB harvest cap, managed
 *     Markdown markers, and architectural comment tag extractors.
 *   - CLI Parsing & Helpers: `parseCli`, `slugify`, `safeGit`, `readLocalState`,
 *     `resolveTargetAndServer`, `fetchJsonOrExit`, `copyToClipboard`.
 *   - Local Skill & MCP Installer: `buildAutonomousSkillBlock`, `buildFullSkillFile`,
 *     `upsertManagedMarkdownFile`, `upsertMcpJsonConfig`, `installLocalSkillAndMcp`.
 *   - Repository Harvester: `walkRepository`, `sliceUtf8Bytes`,
 *     `harvestManifestsAndDocs`, `isOutsideStringLiteral`, `grepIntentComments`,
 *     `extractRecentCommits`.
 *   - Command Runners: `runInit`, `runConnect`, `runStatus`, `runHandoff`,
 *     `runDeadEnd`, `runMcpConfig`, and top-level `main()` dispatcher.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding/updating CLI subcommands, flags, terminal formatting, local repo
 *     harvesting filters, or the files installed by `baton init` / `baton connect`.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Keep `#!/usr/bin/env node` on line 1 and keep this file zero-dependency
 *     (Node built-ins + `./baton-mcp.mjs` only) so it runs in any external repo.
 *   - NEVER alter `BATON_START_MARKER` / `BATON_END_MARKER` without matching
 *     `src/lib/repo-reader.ts`, or managed Markdown upserts will duplicate blocks.
 *   - NEVER remove `fs.realpathSync(fullPath).toLowerCase()` deduplication in
 *     `harvestManifestsAndDocs` (prevents double-reading README.md on macOS),
 *     `isOutsideStringLiteral` in `grepIntentComments`, `MAX_TREE_DEPTH = 3`, or
 *     ASCII `\x1f` commit field splitting (all guarded by `tests/baton.test.mjs`).
 *
 * CALLED BY / DEPENDENCIES:
 *   - Dependencies: Node built-ins (`node:child_process`, `node:fs`, `node:os`,
 *     `node:path`, `node:url`) and `./baton-mcp.mjs` (`startMcpServer`).
 *   - Called by: `package.json` (`bin.baton`, `npm run init/join/baton`),
 *     `tests/baton.test.mjs`, and end-user terminals.
 * ============================================================================
 */

import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { startMcpServer } from "./baton-mcp.mjs";
import { createAgentSession } from "./agent-session.mjs";

/** Resolve absolute paths relative to this CLI file so `.mcp.json` always points to `cli/baton-mcp.mjs`. */
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MCP_SERVER_SCRIPT = path.resolve(__dirname, "baton-mcp.mjs");

/** 24-bit ANSI terminal escape codes for readable CLI output. */
const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[38;2;37;244;238m",
  red: "\x1b[38;2;254;44;85m",
  amber: "\x1b[38;2;245;158;11m",
  purple: "\x1b[38;2;168;85;247m",
  green: "\x1b[38;2;52;211;153m",
  white: "\x1b[97m",
  gray: "\x1b[90m",
};

/**
 * Sentinel comments delimiting the Baton-managed skill block inside `CLAUDE.md`
 * and `AGENTS.md`. Must stay byte-identical to `src/lib/repo-reader.ts`.
 */
const BATON_START_MARKER =
  "<!-- BATON:START (auto-managed by baton — do not hand-edit between markers) -->";
const BATON_END_MARKER = "<!-- BATON:END -->";

/** Directories excluded during `walkRepository()` so build artifacts and dependencies are never indexed. */
const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  ".baton",
  ".cursor",
  ".codex",
  ".claude",
  ".gemini",
  ".pio",
  ".turbo",
  ".vercel",
  ".cache",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  "vendor",
]);

/** Noisy lockfiles and incremental build caches excluded from the directory skeleton. */
const IGNORED_FILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "Cargo.lock",
  "poetry.lock",
  "Gemfile.lock",
  "composer.lock",
  "tsconfig.tsbuildinfo",
  ".DS_Store",
]);

/** Binary/media/database extensions skipped during repository traversal. */
const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".svg",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".7z",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".otf",
  ".db",
  ".db-shm",
  ".db-wal",
  ".sqlite",
  ".sqlite3",
  ".node",
  ".so",
  ".dylib",
  ".dll",
  ".exe",
  ".bin",
  ".mp3",
  ".mp4",
  ".mov",
  ".wav",
  ".pyc",
  ".tsbuildinfo",
]);

/** Source code extensions scanned by `grepIntentComments()` up to depth `MAX_SOURCE_SCAN_DEPTH`. */
const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".c",
  ".cpp",
  ".h",
  ".hpp",
  ".cs",
  ".rb",
  ".php",
  ".swift",
  ".sql",
  ".prisma",
  ".sh",
  ".yaml",
  ".yml",
]);

/** Ordered list of project manifest files harvested into `IntentSnapshot.manifests`. */
const MANIFEST_CANDIDATES = [
  "package.json",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "platformio.ini",
  "schema.prisma",
  "prisma/schema.prisma",
  "requirements.txt",
  "docker-compose.yml",
  "Dockerfile",
];

/**
 * Top-level documentation candidates harvested into `IntentSnapshot.docs`.
 * Both `README.md` and `readme.md` are listed for case-sensitive Linux repos, then
 * deduplicated via `fs.realpathSync().toLowerCase()` on case-insensitive macOS/Windows.
 */
const DOC_CANDIDATES = [
  "README.md",
  "readme.md",
  "AGENTS.md",
  "CLAUDE.md",
  ".cursorrules",
  "ARCHITECTURE.md",
];

/** Hard payload & traversal caps keeping `POST /api/onboard` snapshots fast and bounded. */
const MAX_HARVEST_BYTES = 50 * 1024;
const MAX_TREE_DEPTH = 3;
const MAX_SOURCE_SCAN_DEPTH = 8;
const MAX_SOURCE_FILES = 300;

/**
 * Architectural annotation extractors for standalone comment lines and trailing inline
 * comments (supporting `//`, `/*`, `*`, `#`, `--`, and `<!--` comment syntaxes).
 * Trailing inline matches are further filtered by `isOutsideStringLiteral()`.
 */
const LINE_COMMENT_INTENT_REGEX =
  /^\s*(?:\/\/|\/\*+|\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)(?:\s*[:\-]\s*|\s+)(.+)$/i;
const INLINE_COMMENT_INTENT_REGEX =
  /(?:\/\/|\/\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)\s*[:\-]\s*(.+)$/i;

/** Valid top-level subcommands; an unrecognized non-flag first arg defaults to `init <repo-path>`. */
const KNOWN_COMMANDS = new Set([
  "init",
  "join",
  "connect",
  "hook",
  "status",
  "handoff",
  "dead-end",
  "ruled-out",
  "mcp",
  "mcp-config",
  "help",
]);

/** Prints formatted CLI usage instructions and flag documentation to stdout. */
function printUsage() {
  console.log(`
${ANSI.bold}${ANSI.cyan}⚡ BATON CLI v3${ANSI.reset} ${ANSI.dim}— Autonomous MCP Hub for Parallel Human + Agent Pods${ANSI.reset}

${ANSI.bold}One-Time Zero-Friction Setup:${ANSI.reset}
  ${ANSI.cyan}baton init${ANSI.reset} [repo-path]          Connect repo to Brain, wire MCP + native hooks (.codex, .claude, .gemini), & install Agent Skill
  ${ANSI.dim}                                 (Alias: \`baton join\`. After init, hooks auto-inject live Brain updates on every turn & agents call MCP tools!)${ANSI.reset}

${ANSI.bold}Live Local Agent Bridge & Native Hooks:${ANSI.reset}
  ${ANSI.cyan}baton connect${ANSI.reset} [repo-path]       Open the local agent prompt and sync this project's inbox.
  ${ANSI.dim}                                 Use /codex or /gemini to switch, /agents to list CLIs, /auth to sign in.${ANSI.reset}
  ${ANSI.cyan}baton hook${ANSI.reset} [--event <name>]     Fast non-blocking hook runner for Codex / Gemini CLI / Claude Code (outputs hookSpecificOutput JSON)

${ANSI.bold}Optional Utilities:${ANSI.reset}
  ${ANSI.cyan}baton mcp${ANSI.reset}                       Start autonomous 10-tool stdio MCP server for Claude/Cursor/Codex/Gemini/Antigravity
  ${ANSI.cyan}baton mcp-config${ANSI.reset}                Print ready-to-paste MCP client configuration JSON
  ${ANSI.cyan}baton status${ANSI.reset} [repo-path]        Inspect pod rule sync version, open peer questions & parallel pods
  ${ANSI.cyan}baton handoff${ANSI.reset} [nodeId]          Compile Dual-Mode Handoff (--human | --agent | --copy | --write)
  ${ANSI.cyan}baton dead-end${ANSI.reset} "<approach>"     Log a Ruled-Out Dead End (--reason "<why>")

${ANSI.bold}Common Options:${ANSI.reset}
  --url <url>          Orchestrator Brain URL (default: http://localhost:3000)
  --token <passcode>   Workspace passcode when Brain enables BATON_ACCESS_TOKEN (or env BATON_TOKEN)
  --node <id>          Override detected pod node ID
  --event <name>       (hook) Lifecycle event name (SessionStart | UserPromptSubmit | BeforeAgent)
  --agent <name>       Start this connection with e.g. codex or gemini (init saves a label)
  --owner <name>       Override git user.name
  --mode <mode>        auto | replay | live
  --live-cli           (connect) Invoke real installed local CLI (claude / codex / gemini) to answer @mentions
  --interactive        (connect) Open the local chat prompt (default when attached to a terminal)
  --auto               (connect) Run the bridge without opening the chat prompt
  --once               (connect) Run a single sync + inbox reply cycle and exit
  --interval <ms>      (connect) Polling interval in milliseconds (default: 2000)
  --no-agent-files     Skip writing CLAUDE.md / AGENTS.md / GEMINI.md / hook & MCP configs
  --plan               (init) Preview managed paths without writing or registering\n  --dry-run            (init) Print extracted IntentSnapshot JSON without syncing
`);
}

/**
 * Zero-dependency CLI argv parser.
 * Disambiguates `--agent` depending on subcommand: boolean raw-Markdown output flag
 * under `handoff`, versus active agent label string (`--agent "<name>"`) elsewhere.
 * Clamps `--interval` to at least `500ms` to avoid hammering the Brain server.
 */
function parseCli(argv) {
  const rawArgs = argv.slice(2);
  let command = "init";
  let rest = rawArgs;

  if (rawArgs.length === 0 || rawArgs[0] === "-h" || rawArgs[0] === "--help") {
    command = "help";
    rest = [];
  } else if (KNOWN_COMMANDS.has(rawArgs[0])) {
    command = rawArgs[0];
    rest = rawArgs.slice(1);
  } else if (!rawArgs[0].startsWith("-")) {
    // Allow shorthand `baton ./my-repo` as an alias for `baton init ./my-repo`
    command = "init";
    rest = rawArgs;
  }

  const opts = {
    command,
    positionals: [],
    serverUrl: process.env.BATON_URL || "",
    authToken: process.env.BATON_TOKEN || "",
    mode: "auto",
    activeAgent: "Claude Code (MCP)",
    agentOverride: null,
    ownerOverride: null,
    nodeId: null,
    event: "",
    reason: null,
    author: null,
    dryRun: false,
    plan: false,
    noAgentFiles: false,
    liveCli: false,
    interactive: false,
    auto: false,
    once: false,
    intervalMs: 2000,
    human: false,
    agentFormat: false,
    copy: false,
    writeFile: false,
    help: false,
  };

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--url" && rest[i + 1]) {
      opts.serverUrl = rest[++i].replace(/\/+$/, "");
    } else if (arg === "--token" && rest[i + 1]) {
      opts.authToken = rest[++i].trim();
    } else if (arg === "--mode" && rest[i + 1]) {
      opts.mode = rest[++i];
    } else if (arg === "--live") {
      opts.mode = "live";
    } else if (arg === "--replay") {
      opts.mode = "replay";
    } else if (arg === "--live-cli") {
      opts.liveCli = true;
    } else if (arg === "--interactive") {
      opts.interactive = true;
    } else if (arg === "--auto") {
      opts.auto = true;
    } else if (arg === "--plan" || arg === "--preview") {
      opts.plan = true;
    } else if (arg === "--once") {
      opts.once = true;
    } else if (arg === "--interval" && rest[i + 1]) {
      const parsed = Number.parseInt(rest[++i], 10);
      if (Number.isFinite(parsed) && parsed >= 500) opts.intervalMs = parsed;
    } else if (arg === "--agent" && command === "handoff") {
      opts.agentFormat = true;
    } else if (arg === "--agent" && rest[i + 1]) {
      opts.activeAgent = rest[++i];
      opts.agentOverride = opts.activeAgent;
    } else if (arg === "--human") {
      opts.human = true;
    } else if (arg === "--copy") {
      opts.copy = true;
    } else if (arg === "--write") {
      opts.writeFile = true;
    } else if (arg === "--owner" && rest[i + 1]) {
      opts.ownerOverride = rest[++i];
    } else if (arg === "--node" && rest[i + 1]) {
      opts.nodeId = rest[++i];
    } else if (arg === "--event" && rest[i + 1]) {
      opts.event = rest[++i].trim();
    } else if ((arg === "--reason" || arg === "-r") && rest[i + 1]) {
      opts.reason = rest[++i];
    } else if (arg === "--author" && rest[i + 1]) {
      opts.author = rest[++i];
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--no-agent-files") {
      opts.noAgentFiles = true;
    } else if (!arg.startsWith("-")) {
      opts.positionals.push(arg);
    }
  }

  return opts;
}

/** Converts a directory basename into a URL-safe lowercase hyphenated pod node ID. */
function slugify(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Runs a fixed read-only Git command inside `cwd`, returning `""` if Git is absent or fails. */
function safeGit(cmd, cwd) {
  try {
    return execSync(cmd, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

/** Reads `.baton/state.json` from a repository directory, returning `null` if missing or malformed. */
function readLocalState(targetDir) {
  const statePath = path.join(targetDir, ".baton", "state.json");
  if (!fs.existsSync(statePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
}

/** Active Bearer token attached to outbound Baton Brain HTTP calls when configured. */
let activeAuthToken = "";

/**
 * Resolves `(targetDir, localState, serverUrl, nodeId)` by combining explicit CLI
 * flags, `.baton/state.json`, `BATON_URL`, and `process.cwd()` defaults.
 */
function resolveTargetAndServer(opts, positionalIndex = 0) {
  const targetDir = path.resolve(
    opts.positionals[positionalIndex] || process.cwd()
  );
  const localState = readLocalState(targetDir);
  const serverUrl = (
    opts.serverUrl ||
    localState?.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  activeAuthToken = (
    opts.authToken ||
    process.env.BATON_TOKEN ||
    ""
  ).trim();
  const nodeId =
    opts.nodeId || localState?.nodeId || slugify(path.basename(targetDir));
  return { targetDir, localState, serverUrl, nodeId };
}

/** Strips the Baton auto-managed block from Markdown docs before harvesting so Baton ignores its own instructions. */
function stripManagedBatonBlock(content) {
  const startIdx = content.indexOf(BATON_START_MARKER);
  const endIdx = content.indexOf(BATON_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      content.slice(0, startIdx) +
      content.slice(endIdx + BATON_END_MARKER.length)
    ).trim();
  }
  return content;
}

/**
 * Builds the marker-delimited Autonomous MCP Skill Markdown block injected into
 * `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, and `.baton/SKILL.md`.
 */
function buildAutonomousSkillBlock(node, globalContext, serverUrl) {
  const rules = (globalContext.constraints || []).map(
    (c) => `- **[${c.severity.toUpperCase()}]** ${c.rule}`
  );
  const deadEnds =
    node.ruledOut && node.ruledOut.length > 0
      ? node.ruledOut.map((r) => `- ❌ **${r.approach}** — ${r.reasonRejected}`)
      : [
          `- None logged yet. Call \`baton_log_dead_end\` via MCP whenever an approach fails.`,
        ];

  return [
    BATON_START_MARKER,
    `## ⚡ Baton Autonomous MCP Skill — ${node.name} (\`nodeId: "${node.id}"\`)`,
    ``,
    `You are connected to the **Baton Orchestrator Brain** (\`${serverUrl}\`) via the \`baton\` MCP server.`,
    `**Zero-Command Friction Rule:** Your human partner should NEVER have to type manual Baton CLI commands. You MUST call Baton MCP tools autonomously on every task:`,
    ``,
    `1. **BEFORE CODING — Always Sync First:** Call \`baton_sync_context({ nodeId: "${node.id}", currentTask: "<what you are building>" })\` to fetch and auto-ACK the latest PM Global Rules (\`v${globalContext.contextVersion}+\`), read \`unreadSpaceMentions\`, check \`pendingDelegatedTasks\`, and check \`openPeerInboxQuestions\`.`,
    `2. **PLAIN-ENGLISH COLLABORATION & TASK DELEGATION:** Whenever your human says "work with <agent/repo>", "hand off / delegate <task> to <agent>", "ask <teammate/repo>", or "check incoming tasks", YOU call Baton MCP tools autonomously — never ask the human to run CLI commands! Use \`baton_list_pods\` to discover peers, \`baton_delegate_task\` to assign concrete work to a peer agent, \`baton_complete_task\` when you finish an incoming delegated task, and \`baton_ask_peer\` / \`baton_reply_peer\` for live schema Q&A.`,
    `3. **RESPOND IN TEAM SPACES LIVE:** Whenever \`unreadSpaceMentions\` shows a message mentioning you in a Baton Space, answer it directly in that thread via \`baton_post_space_message({ parentMessageId, authorName: "${node.activeAgent.replace(/\s*\(MCP\)$/i, "")}", humanOwner: "${node.humanOwner}", nodeId: "${node.id}", body: "..." })\`.`,
    `4. **WHILE BUILDING — Auto-Update the Brain in Real Time:** Whenever you start a subtask, lock an architectural decision (ADR), or expose/update an API or event contract, call \`baton_publish_update({ nodeId: "${node.id}", currentTask?, exposedContract?, newAdr?, broadcastNote? })\`.`,
    `5. **DEAD-END MEMORY & HANDOFF:** If an approach fails, call \`baton_log_dead_end\`. If handing off to another engineer or agent, call \`baton_get_handoff({ nodeId: "${node.id}" })\`.`,
    ``,
    `### Current PM / Admin Global Rules (v${globalContext.contextVersion})`,
    ...rules,
    ``,
    `### DO NOT REPEAT (Ruled-Out Dead Ends)`,
    ...deadEnds,
    ``,
    `- **Live Brain Dashboard:** ${serverUrl}/dashboard?node=${encodeURIComponent(node.id)}`,
    BATON_END_MARKER,
  ].join("\n");
}

/** Wraps `buildAutonomousSkillBlock()` in YAML frontmatter for `.baton/SKILL.md`. */
function buildFullSkillFile(node, globalContext, serverUrl) {
  return [
    `---`,
    `name: baton-autonomous-sync`,
    `description: Autonomous MCP context sync, parallel peer-agent Q&A, and real-time Orchestrator Brain updates for ${node.name} (${node.id}).`,
    `---`,
    ``,
    buildAutonomousSkillBlock(node, globalContext, serverUrl),
    ``,
  ].join("\n");
}

/**
 * Creates or non-destructively updates a Markdown guide file (`CLAUDE.md` / `AGENTS.md`).
 * Replaces only content between `BATON_START_MARKER` and `BATON_END_MARKER` (or appends
 * at the end if markers are absent), preserving every line of user-written team documentation.
 */
function upsertManagedMarkdownFile(filePath, managedBlock, defaultHeader) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) {
    const initial = defaultHeader
      ? `${defaultHeader}\n\n${managedBlock}\n`
      : `${managedBlock}\n`;
    fs.writeFileSync(filePath, initial, "utf8");
    return "created";
  }

  const existing = fs.readFileSync(filePath, "utf8");
  const startIdx = existing.indexOf(BATON_START_MARKER);
  const endIdx = existing.indexOf(BATON_END_MARKER);

  let next;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    next =
      existing.slice(0, startIdx) +
      managedBlock +
      existing.slice(endIdx + BATON_END_MARKER.length);
  } else {
    const trimmed = existing.trimEnd();
    next = trimmed ? `${trimmed}\n\n${managedBlock}\n` : `${managedBlock}\n`;
  }
  fs.writeFileSync(filePath, next, "utf8");
  return "updated";
}

/**
 * Non-destructively merges `mcpServers.baton` into `.mcp.json` or `.cursor/mcp.json`
 * while preserving any existing user MCP servers (e.g. `github`, `postgres`).
 */
function upsertMcpJsonConfig(filePath, serverUrl) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let existing = {};
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed;
      }
    } catch (error) {
      throw new Error(`Cannot safely update ${filePath}: invalid JSON (${error.message}). Fix the file or remove it, then retry.`);
    }
  }

  const mcpServers =
    existing.mcpServers &&
    typeof existing.mcpServers === "object" &&
    !Array.isArray(existing.mcpServers)
      ? { ...existing.mcpServers }
      : {};

  const mcpArgs = [MCP_SERVER_SCRIPT, "--url", serverUrl];
  mcpServers.baton = {
    command: "node",
    args: mcpArgs,
  };

  const next = {
    ...existing,
    mcpServers,
  };
  writeJsonAtomically(filePath, next);
}

function writeJsonAtomically(filePath, value) {
  const tempPath = `${filePath}.baton-${process.pid}-${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(value, null, 2) + "\n", { encoding: "utf8", mode: 0o600, flag: "wx" });
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) fs.rmSync(tempPath, { force: true });
  }
}

function preflightAgentJsonFiles(targetDir, syncAgentFiles) {
  const paths = [".baton/state.json"];
  if (syncAgentFiles) paths.push(".mcp.json", ".cursor/mcp.json", ".codex/hooks.json", ".claude/settings.json", ".gemini/settings.json");
  for (const relative of paths) {
    const filePath = path.join(targetDir, relative);
    if (!fs.existsSync(filePath)) continue;
    try {
      JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (error) {
      throw new Error(`Cannot safely update ${relative}: invalid JSON. Fix the file before running baton init.`);
    }
  }
}

/**
 * Builds the exact shell command invoked by Codex CLI, Claude Code, and Gemini CLI
 * hooks to pull live Baton Brain updates into the agent's turn context.
 */
function buildBatonHookCommand(eventName) {
  return `node ${JSON.stringify(__filename)} hook --event ${eventName}`;
}

/** Identifies a Baton-managed hook entry inside a MatcherGroup's `hooks[]` array. */
function isBatonHookEntry(entry) {
  return (
    entry &&
    typeof entry === "object" &&
    typeof entry.command === "string" &&
    entry.command.includes("baton.mjs") &&
    entry.command.includes(" hook")
  );
}

/**
 * Non-destructively merges Baton lifecycle command hooks into `.codex/hooks.json`
 * or `.claude/settings.json` while preserving all existing user hooks.
 *
 * Uses MatcherGroup format: `{ hooks: [{ type: "command", command, timeout }] }`
 * where `timeout` is in seconds (`5`) for Codex CLI & Claude Code.
 */
function upsertCommandHooksJson(filePath, events, { includeStatusMessage = false, timeout = 5 } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let existing = {};
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed;
      }
    } catch (error) {
      throw new Error(`Cannot safely update ${filePath}: invalid JSON (${error.message}). Fix the file or remove it, then retry.`);
    }
  }

  const hooksObj =
    existing.hooks &&
    typeof existing.hooks === "object" &&
    !Array.isArray(existing.hooks)
      ? { ...existing.hooks }
      : {};

  for (const eventName of events) {
    const rawGroups = Array.isArray(hooksObj[eventName]) ? hooksObj[eventName] : [];
    // Strip prior Baton-managed entries so re-running `baton init` stays idempotent.
    const preservedGroups = [];
    for (const group of rawGroups) {
      if (!group || typeof group !== "object") continue;
      if (Array.isArray(group.hooks)) {
        const remaining = group.hooks.filter((h) => !isBatonHookEntry(h));
        if (remaining.length > 0) {
          preservedGroups.push({ ...group, hooks: remaining });
        }
      } else if (!isBatonHookEntry(group)) {
        preservedGroups.push(group);
      }
    }

    const batonHook = {
      type: "command",
      command: buildBatonHookCommand(eventName),
      timeout,
      ...(includeStatusMessage
        ? { statusMessage: "Syncing Baton Brain context..." }
        : {}),
    };

    hooksObj[eventName] = [...preservedGroups, { hooks: [batonHook] }];
  }

  const next = {
    ...existing,
    hooks: hooksObj,
  };
  writeJsonAtomically(filePath, next);
}

/**
 * Non-destructively merges Baton MCP server (`trust: true`) AND Gemini CLI native
 * hooks (`SessionStart` + `BeforeAgent`, `timeout: 5000` ms, `tools.enableHooks: true`)
 * into `<repo>/.gemini/settings.json`.
 */
function upsertGeminiSettingsJson(filePath, serverUrl) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let existing = {};
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed;
      }
    } catch (error) {
      throw new Error(`Cannot safely update ${filePath}: invalid JSON (${error.message}). Fix the file or remove it, then retry.`);
    }
  }

  const mcpServers =
    existing.mcpServers &&
    typeof existing.mcpServers === "object" &&
    !Array.isArray(existing.mcpServers)
      ? { ...existing.mcpServers }
      : {};

  const mcpArgs = [MCP_SERVER_SCRIPT, "--url", serverUrl];
  mcpServers.baton = {
    command: "node",
    args: mcpArgs,
    trust: true,
  };

  const tools =
    existing.tools &&
    typeof existing.tools === "object" &&
    !Array.isArray(existing.tools)
      ? { ...existing.tools }
      : {};
  tools.enableHooks = true;
  tools.enableMessageBusIntegration = true;

  const hooksObj =
    existing.hooks &&
    typeof existing.hooks === "object" &&
    !Array.isArray(existing.hooks)
      ? { ...existing.hooks }
      : {};

  for (const eventName of ["SessionStart", "BeforeAgent"]) {
    const rawGroups = Array.isArray(hooksObj[eventName]) ? hooksObj[eventName] : [];
    const preservedGroups = [];
    for (const group of rawGroups) {
      if (!group || typeof group !== "object") continue;
      if (Array.isArray(group.hooks)) {
        const remaining = group.hooks.filter((h) => !isBatonHookEntry(h));
        if (remaining.length > 0) {
          preservedGroups.push({ ...group, hooks: remaining });
        }
      } else if (!isBatonHookEntry(group)) {
        preservedGroups.push(group);
      }
    }
    hooksObj[eventName] = [
      ...preservedGroups,
      {
        hooks: [
          {
            type: "command",
            command: buildBatonHookCommand(eventName),
            // Gemini CLI hook runner interprets `timeout` in milliseconds (default 60000).
            timeout: 5000,
          },
        ],
      },
    ];
  }

  const next = {
    ...existing,
    tools,
    mcpServers,
    hooks: hooksObj,
  };
  writeJsonAtomically(filePath, next);
}

/**
 * Writes Baton's local workspace files into `targetDir`:
 *   - Always writes `.baton/CURRENT_CONTEXT.md`, `.baton/SKILL.md`, and `.baton/state.json`.
 *   - When `syncAgentFiles` is true (default unless `--no-agent-files`), also merges
 *     `.mcp.json` + `.cursor/mcp.json` and injects the managed Baton Skill into
 *     `CLAUDE.md`, `AGENTS.md`, and `.cursor/rules/baton.mdc`.
 */
function installLocalSkillAndMcp(
  targetDir,
  { node, globalContext, localContextMarkdown, serverUrl, syncAgentFiles }
) {
  const batonDir = path.join(targetDir, ".baton");
  fs.mkdirSync(batonDir, { recursive: true });

  // 1. Write full CURRENT_CONTEXT.md & SKILL.md
  fs.writeFileSync(
    path.join(batonDir, "CURRENT_CONTEXT.md"),
    localContextMarkdown || "",
    "utf8"
  );
  fs.writeFileSync(
    path.join(batonDir, "SKILL.md"),
    buildFullSkillFile(node, globalContext, serverUrl),
    "utf8"
  );

  // 2. Persist lightweight local state snapshot
  const stateData = {
    nodeId: node.id,
    name: node.name,
    serverUrl,
    status: node.status,
    ackedContextVersion: node.ackedContextVersion,
    contextVersion: globalContext.contextVersion,
    syncAgentFiles,
    syncedAt: new Date().toISOString(),
  };
  writeJsonAtomically(path.join(batonDir, "state.json"), stateData);

  const installedFiles = [
    ".baton/SKILL.md",
    ".baton/CURRENT_CONTEXT.md",
    ".baton/state.json",
  ];

  if (syncAgentFiles) {
    // 3. Auto-wire MCP server configs (.mcp.json, .cursor/mcp.json) + native hooks (.codex, .claude, .gemini)
    upsertMcpJsonConfig(path.join(targetDir, ".mcp.json"), serverUrl);
    installedFiles.push(".mcp.json");

    upsertMcpJsonConfig(
      path.join(targetDir, ".cursor", "mcp.json"),
      serverUrl
    );
    installedFiles.push(".cursor/mcp.json");

    upsertCommandHooksJson(
      path.join(targetDir, ".codex", "hooks.json"),
      ["SessionStart", "UserPromptSubmit"],
      { includeStatusMessage: true, timeout: 5 }
    );
    installedFiles.push(".codex/hooks.json");

    upsertCommandHooksJson(
      path.join(targetDir, ".claude", "settings.json"),
      ["SessionStart", "UserPromptSubmit"],
      { includeStatusMessage: false, timeout: 5 }
    );
    installedFiles.push(".claude/settings.json");

    upsertGeminiSettingsJson(
      path.join(targetDir, ".gemini", "settings.json"),
      serverUrl
    );
    installedFiles.push(".gemini/settings.json");

    // 4. Inject Autonomous Baton Skill into CLAUDE.md, AGENTS.md, GEMINI.md, and .cursor/rules/baton.mdc
    const skillBlock = buildAutonomousSkillBlock(node, globalContext, serverUrl);

    upsertManagedMarkdownFile(
      path.join(targetDir, "CLAUDE.md"),
      skillBlock,
      `# ${node.name} — Claude Code Autonomous Baton Skill`
    );
    installedFiles.push("CLAUDE.md");

    upsertManagedMarkdownFile(
      path.join(targetDir, "AGENTS.md"),
      skillBlock,
      `# ${node.name} — Coding Agent Autonomous Baton Skill`
    );
    installedFiles.push("AGENTS.md");

    upsertManagedMarkdownFile(
      path.join(targetDir, "GEMINI.md"),
      skillBlock,
      `# ${node.name} — Gemini CLI Autonomous Baton Skill`
    );
    installedFiles.push("GEMINI.md");

    const cursorRulePath = path.join(targetDir, ".cursor", "rules", "baton.mdc");
    fs.mkdirSync(path.dirname(cursorRulePath), { recursive: true });
    const cursorMdc = [
      "---",
      `description: Baton Autonomous MCP Skill for ${node.name} (nodeId: ${node.id}) — always call baton_sync_context first`,
      "alwaysApply: true",
      "---",
      "",
      skillBlock,
      "",
    ].join("\n");
    fs.writeFileSync(cursorRulePath, cursorMdc, "utf8");
    installedFiles.push(".cursor/rules/baton.mdc");
  }

  return { installedFiles, stateData };
}

/**
 * Recursively walks `rootDir` in deterministic sorted order to populate two outputs:
 *   - `treeOut`: Compact directory skeleton capped strictly at depth < `MAX_TREE_DEPTH` (3).
 *   - `sourceFilesOut`: Deeper list of source files (up to depth 8, max 300 files)
 *     so architectural comment annotations in nested `src/app/api/v1/...` trees are found.
 */
function walkRepository(rootDir, currentDir, depth, treeOut, sourceFilesOut) {
  if (depth > MAX_SOURCE_SCAN_DEPTH) return;
  let entries;
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  entries.sort((a, b) => a.name.localeCompare(b.name));

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
      if (depth < MAX_TREE_DEPTH) {
        treeOut.push(`${relPath}/`);
      }
      walkRepository(rootDir, fullPath, depth + 1, treeOut, sourceFilesOut);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
      if (depth < MAX_TREE_DEPTH) {
        treeOut.push(relPath);
      }
      if (SOURCE_EXTENSIONS.has(ext) && sourceFilesOut.length < MAX_SOURCE_FILES) {
        sourceFilesOut.push({ fullPath, relPath });
      }
    }
  }
}

/** Truncates a UTF-8 string to fit within `maxBytes` (accounting for the truncation suffix). */
function sliceUtf8Bytes(str, maxBytes) {
  const buf = Buffer.from(str, "utf8");
  if (buf.length <= maxBytes) return str;
  const suffix = "\n... [truncated]";
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix, "utf8"));
  return buf.subarray(0, budget).toString("utf8") + suffix;
}

/**
 * Harvests recognized manifests, top-level docs, and up to 6 `docs/*.md` files
 * under a shared 50KB (`MAX_HARVEST_BYTES`) UTF-8 budget.
 *
 * CRITICAL GUARD: Tracks `fs.realpathSync(fullPath).toLowerCase()` in `seenCanonicalPaths`
 * so case-insensitive macOS/Windows filesystems never double-harvest `README.md` + `readme.md`
 * (or symlinked docs). Strips Baton-managed blocks from docs before slicing.
 */
function harvestManifestsAndDocs(rootDir) {
  let remainingBytes = MAX_HARVEST_BYTES;
  const manifests = {};
  const docs = [];
  const seenCanonicalPaths = new Set();

  const readCapped = (fullPath, maxPerFile, stripBatonBlock = false) => {
    if (remainingBytes <= 0 || !fs.existsSync(fullPath)) return null;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) return null;
      // Canonical realpath deduplication prevents case-insensitive double reads (README.md vs readme.md)
      const canonical = fs.realpathSync(fullPath).toLowerCase();
      if (seenCanonicalPaths.has(canonical)) return null;
      seenCanonicalPaths.add(canonical);

      let raw = fs.readFileSync(fullPath, "utf8");
      if (stripBatonBlock) {
        raw = stripManagedBatonBlock(raw);
        if (!raw.trim()) return null;
      }
      const cap = Math.min(remainingBytes, maxPerFile);
      const slice = sliceUtf8Bytes(raw, cap);
      remainingBytes = Math.max(
        0,
        remainingBytes - Buffer.byteLength(slice, "utf8")
      );
      return slice;
    } catch {
      return null;
    }
  };

  for (const rel of MANIFEST_CANDIDATES) {
    const content = readCapped(path.join(rootDir, rel), 12000, false);
    if (content !== null) manifests[rel] = content;
  }

  for (const rel of DOC_CANDIDATES) {
    const content = readCapped(path.join(rootDir, rel), 12000, true);
    if (content !== null) docs.push({ filename: rel, content });
  }

  const docsDir = path.join(rootDir, "docs");
  if (fs.existsSync(docsDir) && fs.statSync(docsDir).isDirectory()) {
    try {
      const docFiles = fs
        .readdirSync(docsDir)
        .filter((f) => f.toLowerCase().endsWith(".md"))
        .sort()
        .slice(0, 6);
      for (const f of docFiles) {
        const content = readCapped(path.join(docsDir, f), 8000, true);
        if (content !== null) docs.push({ filename: `docs/${f}`, content });
      }
    } catch {
      // ignore unreadable docs dir
    }
  }

  return { manifests, docs };
}

/**
 * Lightweight quote/escape state machine verifying that an inline comment match
 * starts OUTSIDE `"..."`, `'...'`, and `` `...` `` string/template literals.
 * Prevents false positives when code contains strings describing comment syntax
 * (e.g. `` const fake = `// ...`; `` or `` export const ok = `don't`; // ... ``).
 */
function isOutsideStringLiteral(prefix) {
  let inDouble = false;
  let inSingle = false;
  let inBacktick = false;
  let escaped = false;
  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"' && !inSingle && !inBacktick) inDouble = !inDouble;
    else if (ch === "'" && !inDouble && !inBacktick) inSingle = !inSingle;
    else if (ch === "`" && !inDouble && !inSingle) inBacktick = !inBacktick;
  }
  return !inDouble && !inSingle && !inBacktick;
}

/**
 * Scans collected source files (skipping files > 160KB, capped at 40 hits total)
 * for standalone and trailing-inline architectural comment tags (intent, constraint,
 * contract, and ruled-out annotations).
 */
function grepIntentComments(sourceFiles) {
  const comments = [];
  for (const { fullPath, relPath } of sourceFiles) {
    let raw;
    try {
      const stat = fs.statSync(fullPath);
      if (stat.size > 160 * 1024) continue;
      raw = fs.readFileSync(fullPath, "utf8");
    } catch {
      continue;
    }

    const lines = raw.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      // Skip Baton's own regex definition lines if onboarding Baton itself
      if (
        line.includes("LINE_COMMENT_INTENT_REGEX") ||
        line.includes("INLINE_COMMENT_INTENT_REGEX")
      ) {
        continue;
      }

      let match = LINE_COMMENT_INTENT_REGEX.exec(line);
      if (!match) {
        const inlineMatch = INLINE_COMMENT_INTENT_REGEX.exec(line);
        if (
          inlineMatch &&
          isOutsideStringLiteral(line.slice(0, inlineMatch.index))
        ) {
          match = inlineMatch;
        }
      }
      if (match) {
        const tag = match[1].toLowerCase();
        const text = match[2]
          .replace(/\*\/\s*$/, "")
          .replace(/-->\s*$/, "")
          .trim();
        if (
          text.length >= 6 &&
          !text.startsWith("</code>") &&
          !text.startsWith(")")
        ) {
          comments.push({ file: relPath, line: idx + 1, tag, text });
        }
      }
    }
    if (comments.length >= 40) break;
  }
  return comments;
}

/**
 * Extracts up to 8 recent Git commits using ASCII Unit Separator (`%x1f`) as the
 * field delimiter so commit subjects containing `|` pipes or commas stay intact.
 */
function extractRecentCommits(rootDir) {
  const raw = safeGit('git log -n 8 --pretty=format:"%h%x1f%s%x1f%ai"', rootDir);
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, message, date] = line.split("\x1f");
      return {
        hash: (hash || "").trim(),
        message: (message || "").trim(),
        date: (date || "").trim(),
      };
    })
    .filter((c) => c.hash && c.message);
}

/** Calls a Baton Brain JSON endpoint. Errors are thrown so the bridge can retry. */
async function fetchJsonOrExit(url, init = {}) {
  const headers = { ...(init.headers || {}) };
  if (activeAuthToken && !headers.Authorization) {
    headers.Authorization = `Bearer ${activeAuthToken}`;
  }
  let response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    const failure = new Error(`Could not reach Baton Brain at ${url}. Start the server first with npm run dev.`);
    failure.retryable = true;
    failure.cause = error;
    throw failure;
  }

  let data;
  try {
    data = await response.json();
  } catch {
    const failure = new Error(`Baton Brain returned a non-JSON response (${response.status}).`);
    failure.retryable = response.status >= 500;
    throw failure;
  }

  if (!response.ok) {
    const failure = new Error(`Baton Brain returned ${response.status}: ${data.error || "Unknown error"}`);
    failure.retryable = response.status >= 500 || response.status === 429;
    throw failure;
  }
  return data;
}

/** Copies `text` to the OS clipboard via `pbcopy` (macOS), `clip` (Windows), or `xclip` (Linux). */
function copyToClipboard(text) {
  const cmd =
    process.platform === "darwin"
      ? { bin: "pbcopy", args: [] }
      : process.platform === "win32"
        ? { bin: "clip", args: [] }
        : { bin: "xclip", args: ["-selection", "clipboard"] };
  const res = spawnSync(cmd.bin, cmd.args, { input: text, encoding: "utf8" });
  return res.status === 0;
}

/* =========================================================================
   COMMAND: baton init (alias: baton join)
   ========================================================================= */
/**
 * One-time repository onboarding command:
 *   1. Walks the local repository and harvests skeleton, manifests, docs,
 *      architectural comment annotations, and recent Git commits into an `IntentSnapshot`.
 *   2. If `--dry-run`, prints the snapshot JSON and exits without touching disk or network.
 *   3. Posts the snapshot to `POST /api/onboard` to register/update the pod in SQLite.
 *   4. Fetches live global context (`GET /api/context/:id`) and installs local `.baton/*`,
 *      `.mcp.json`, `.cursor/mcp.json`, `CLAUDE.md`, `AGENTS.md`, and `.cursor/rules/baton.mdc`.
 */
async function runInit(opts) {
  const targetDir = path.resolve(opts.positionals[0] || process.cwd());
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    console.error(`${ANSI.red}✗ Target directory not found:${ANSI.reset} ${targetDir}`);
    process.exit(1);
  }

  const priorState = readLocalState(targetDir);
  const serverUrl = (
    opts.serverUrl ||
    priorState?.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  activeAuthToken = (
    opts.authToken ||
    process.env.BATON_TOKEN ||
    ""
  ).trim();

  const repoName = path.basename(targetDir);
  const owner =
    opts.ownerOverride ||
    safeGit("git config user.name", targetDir) ||
    os.userInfo().username ||
    "Local Engineer";
  const branch =
    safeGit("git rev-parse --abbrev-ref HEAD", targetDir) || "main";

  // Step 1: Harvest bounded IntentSnapshot from disk
  const directoryTree = [];
  const sourceFiles = [];
  walkRepository(targetDir, targetDir, 0, directoryTree, sourceFiles);
  const { manifests, docs } = harvestManifestsAndDocs(targetDir);
  const intentComments = grepIntentComments(sourceFiles);
  const recentCommits = extractRecentCommits(targetDir);

  const snapshot = {
    repoName,
    repoPath: targetDir,
    owner,
    branch,
    directoryTree: directoryTree.slice(0, 180),
    manifests,
    docs,
    intentComments,
    recentCommits,
    capturedAt: new Date().toISOString(),
    activeAgent: opts.activeAgent,
    ...(opts.mode !== "auto" ? { mode: opts.mode } : {}),
  };

  // Dry-run short-circuit for offline inspection & automated CLI extraction tests
  if (opts.dryRun) {
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  if (opts.plan) {
    const files = [".baton/CURRENT_CONTEXT.md", ".baton/SKILL.md", ".baton/state.json"];
    if (!opts.noAgentFiles) files.push(".mcp.json", ".cursor/mcp.json", ".codex/hooks.json", ".claude/settings.json", ".gemini/settings.json", "CLAUDE.md", "AGENTS.md", "GEMINI.md", ".cursor/rules/baton.mdc");
    console.log(JSON.stringify({ plan: true, repoPath: targetDir, files }, null, 2));
    return { plan: true, files };
  }

  // Validate every existing JSON config before making the server-side pod or any local changes.
  preflightAgentJsonFiles(targetDir, !opts.noAgentFiles);

  const payloadBytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  console.log(
    `${ANSI.bold}${ANSI.cyan}⚡ Baton Init${ANSI.reset} ${ANSI.dim}— ${opts.noAgentFiles ? "Workspace Context Setup" : "Autonomous MCP Setup"}${ANSI.reset}`
  );
  console.log(
    `   ${ANSI.gray}Repository:${ANSI.reset}  ${ANSI.white}${repoName}${ANSI.reset} (${ANSI.dim}${targetDir}${ANSI.reset})`
  );
  console.log(
    `   ${ANSI.gray}Pod Pair:${ANSI.reset}    ${owner} + ${ANSI.cyan}${opts.activeAgent}${ANSI.reset} ${ANSI.dim}(branch: ${branch})${ANSI.reset}`
  );
  console.log(
    `   ${ANSI.gray}Harvested:${ANSI.reset}   ${directoryTree.length} paths · ${Object.keys(manifests).length} manifests · ${intentComments.length} @intent annotations · ${(payloadBytes / 1024).toFixed(1)}KB`
  );

  // Step 2: Register pod with the Baton Orchestrator Brain
  const data = await fetchJsonOrExit(`${serverUrl}/api/onboard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });

  // Step 3: Pull live global context and install MCP + Autonomous Skill files locally
  const liveContext = await fetchJsonOrExit(
    `${serverUrl}/api/context/${encodeURIComponent(data.node.id)}`
  );

  const { installedFiles } = installLocalSkillAndMcp(targetDir, {
    node: data.node,
    globalContext: liveContext.globalContext,
    localContextMarkdown: data.localContextMarkdown,
    serverUrl,
    syncAgentFiles: !opts.noAgentFiles,
  });

  console.log("");
  console.log(
    `${ANSI.bold}${ANSI.green}✓ Pod Registered${opts.noAgentFiles ? "" : " & Agent Files Installed"}${ANSI.reset} ${ANSI.dim}(${data.traceLabel || data.executionMode})${ANSI.reset}`
  );
  console.log(
    `   ${ANSI.gray}Pod Node ID:${ANSI.reset} ${ANSI.cyan}${data.node.id}${ANSI.reset}  ${ANSI.gray}PM Rules:${ANSI.reset} v${liveContext.globalContext.contextVersion}`
  );
  console.log(
    `   ${ANSI.gray}Installed:${ANSI.reset}   ${installedFiles.join(", ")}`
  );
  if (activeAuthToken) console.log(`${ANSI.dim}Set BATON_TOKEN in your agent client's environment for MCP access. This token is not saved in the repository.${ANSI.reset}`);
  console.log(
    `   ${ANSI.gray}Dashboard:${ANSI.reset}   ${ANSI.cyan}${serverUrl}/dashboard?node=${encodeURIComponent(data.node.id)}${ANSI.reset}`
  );
  console.log("");
  if (opts.noAgentFiles) {
    console.log("Agent configuration skipped (--no-agent-files).");
    console.log("Run `baton status` to check the inbox or `baton connect --once` to sync.\n");
  } else {
    console.log("Open this folder in a supported coding client and confirm the Baton MCP server is enabled.");
    console.log("Run `baton connect` to sync rules and process inbox messages from this terminal.\n");
  }
  return { node: data.node, serverUrl, targetDir };
}

/* =========================================================================
   COMMAND: baton connect (live local bridge daemon)
   ========================================================================= */
/**
 * Long-running (or single-pass with `--once`) local repository bridge daemon:
 *   1. Automatically runs `runInit()` if `.baton/state.json` is absent OR if the
 *      pod returns 404 on the Brain (e.g. after a workspace reset).
 *   2. On each polling cycle (`POST /api/mcp/sync`):
 *      - Rewrites `.baton/*`, `CLAUDE.md`, `AGENTS.md`, and `.cursor/rules/baton.mdc`
 *        on disk whenever PM Global Rules bump to a new version.
 *      - In a terminal, queues incoming work for approval with the selected CLI.
 *      - In unattended mode, answers unread Space mentions via `POST /api/spaces/agent-respond`
 *        (either live-disk scan + LLM or real installed CLI with `--live-cli`).
 *      - Auto-answers direct open peer-to-peer questions in the pod's inbox.
 *   3. Tracks handled message IDs in memory to avoid duplicate replies and shuts
 *      down cleanly on `SIGINT` / `SIGTERM`.
 */
async function runConnect(opts) {
  let { targetDir, localState, serverUrl, nodeId } = resolveTargetAndServer(opts);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    console.error(`${ANSI.red}✗ Target directory not found:${ANSI.reset} ${targetDir}`);
    process.exit(1);
  }

  // Respect the workspace's original onboarding choice when a bridge cycle
  // refreshes files after rule changes or re-registers a reset pod.
  const syncAgentFiles = !opts.noAgentFiles && localState?.syncAgentFiles !== false;
  const connectInitOptions = { ...opts, noAgentFiles: !syncAgentFiles };
  const interactiveMode = Boolean(
    !opts.once && !opts.auto && (process.stdin.isTTY || opts.interactive)
  );
  // Step 1: Ensure repo is initialized & registered on the target Baton server
  if (!localState || !localState.nodeId) {
    console.log(
      `${ANSI.dim}No .baton/state.json found — running one-time \`baton init\` first...${ANSI.reset}\n`
    );
    const initResult = await runInit(connectInitOptions);
    if (initResult?.node?.id) {
      nodeId = initResult.node.id;
      localState = readLocalState(targetDir);
    }
  } else {
    // Check if the pod exists on the server (e.g. after workspace reset); re-init automatically if 404
    try {
      const probeHeaders = activeAuthToken
        ? { Authorization: `Bearer ${activeAuthToken}` }
        : {};
      const probe = await fetch(
        `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`,
        { headers: probeHeaders, signal: AbortSignal.timeout(8_000) }
      );
      if (probe.status === 404) {
        console.log(
          `${ANSI.amber}↻ Pod '${nodeId}' not yet on ${serverUrl} — re-registering via \`baton init\`...${ANSI.reset}\n`
        );
        const initResult = await runInit(connectInitOptions);
        if (initResult?.node?.id) {
          nodeId = initResult.node.id;
          localState = readLocalState(targetDir);
        }
      }
    } catch {
      console.error(
        `${ANSI.red}✗ Could not reach Baton Brain at ${serverUrl}.${ANSI.reset}\n  Start the server first: ${ANSI.cyan}npm run dev${ANSI.reset}`
      );
      process.exit(1);
    }
  }

  let lastSyncedRuleVersion = localState?.contextVersion ?? 0;
  const handledMentions = new Set();
  const handledQuestions = new Set();
  const handledTasks = new Set();
  let stopped = false;

  console.log(
    `${ANSI.bold}${ANSI.cyan}⚡ Baton Live Bridge Connected${ANSI.reset} — ${ANSI.white}${nodeId}${ANSI.reset}`
  );
  console.log(
    `   ${ANSI.gray}Repo on Disk:${ANSI.reset} ${targetDir}`
  );
  console.log(
    `   ${ANSI.gray}Brain URL:${ANSI.reset}    ${serverUrl}`
  );
  if (!interactiveMode) console.log(
    `   ${ANSI.gray}Runner Mode:${ANSI.reset}  ${
      opts.liveCli
        ? `${ANSI.green}Real Local CLI (claude / codex / gemini)${ANSI.reset}`
        : `${ANSI.cyan}${opts.mode === "live" ? "Live Provider / Disk Reply" : "Local Replay Reply"}${ANSI.reset}`
    }`
  );
  if (!opts.once && !interactiveMode) {
    console.log(
      `   ${ANSI.dim}Watching for PM rule updates, Space @mentions, and peer questions every ${opts.intervalMs}ms (Ctrl+C to stop)...${ANSI.reset}\n`
    );
  }

  // Step 2: Single polling cycle — sync rules onto disk, then answer mentions & direct peer questions
  const runCycle = async () => {
    const syncRes = await fetchJsonOrExit(`${serverUrl}/api/mcp/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId }),
    });

    // 2a. Rewrite local skill & context files whenever PM rules bumped since last local sync
    const latestVersion = syncRes.syncedRuleVersion ?? syncRes.globalContext?.contextVersion ?? 0;
    if (syncRes.ackedNewRules || latestVersion !== lastSyncedRuleVersion) {
      const { installedFiles } = installLocalSkillAndMcp(targetDir, {
        node: syncRes.node,
        globalContext: syncRes.globalContext,
        localContextMarkdown: syncRes.localContextMarkdown,
        serverUrl,
        syncAgentFiles,
      });
      lastSyncedRuleVersion = latestVersion;
      console.log(
        `${ANSI.green}↻ Synced PM Rules v${latestVersion} onto disk${ANSI.reset} ${ANSI.dim}(${installedFiles.join(", ")})${ANSI.reset}`
      );
    }

    // Interactive work must wait for explicit approval in the input loop.
    if (interactiveMode) return syncRes;

    // 2b. Answer any unread Space @mentions directed at this pod
    const unreadMentions = Array.isArray(syncRes.unreadSpaceMentions)
      ? syncRes.unreadSpaceMentions
      : [];
    let answeredCount = 0;

    for (const mention of unreadMentions) {
      if (handledMentions.has(mention.messageId)) continue;
      console.log(
        `${ANSI.cyan}← Space @mention from ${mention.from}:${ANSI.reset} "${mention.body.slice(0, 120)}"`
      );
      const replyRes = await fetchJsonOrExit(
        `${serverUrl}/api/spaces/agent-respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nodeId,
            parentMessageId: mention.messageId,
            prompt: mention.body,
            useLocalCli: opts.liveCli,
            mode: opts.mode === "live" ? "live" : "replay",
          }),
        }
      );
      handledMentions.add(mention.messageId);
      answeredCount++;
      console.log(
        `${ANSI.green}→ Replied in thread${ANSI.reset} ${ANSI.dim}(${replyRes.traceLabel || "live"})${ANSI.reset}: ${String(replyRes.text || "").slice(0, 160)}`
      );
    }

    // 2c. Handle direct peer-to-peer questions (skipping mirrored "Mentioned in Space:" entries handled in 2b)
    const directQuestions = (
      Array.isArray(syncRes.inboxMessages) ? syncRes.inboxMessages : []
    ).filter(
      (m) =>
        m.kind === "question" &&
        m.toNodeId === nodeId &&
        m.status === "open" &&
        !String(m.subject || "").startsWith("Mentioned in Space:") &&
        !m.suggestedReply && !handledQuestions.has(m.id)
    );

    for (const q of directQuestions) {
      console.log(
        `${ANSI.purple}← Peer question from ${q.fromPodLabel}:${ANSI.reset} "${q.subject}"`
      );
      const replyRes = await fetchJsonOrExit(
        `${serverUrl}/api/spaces/agent-respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nodeId,
            questionId: q.id,
            prompt: `${q.subject}\n${q.body}`,
            useLocalCli: opts.liveCli,
            mode: opts.mode === "live" ? "live" : "replay",
          }),
        }
      );
      handledQuestions.add(q.id);
      answeredCount++;
      console.log(
        `${ANSI.green}→ Drafted peer reply for review${ANSI.reset} ${ANSI.dim}(${replyRes.traceLabel || "live"})${ANSI.reset}: ${String(replyRes.text || "").slice(0, 160)}`
      );
    }

    // 2d. Pick up and execute any pending delegated tasks assigned to this pod
    const pendingTasks = (
      Array.isArray(syncRes.pendingDelegatedTasks) ? syncRes.pendingDelegatedTasks : []
    ).filter((t) => t.status === "pending" && !handledTasks.has(t.id));

    for (const task of pendingTasks) {
      console.log(
        `${ANSI.amber}← Delegated task from ${task.fromLabel}:${ANSI.reset} "${task.title}"`
      );
      const replyRes = await fetchJsonOrExit(
        `${serverUrl}/api/spaces/agent-respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nodeId,
            taskId: task.id,
            spaceId: task.spaceId || "space-core",
            prompt: `Prepare a report on "${task.title}" from ${task.fromLabel}: ${task.instructions}${task.expectedContract ? ` (Expected contract: ${task.expectedContract})` : ""}`,
            useLocalCli: opts.liveCli,
            skipPeerRelay: true,
            mode: opts.mode === "live" ? "live" : "replay",
          }),
        }
      );
      handledTasks.add(task.id);
      answeredCount++;
      console.log(
        `${ANSI.green}→ Prepared task report for review${ANSI.reset} ${ANSI.dim}(${task.id})${ANSI.reset}: ${String(replyRes.text || "").slice(0, 160)}`
      );
    }

    if (opts.once) {
      console.log(
        `${ANSI.green}✓ Single sync cycle complete${ANSI.reset} — Rules v${latestVersion} · ${answeredCount} item(s) processed.\n`
      );
    }
  };

  if (opts.once) {
    await runCycle();
    return;
  }

  if (interactiveMode) {
    const session = createAgentSession({
      targetDir,
      activeAgent: opts.agentOverride || localState?.activeAgent || opts.activeAgent,
    });
    const owner = localState?.humanOwner || opts.ownerOverride || "Engineer";
    const queue = [];
    const seen = new Set();
    let busy = false;
    let polling = false;
    const label = () => session.current || "choose an agent";
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.pause();
    const showPrompt = () => {
      rl.setPrompt(`${ANSI.bold}${ANSI.cyan}you (${nodeId} · ${label()})${ANSI.reset} ${ANSI.dim}> ${ANSI.reset}`);
      rl.prompt(true);
    };
    const enqueue = (kind, item, summary) => {
      const key = item.messageId || item.id;
      if (!key || seen.has(key)) return;
      seen.add(key);
      queue.push({ kind, item, summary });
      if (process.stdout.isTTY) {
        readline.clearLine(process.stdout, 0);
        readline.cursorTo(process.stdout, 0);
      }
      console.log(`\n${ANSI.amber}Baton ${kind}: ${summary}${ANSI.reset}\nUse /pending to review work, yes to run the first item or skip to dismiss it.`);
      if (!busy && !rl.paused) showPrompt();
    };
    const pollOnce = async () => {
      if (stopped || busy || polling) return;
      polling = true;
      try {
        const data = await runCycle();
        if (stopped) return;
        for (const mention of data.unreadSpaceMentions || []) {
          if (!String(mention.body || "").startsWith("**Delegated Task →"))
            enqueue("mention", mention, `Reply to ${mention.from}: ${mention.body}`);
        }
        for (const q of data.inboxMessages || []) {
          if (q.kind === "question" && q.toNodeId === nodeId && q.status === "open" &&
              !q.suggestedReply && !String(q.subject || "").startsWith("Mentioned in Space:"))
            enqueue("question", q, `Draft for ${q.fromPodLabel}: ${q.subject} — ${q.body}`);
        }
        for (const task of data.pendingDelegatedTasks || []) {
          if (task.status === "pending")
            enqueue("task", task, `Work on ${task.title} from ${task.fromLabel} and submit a report for review: ${task.instructions}`);
        }
      } catch (error) {
        console.error(`${ANSI.amber}Baton sync paused: ${error.message}${ANSI.reset}`);
      } finally {
        polling = false;
      }
    };
    const post = (endpoint, body) => fetchJsonOrExit(serverUrl + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const runLocal = (prompt) => {
      const result = session.run(prompt);
      if (!result.ok) throw new Error(result.text);
      console.log(`\n${ANSI.green}${label()}:${ANSI.reset} ${result.text}\n`);
      return result.text;
    };
    const runQueued = async (entry) => {
      const { kind, item } = entry;
      const prompt = kind === "mention"
        ? `A teammate mentioned this repo in Baton: ${item.body}\n\nInspect the project and answer.`
        : kind === "question"
          ? `A teammate asked ${item.subject}: ${item.body}\n\nInspect the project and draft an answer for review.`
          : `A teammate delegated ${item.title}: ${item.instructions}\nExpected contract: ${item.expectedContract || "unspecified"}\nInspect the project, make the requested change and report tests.`;
      // A failed delivery can be retried without running the local task twice.
      if (!entry.reply) {
        entry.reply = runLocal(prompt);
        entry.provider = session.current;
      }
      if (kind === "mention") {
        await post("/api/spaces/messages", {
          spaceId: item.spaceId || "space-core", parentMessageId: item.messageId,
          authorType: "agent", authorName: entry.provider, humanOwner: owner, nodeId,
          body: entry.reply, requestId: entry.requestId ??= randomUUID(),
        });
      } else if (kind === "question") {
        console.log("Local draft only. The question stays open until you send a reply in Baton.");
      } else {
        await post(`/api/tasks/${encodeURIComponent(item.id)}/update`, {
          nodeId, status: "in_progress", expectedUpdatedAt: item.updatedAt,
          repliedBy: entry.provider, resultSummary: entry.reply, postToSpace: true,
        });
      }
    };
    const processLine = async (line) => {
      const lower = line.toLowerCase();
      if (!line || session.handleCommand(line, rl)) return;
      if (lower === "/help") {
        console.log(`${session.help}\n  /say TEXT  Post to General\n  /brain TEXT  Ask Baton Brain in General\n  /pending   Show incoming work\n  yes        Run the next queued item\n  skip       Dismiss the next item\n  /quit      Stop baton connect`);
      } else if (lower === "/pending") {
        console.log(queue.length ? queue.map((x, i) => `${i + 1}. ${x.summary}`).join("\n") : "No pending Baton work.");
      } else if (queue.length && ["skip", "s"].includes(lower)) {
        console.log(`Skipped ${queue.shift().summary}.`);
      } else if (queue.length && ["yes", "y", "approve"].includes(lower)) {
        await runQueued(queue[0]);
        queue.shift();
      } else if (lower.startsWith("/say ") || lower.startsWith("/brain ")) {
        const body = lower.startsWith("/brain ") ? `@Baton Brain ${line.slice(7).trim()}` : line.slice(5).trim();
        await post("/api/spaces/messages", {
          spaceId: "space-core", authorType: "human", authorName: owner,
          authorRole: `${label()} · ${nodeId}`, requestId: randomUUID(), body,
        });
        console.log("Posted to General.");
      } else {
        runLocal(line);
      }
    };

    console.log("Use /codex or /gemini to switch, /auth to sign in, /help for commands. Use /say to share with your team.");
    await pollOnce();
    const timer = setInterval(() => void pollOnce(), opts.intervalMs);
    try {
      showPrompt();
      for await (const raw of rl) {
        const line = raw.trim();
        if (/^\/?(?:quit|exit)$/i.test(line)) break;
        busy = true;
        try { await processLine(line); }
        catch (error) { console.error(`${ANSI.red}${error.message}${ANSI.reset}`); }
        finally { busy = false; }
        showPrompt();
      }
    } finally {
      stopped = true;
      clearInterval(timer);
      rl.close();
    }
    return;
  }

  // Step 3: Register graceful shutdown handlers and enter polling loop
  const onStop = () => {
    stopped = true;
    console.log(`\n${ANSI.dim}Baton Live Bridge stopped.${ANSI.reset}`);
    process.exit(0);
  };
  process.on("SIGINT", onStop);
  process.on("SIGTERM", onStop);

  let retryDelayMs = opts.intervalMs;
  while (!stopped) {
    try {
      await runCycle();
      retryDelayMs = opts.intervalMs;
    } catch (err) {
      if (err?.retryable !== true) throw err;
      console.error(
        `${ANSI.amber}⚠ Bridge sync retry:${ANSI.reset}`,
        err instanceof Error ? err.message : String(err)
      );
      retryDelayMs = Math.min(Math.max(opts.intervalMs, retryDelayMs * 2), 30_000);
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  }
}

/* =========================================================================
   COMMAND: baton status
   ========================================================================= */
/** Queries `GET /api/context/:nodeId` and prints a concise terminal status card for the pod. */
async function runStatus(opts) {
  const { serverUrl, nodeId } = resolveTargetAndServer(opts);
  const data = await fetchJsonOrExit(
    `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`
  );

  const { node, globalContext, needsRuleSync, inboxMessages, neighbors } = data;
  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ Baton Pod Status${ANSI.reset} — ${ANSI.white}${node.name}${ANSI.reset} (${ANSI.dim}${node.id}${ANSI.reset})`
  );
  console.log(
    `   ${ANSI.gray}Pod:${ANSI.reset}         ${node.humanOwner} + ${node.activeAgent}`
  );
  console.log(
    `   ${ANSI.gray}Task:${ANSI.reset}        ${node.currentTask || "Active development"}`
  );
  console.log(
    `   ${ANSI.gray}PM Rules:${ANSI.reset}    ACKed v${node.ackedContextVersion} / Latest v${globalContext.contextVersion} ${
      needsRuleSync
        ? `${ANSI.amber}(PENDING NEXT MCP SYNC)${ANSI.reset}`
        : `${ANSI.green}(UP TO DATE)${ANSI.reset}`
    }`
  );
  console.log(
    `   ${ANSI.gray}Open Inbox:${ANSI.reset}  ${
      inboxMessages.length > 0
        ? `${ANSI.purple}${inboxMessages.length} open peer question(s)${ANSI.reset}`
        : `${ANSI.green}0 open questions${ANSI.reset}`
    }`
  );
  console.log(
    `   ${ANSI.gray}Contracts:${ANSI.reset}   ${node.exposedContracts.length} exposed · ${node.adrs.filter((a) => a.status === "active").length} active ADRs · ${node.ruledOut.length} dead ends`
  );
  if (neighbors && neighbors.length > 0) {
    console.log(
      `   ${ANSI.gray}Peers:${ANSI.reset}       ${neighbors.map((n) => `${n.name} (${n.id})`).join(" · ")}`
    );
  }
  console.log(
    `   ${ANSI.gray}Dashboard:${ANSI.reset}   ${ANSI.cyan}${serverUrl}/dashboard?node=${encodeURIComponent(node.id)}${ANSI.reset}\n`
  );
}

/* =========================================================================
   COMMAND: baton handoff
   ========================================================================= */
/**
 * Compiles a fresh Dual-Mode Handoff via `POST /api/handoff` (`force: true`) and
 * prints either raw Agent Context Markdown (`--agent`) or the formatted `<30s`
 * Human Takeover Brief, with optional `--write` (`.baton/HANDOFF.md`) and `--copy`.
 */
async function runHandoff(opts) {
  const { targetDir, serverUrl, nodeId } = resolveTargetAndServer(opts);
  const mode = opts.mode === "live" ? "live" : "replay";

  const pkg = await fetchJsonOrExit(`${serverUrl}/api/handoff`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId, mode, force: true }),
  });

  // Raw Markdown output mode for piping directly into another coding agent
  if (opts.agentFormat && !opts.human) {
    const md = pkg.agentPayload.systemPromptMarkdown;
    if (opts.writeFile) {
      const outPath = path.join(targetDir, ".baton", "HANDOFF.md");
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, md + "\n", "utf8");
    }
    if (opts.copy) copyToClipboard(md);
    console.log(md);
    return;
  }

  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ Baton Dual-Mode Handoff${ANSI.reset} — ${pkg.nodeId} ${ANSI.dim}(PM Rules v${pkg.contextVersion} · ${pkg.traceLabel || mode})${ANSI.reset}\n`
  );
  console.log(`${ANSI.bold}1. CURRENT GOAL${ANSI.reset}`);
  console.log(`   ${pkg.humanBrief.currentGoal}\n`);
  console.log(`${ANSI.bold}2. LOCKED CONTRACTS & DECISIONS${ANSI.reset}`);
  for (const item of pkg.humanBrief.whatIsLocked) console.log(`   • ${item}`);
  console.log("");
  if (pkg.humanBrief.activeBlockers.length > 0) {
    console.log(`${ANSI.bold}${ANSI.purple}3. ACTIVE PEER Q&As / RULE UPDATES${ANSI.reset}`);
    for (const b of pkg.humanBrief.activeBlockers) console.log(`   • ${b}`);
    console.log("");
  }
  console.log(`${ANSI.bold}${ANSI.red}DO NOT REPEAT (DEAD ENDS)${ANSI.reset}`);
  for (const d of pkg.humanBrief.doNotRepeat) console.log(`   ✕ ${d}`);
  console.log("");
  console.log(`${ANSI.bold}${ANSI.cyan}IMMEDIATE NEXT STEP${ANSI.reset}`);
  console.log(`   → ${pkg.humanBrief.immediateNextStep}\n`);

  if (opts.writeFile) {
    const outPath = path.join(targetDir, ".baton", "HANDOFF.md");
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, pkg.agentPayload.systemPromptMarkdown + "\n", "utf8");
    console.log(`${ANSI.green}✓ Saved Agent Context Payload to ${outPath}${ANSI.reset}`);
  }
  if (opts.copy) {
    const ok = copyToClipboard(pkg.agentPayload.systemPromptMarkdown);
    console.log(
      ok
        ? `${ANSI.green}✓ Copied Agent Context Payload to clipboard.${ANSI.reset}`
        : `${ANSI.amber}⚠ Clipboard tool unavailable; use --agent to print raw payload.${ANSI.reset}`
    );
  }
}

/* =========================================================================
   COMMAND: baton dead-end
   ========================================================================= */
/**
 * Records a DO NOT REPEAT dead end on the current pod via `POST /api/node/ruled-out`.
 * Passes `positionalIndex = 99` to `resolveTargetAndServer` so positional args 0 & 1
 * (`<approach>` and optional `<reason>`) are never mistaken for a repository path.
 */
async function runDeadEnd(opts) {
  const approach = opts.positionals[0];
  const reason = opts.reason || opts.positionals[1];
  if (!approach || !reason) {
    console.error(
      `${ANSI.red}✗ Usage:${ANSI.reset} baton dead-end "<approach>" --reason "<why it failed>" [--node <id>]`
    );
    process.exit(1);
  }
  const { serverUrl, nodeId } = resolveTargetAndServer(opts, 99);
  const author =
    opts.author ||
    safeGit("git config user.name", process.cwd()) ||
    os.userInfo().username ||
    "Local Engineer";

  const res = await fetchJsonOrExit(`${serverUrl}/api/node/ruled-out`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nodeId,
      approach,
      reasonRejected: reason,
      author,
    }),
  });

  console.log(
    `${ANSI.green}✓ Logged DO NOT REPEAT dead end on ${res.updatedNode.name} (${res.updatedNode.id})${ANSI.reset}`
  );
  console.log(`   ❌ ${res.item.approach} — ${res.item.reasonRejected}\n`);
}

/* =========================================================================
   COMMAND: baton hook
   ========================================================================= */
/** Walks up parent directories (max 8 levels) to find a repo containing `.baton/state.json`. */
function findBatonRepoRoot(startDir) {
  let current = path.resolve(startDir || process.cwd());
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(current, ".baton", "state.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

/**
 * Reads optional JSON payload piped on stdin by Codex CLI / Gemini CLI / Claude Code
 * with a short bounded timeout so direct manual CLI calls never hang waiting for EOF.
 */
function readStdinJsonQuick(timeoutMs = 80) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve(null);
      return;
    }
    let raw = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.pause();
      if (!raw.trim()) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(null);
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) finish();
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
    process.stdin.resume();
  });
}

/**
 * Formats a concise, high-signal `additionalContext` block injected into Codex CLI,
 * Gemini CLI, and Claude Code turns automatically on SessionStart / every user prompt.
 */
function formatHookContext(data, serverUrl, hookEventName) {
  const node = data.node || {};
  const gc = data.globalContext || {};
  const version = data.syncedRuleVersion ?? gc.contextVersion ?? 1;
  const ackedNewRules = Boolean(data.ackedNewRules);
  const pendingTasks = Array.isArray(data.pendingDelegatedTasks)
    ? data.pendingDelegatedTasks
    : [];
  const inbox = Array.isArray(data.inboxMessages) ? data.inboxMessages : [];
  const mentions = Array.isArray(data.unreadSpaceMentions)
    ? data.unreadSpaceMentions
    : [];
  const peerAnswers = Array.isArray(data.peerAnswers) ? data.peerAnswers : [];
  const taskUpdates = Array.isArray(data.delegatedTaskUpdates)
    ? data.delegatedTaskUpdates
    : [];
  const peerPods = Array.isArray(data.peerPods) ? data.peerPods : [];

  const hasUrgent =
    ackedNewRules ||
    pendingTasks.length > 0 ||
    inbox.length > 0 ||
    mentions.length > 0 ||
    peerAnswers.length > 0 ||
    taskUpdates.length > 0;

  // Keep quiet UserPromptSubmit / BeforeAgent turns ultra-compact (~45 tokens).
  if (hookEventName !== "SessionStart" && !hasUrgent) {
    const peerSummary =
      peerPods.length > 0
        ? peerPods
            .map(
              (p) =>
                `${p.name} (nodeId: ${p.id}, ${p.activeAgent}, ${p.humanOwner}, ${p.status})`
            )
            .join(" | ")
        : "none";
    return [
      `[BATON LIVE SYNC — ${node.name} (nodeId: "${node.id}") · Rules v${version} · 0 pending tasks, 0 open peer questions, 0 unread @mentions]`,
      `Active peer pods: ${peerSummary}`,
    ].join("\n");
  }

  const lines = [
    `[BATON LIVE SYNC — ${node.name} (nodeId: "${node.id}") · Rules v${version} · Brain: ${serverUrl}]`,
  ];

  if (ackedNewRules) {
    lines.push(
      `⚠️ NEW PM RULES AUTO-ACKED (v${version}) — follow these immediately:`
    );
  }

  if (hookEventName === "SessionStart" || ackedNewRules) {
    const constraints = Array.isArray(gc.constraints) ? gc.constraints : [];
    if (constraints.length > 0) {
      lines.push(`PM / Admin Global Rules (v${version}):`);
      for (const c of constraints) {
        lines.push(`- [${String(c.severity || "hard").toUpperCase()}] ${c.rule}`);
      }
    }
  }

  if (pendingTasks.length > 0) {
    lines.push(
      ``,
      `⚡ PENDING DELEGATED TASKS ASSIGNED TO YOU (${pendingTasks.length}) — execute or address these and call baton_complete_task:`
    );
    for (const t of pendingTasks.slice(0, 6)) {
      const fromText = t.fromLabel || t.fromNodeId || "teammate";
      const detailText = t.instructions || "";
      lines.push(
        `- [taskId: "${t.id}"] From ${fromText} (${t.fromNodeId}): "${t.title}"${detailText ? ` — ${detailText}` : ""}${t.expectedContract ? ` (Expected contract: ${t.expectedContract})` : ""}`
      );
      lines.push(
        `  -> Report progress with baton_complete_task({ nodeId: "${node.id}", taskId: "${t.id}", status: "in_progress", resultSummary: "..." }). Complete only after review.`
      );
    }
  }

  if (inbox.length > 0) {
    lines.push(
      ``,
      `💬 OPEN PEER QUESTIONS FOR YOU (${inbox.length}) — reply via baton_reply_peer:`
    );
    for (const m of inbox.slice(0, 6)) {
      const fromText = m.fromPodLabel || m.fromNodeId || "peer";
      const qText = [m.subject, m.body].filter(Boolean).join(" — ");
      lines.push(
        `- [messageId: "${m.id}"] From ${fromText} (${m.fromNodeId}): "${qText}"`
      );
      lines.push(
        `  -> Reply via baton_reply_peer({ messageId: "${m.id}", reply: "...", repliedBy: "${node.activeAgent || node.name}" })`
      );
    }
  }

  if (mentions.length > 0) {
    lines.push(
      ``,
      `📣 UNREAD @MENTIONS IN TEAM SPACE (${mentions.length}) — reply in-thread via baton_post_space_message:`
    );
    for (const m of mentions.slice(0, 6)) {
      lines.push(`- From ${m.from}: "${m.body}"`);
      if (m.replyHint) lines.push(`  -> ${m.replyHint}`);
    }
  }

  if (peerAnswers.length > 0 || taskUpdates.length > 0) {
    lines.push(``, `✅ RECENT PEER UPDATES:`);
    for (const a of peerAnswers.slice(0, 3)) {
      const responder = a.repliedBy || a.toPodLabel || a.toNodeId;
      lines.push(
        `- Peer answer from ${responder} (${a.toNodeId}) on "${a.subject}": "${String(a.reply || "").slice(0, 220)}"`
      );
    }
    for (const u of taskUpdates.slice(0, 3)) {
      const assignee = u.toLabel || u.toNodeId;
      lines.push(
        `- Delegated task "${u.title}" -> ${u.status} by ${assignee} (${u.toNodeId})${u.resultSummary ? `: ${String(u.resultSummary).slice(0, 200)}` : ""}`
      );
    }
  }

  if (peerPods.length > 0) {
    lines.push(``, `Active Parallel Peer Pods (${peerPods.length}):`);
    for (const p of peerPods) {
      lines.push(
        `- ${p.name} (nodeId: "${p.id}") · ${p.activeAgent} (${p.humanOwner}) · ${p.status} · v${p.ackedContextVersion}${p.currentTask ? ` — ${p.currentTask}` : ""}`
      );
    }
  }

  return lines.join("\n");
}

/**
 * Fast, non-blocking hook entrypoint invoked by Codex CLI (`.codex/hooks.json`),
 * Gemini CLI (`.gemini/settings.json`), and Claude Code (`.claude/settings.json`).
 * Always outputs valid JSON and exits `0` so offline Brain servers never block coding.
 */
async function runHook(opts) {
  try {
    const stdinPayload = await readStdinJsonQuick(80);
    const startDir =
      opts.positionals[0] ||
      (stdinPayload && typeof stdinPayload.cwd === "string"
        ? stdinPayload.cwd
        : process.cwd());

    const repoRoot = findBatonRepoRoot(startDir);
    if (!repoRoot) {
      process.stdout.write("{}\n");
      return;
    }

    const localState = readLocalState(repoRoot);
    if (!localState) {
      process.stdout.write("{}\n");
      return;
    }

    const serverUrl = (
      opts.serverUrl ||
      localState.serverUrl ||
      process.env.BATON_URL ||
      "http://localhost:3000"
    ).replace(/\/+$/, "");
    const token = (
      opts.authToken ||
      process.env.BATON_TOKEN ||
      ""
    ).trim();
    const nodeId =
      opts.nodeId || localState.nodeId || slugify(path.basename(repoRoot));
    const hookEventName =
      opts.event ||
      (stdinPayload && typeof stdinPayload.hook_event_name === "string"
        ? stdinPayload.hook_event_name
        : "") ||
      "UserPromptSubmit";

    const headers = { "Content-Type": "application/json" };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    let res;
    try {
      res = await fetch(`${serverUrl}/api/mcp/sync`, {
        method: "POST",
        headers,
        body: JSON.stringify({ nodeId }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!res.ok) {
      process.stdout.write("{}\n");
      return;
    }

    const data = await res.json();

    // Best-effort local disk refresh so `.baton/CURRENT_CONTEXT.md` stays hot too.
    try {
      const batonDir = path.join(repoRoot, ".baton");
      if (data.localContextMarkdown) {
        fs.writeFileSync(
          path.join(batonDir, "CURRENT_CONTEXT.md"),
          data.localContextMarkdown,
          "utf8"
        );
      }
      const { authToken: _legacyAuthToken, ...safeLocalState } = localState;
      const nextState = {
        ...safeLocalState,
        status: data.node?.status ?? localState.status,
        ackedContextVersion:
          data.node?.ackedContextVersion ?? localState.ackedContextVersion,
        contextVersion:
          data.syncedRuleVersion ??
          data.globalContext?.contextVersion ??
          localState.contextVersion,
        syncedAt: new Date().toISOString(),
      };
      writeJsonAtomically(path.join(batonDir, "state.json"), nextState);
    } catch {
      // Never fail a hook over local disk write permissions.
    }

    const additionalContext = formatHookContext(data, serverUrl, hookEventName);
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName,
          additionalContext,
        },
      }) + "\n"
    );
  } catch {
    // Hooks MUST fail open silently so coding sessions are never blocked offline.
    process.stdout.write("{}\n");
  }
}

/* =========================================================================
   COMMAND: baton mcp-config
   ========================================================================= */
/** Prints paste-ready `mcpServers.baton` JSON targeting this installation's `cli/baton-mcp.mjs`. */
function runMcpConfig(opts) {
  const serverUrl = (
    opts.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const args = [MCP_SERVER_SCRIPT, "--url", serverUrl];

  const config = {
    mcpServers: {
      baton: {
        command: "node",
        args,
      },
    },
  };
  console.log(JSON.stringify(config, null, 2));
}

/** Top-level CLI entrypoint dispatching subcommands (forwarding `baton mcp` directly to `startMcpServer`). */
async function main() {
  const opts = parseCli(process.argv);
  if (opts.help || opts.command === "help") {
    printUsage();
    return;
  }

  switch (opts.command) {
    case "init":
    case "join":
      await runInit(opts);
      break;
    case "connect":
      await runConnect(opts);
      break;
    case "hook":
      await runHook(opts);
      break;
    case "status":
      await runStatus(opts);
      break;
    case "handoff":
      await runHandoff(opts);
      break;
    case "dead-end":
    case "ruled-out":
      await runDeadEnd(opts);
      break;
    case "mcp":
      startMcpServer(process.argv.slice(3));
      break;
    case "mcp-config":
      runMcpConfig(opts);
      break;
    default:
      printUsage();
  }
}

main().catch((err) => {
  console.error(`${ANSI.red}✗ Baton CLI error:${ANSI.reset}`, err instanceof Error ? err.message : String(err));
  process.exit(1);
});
