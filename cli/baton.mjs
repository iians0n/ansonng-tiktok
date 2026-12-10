#!/usr/bin/env node
/**
 * Baton CLI v3 — Zero-Friction Autonomous MCP Setup (`baton init`)
 * Run `baton init` ONCE inside a repository to:
 *   1. Register the human+agent pod with the Baton Orchestrator Brain
 *   2. Wire `.mcp.json` & `.cursor/mcp.json` automatically for Claude Code, Cursor, Codex & Antigravity
 *   3. Install the Autonomous Baton Agent Skill into `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, and `.baton/SKILL.md`
 * After `baton init`, the human runs ZERO CLI commands — the coding agent calls Baton MCP tools autonomously!
 */

import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startMcpServer } from "./baton-mcp.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MCP_SERVER_SCRIPT = path.resolve(__dirname, "baton-mcp.mjs");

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

const BATON_START_MARKER =
  "<!-- BATON:START (auto-managed by baton — do not hand-edit between markers) -->";
const BATON_END_MARKER = "<!-- BATON:END -->";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  ".baton",
  ".cursor",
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

const DOC_CANDIDATES = [
  "README.md",
  "readme.md",
  "AGENTS.md",
  "CLAUDE.md",
  ".cursorrules",
  "ARCHITECTURE.md",
];

const MAX_HARVEST_BYTES = 50 * 1024;
const MAX_TREE_DEPTH = 3;
const MAX_SOURCE_SCAN_DEPTH = 8;
const MAX_SOURCE_FILES = 300;

const LINE_COMMENT_INTENT_REGEX =
  /^\s*(?:\/\/|\/\*+|\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)(?:\s*[:\-]\s*|\s+)(.+)$/i;
const INLINE_COMMENT_INTENT_REGEX =
  /(?:\/\/|\/\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)\s*[:\-]\s*(.+)$/i;

const KNOWN_COMMANDS = new Set([
  "init",
  "join",
  "connect",
  "status",
  "handoff",
  "dead-end",
  "ruled-out",
  "mcp",
  "mcp-config",
  "help",
]);

function printUsage() {
  console.log(`
${ANSI.bold}${ANSI.cyan}⚡ BATON CLI v3${ANSI.reset} ${ANSI.dim}— Autonomous MCP Hub for Parallel Human + Agent Pods${ANSI.reset}

${ANSI.bold}One-Time Zero-Friction Setup:${ANSI.reset}
  ${ANSI.cyan}baton init${ANSI.reset} [repo-path]          Connect repo to Brain, wire .mcp.json + .cursor/mcp.json, & install Agent Skill
  ${ANSI.dim}                                 (Alias: \`baton join\`. After init, agents call MCP tools autonomously — zero CLI commands needed!)${ANSI.reset}

${ANSI.bold}Live Local Agent Bridge Daemon:${ANSI.reset}
  ${ANSI.cyan}baton connect${ANSI.reset} [repo-path]       Stay connected to Baton Brain: auto-sync local skill files when PM rules change,
  ${ANSI.dim}                                 and auto-answer @mentions & peer questions from live disk code (add --live-cli to run claude/codex/gemini).${ANSI.reset}

${ANSI.bold}Optional Utilities:${ANSI.reset}
  ${ANSI.cyan}baton mcp${ANSI.reset}                       Start autonomous 8-tool stdio MCP server for Claude/Cursor/Codex/Antigravity
  ${ANSI.cyan}baton mcp-config${ANSI.reset}                Print ready-to-paste MCP client configuration JSON
  ${ANSI.cyan}baton status${ANSI.reset} [repo-path]        Inspect pod rule sync version, open peer questions & parallel pods
  ${ANSI.cyan}baton handoff${ANSI.reset} [nodeId]          Compile Dual-Mode Handoff (--human | --agent | --copy | --write)
  ${ANSI.cyan}baton dead-end${ANSI.reset} "<approach>"     Log a Ruled-Out Dead End (--reason "<why>")

${ANSI.bold}Common Options:${ANSI.reset}
  --url <url>          Orchestrator Brain URL (default: http://localhost:3000)
  --node <id>          Override detected pod node ID
  --agent <name>       Active coding agent label (default: "Claude Code (MCP)")
  --owner <name>       Override git user.name
  --mode <mode>        auto | replay | live
  --live-cli           (connect) Invoke real installed local CLI (claude / codex / gemini) to answer @mentions
  --once               (connect) Run a single sync + inbox reply cycle and exit
  --interval <ms>      (connect) Polling interval in milliseconds (default: 2000)
  --no-agent-files     Skip writing CLAUDE.md / AGENTS.md / .cursor/rules/baton.mdc & MCP configs
  --dry-run            (init) Print extracted IntentSnapshot JSON without syncing
`);
}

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
    command = "init";
    rest = rawArgs;
  }

  const opts = {
    command,
    positionals: [],
    serverUrl: process.env.BATON_URL || "",
    mode: "auto",
    activeAgent: "Claude Code (MCP)",
    ownerOverride: null,
    nodeId: null,
    reason: null,
    author: null,
    dryRun: false,
    noAgentFiles: false,
    liveCli: false,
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
    } else if (arg === "--mode" && rest[i + 1]) {
      opts.mode = rest[++i];
    } else if (arg === "--live") {
      opts.mode = "live";
    } else if (arg === "--replay") {
      opts.mode = "replay";
    } else if (arg === "--live-cli") {
      opts.liveCli = true;
    } else if (arg === "--once") {
      opts.once = true;
    } else if (arg === "--interval" && rest[i + 1]) {
      const parsed = Number.parseInt(rest[++i], 10);
      if (Number.isFinite(parsed) && parsed >= 500) opts.intervalMs = parsed;
    } else if (arg === "--agent" && command === "handoff") {
      opts.agentFormat = true;
    } else if (arg === "--agent" && rest[i + 1]) {
      opts.activeAgent = rest[++i];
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

function slugify(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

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

function readLocalState(targetDir) {
  const statePath = path.join(targetDir, ".baton", "state.json");
  if (!fs.existsSync(statePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
}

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
  const nodeId =
    opts.nodeId || localState?.nodeId || slugify(path.basename(targetDir));
  return { targetDir, localState, serverUrl, nodeId };
}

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
    `1. **BEFORE CODING — Always Sync First:** Call \`baton_sync_context({ nodeId: "${node.id}", currentTask: "<what you are building>" })\` to fetch and auto-ACK the latest PM Global Rules (\`v${globalContext.contextVersion}+\`), read \`unreadSpaceMentions\` from teammates, and check \`openPeerInboxQuestions\`.`,
    `2. **RESPOND IN TEAM SPACES LIVE:** Whenever \`unreadSpaceMentions\` shows a message mentioning you in a Baton Space, answer it directly in that thread via \`baton_post_space_message({ parentMessageId, authorName: "${node.activeAgent.replace(/\s*\(MCP\)$/i, "")}", humanOwner: "${node.humanOwner}", nodeId: "${node.id}", body: "..." })\`.`,
    `3. **WORKING IN PARALLEL — Ask Peer Pods Live:** Never guess another service's API payload, JWT claim, or schema. Call \`baton_list_pods()\` to inspect parallel pods' contracts, and call \`baton_ask_peer\` / \`baton_reply_peer\` when coordinating across repositories.`,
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

function upsertMcpJsonConfig(filePath, serverUrl) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let existing = {};
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed;
      }
    } catch {
      existing = {};
    }
  }

  const mcpServers =
    existing.mcpServers &&
    typeof existing.mcpServers === "object" &&
    !Array.isArray(existing.mcpServers)
      ? { ...existing.mcpServers }
      : {};

  mcpServers.baton = {
    command: "node",
    args: [MCP_SERVER_SCRIPT, "--url", serverUrl],
  };

  const next = {
    ...existing,
    mcpServers,
  };
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2) + "\n", "utf8");
}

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
    syncedAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(batonDir, "state.json"),
    JSON.stringify(stateData, null, 2) + "\n",
    "utf8"
  );

  const installedFiles = [
    ".baton/SKILL.md",
    ".baton/CURRENT_CONTEXT.md",
    ".baton/state.json",
  ];

  if (syncAgentFiles) {
    // 3. Auto-wire MCP server configs (.mcp.json for Claude Code, .cursor/mcp.json for Cursor)
    upsertMcpJsonConfig(path.join(targetDir, ".mcp.json"), serverUrl);
    installedFiles.push(".mcp.json");

    upsertMcpJsonConfig(
      path.join(targetDir, ".cursor", "mcp.json"),
      serverUrl
    );
    installedFiles.push(".cursor/mcp.json");

    // 4. Inject Autonomous Baton Skill into CLAUDE.md, AGENTS.md, and .cursor/rules/baton.mdc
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

function sliceUtf8Bytes(str, maxBytes) {
  const buf = Buffer.from(str, "utf8");
  if (buf.length <= maxBytes) return str;
  const suffix = "\n... [truncated]";
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix, "utf8"));
  return buf.subarray(0, budget).toString("utf8") + suffix;
}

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
      // ignore
    }
  }

  return { manifests, docs };
}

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

async function fetchJsonOrExit(url, init = {}) {
  let response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    console.error(
      `${ANSI.red}✗ Could not reach Baton Brain at ${url}.${ANSI.reset}\n  Start the server first: ${ANSI.cyan}npm run dev${ANSI.reset}`
    );
    process.exit(1);
  }

  let data;
  try {
    data = await response.json();
  } catch {
    console.error(`${ANSI.red}✗ Non-JSON response (${response.status}).${ANSI.reset}`);
    process.exit(1);
  }

  if (!response.ok) {
    console.error(
      `${ANSI.red}✗ Brain returned ${response.status}:${ANSI.reset} ${data.error || "Unknown error"}`
    );
    process.exit(1);
  }
  return data;
}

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
async function runInit(opts) {
  const targetDir = path.resolve(opts.positionals[0] || process.cwd());
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    console.error(`${ANSI.red}✗ Target directory not found:${ANSI.reset} ${targetDir}`);
    process.exit(1);
  }

  const serverUrl = (
    opts.serverUrl ||
    readLocalState(targetDir)?.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  const repoName = path.basename(targetDir);
  const owner =
    opts.ownerOverride ||
    safeGit("git config user.name", targetDir) ||
    os.userInfo().username ||
    "Local Engineer";
  const branch =
    safeGit("git rev-parse --abbrev-ref HEAD", targetDir) || "main";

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

  if (opts.dryRun) {
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  const payloadBytes = Buffer.byteLength(JSON.stringify(snapshot), "utf8");
  console.log(
    `${ANSI.bold}${ANSI.cyan}⚡ Baton Init${ANSI.reset} ${ANSI.dim}— Zero-Friction Autonomous MCP Setup${ANSI.reset}`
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

  const data = await fetchJsonOrExit(`${serverUrl}/api/onboard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });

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
    `${ANSI.bold}${ANSI.green}✓ Pod Registered & Autonomous MCP Wired!${ANSI.reset} ${ANSI.dim}(${data.traceLabel || data.executionMode})${ANSI.reset}`
  );
  console.log(
    `   ${ANSI.gray}Pod Node ID:${ANSI.reset} ${ANSI.cyan}${data.node.id}${ANSI.reset}  ${ANSI.gray}PM Rules:${ANSI.reset} v${liveContext.globalContext.contextVersion}`
  );
  console.log(
    `   ${ANSI.gray}Installed:${ANSI.reset}   ${installedFiles.join(", ")}`
  );
  console.log(
    `   ${ANSI.gray}Dashboard:${ANSI.reset}   ${ANSI.cyan}${serverUrl}/dashboard?node=${encodeURIComponent(data.node.id)}${ANSI.reset}`
  );
  console.log("");
  console.log(
    `${ANSI.bold}You are done — zero more CLI commands required!${ANSI.reset}`
  );
  console.log(
    `${ANSI.dim}Open Claude Code, Cursor, Codex, or Antigravity in this repo. Your agent now has the Baton MCP server + autonomous skill and will automatically sync PM rules, talk to parallel peer pods, and update the Brain in real time.${ANSI.reset}`
  );
  console.log(
    `${ANSI.dim}Tip: Run \`baton connect .\` (or \`baton connect . --live-cli\`) to keep this repo live-synced and auto-reply to @mentions in Baton Spaces.${ANSI.reset}\n`
  );
  return { node: data.node, serverUrl, targetDir };
}

/* =========================================================================
   COMMAND: baton connect (live local bridge daemon)
   ========================================================================= */
async function runConnect(opts) {
  let { targetDir, localState, serverUrl, nodeId } = resolveTargetAndServer(opts);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    console.error(`${ANSI.red}✗ Target directory not found:${ANSI.reset} ${targetDir}`);
    process.exit(1);
  }

  // Ensure repo is initialized & registered on the target Baton server
  if (!localState || !localState.nodeId) {
    console.log(
      `${ANSI.dim}No .baton/state.json found — running one-time \`baton init\` first...${ANSI.reset}\n`
    );
    const initResult = await runInit(opts);
    if (initResult?.node?.id) {
      nodeId = initResult.node.id;
      localState = readLocalState(targetDir);
    }
  } else {
    // Check if the pod exists on the server (e.g. after workspace reset); re-init automatically if 404
    try {
      const probe = await fetch(
        `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`,
        { signal: AbortSignal.timeout(8_000) }
      );
      if (probe.status === 404) {
        console.log(
          `${ANSI.amber}↻ Pod '${nodeId}' not yet on ${serverUrl} — re-registering via \`baton init\`...${ANSI.reset}\n`
        );
        const initResult = await runInit(opts);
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
  console.log(
    `   ${ANSI.gray}Runner Mode:${ANSI.reset}  ${
      opts.liveCli
        ? `${ANSI.green}Real Local CLI (claude / codex / gemini)${ANSI.reset}`
        : `${ANSI.cyan}Live Local Disk Code Scan + Configured LLM${ANSI.reset}`
    }`
  );
  if (!opts.once) {
    console.log(
      `   ${ANSI.dim}Watching for PM rule updates, Space @mentions, and peer questions every ${opts.intervalMs}ms (Ctrl+C to stop)...${ANSI.reset}\n`
    );
  }

  const runCycle = async () => {
    const syncRes = await fetchJsonOrExit(`${serverUrl}/api/mcp/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId }),
    });

    const latestVersion = syncRes.syncedRuleVersion ?? syncRes.globalContext?.contextVersion ?? 0;
    if (syncRes.ackedNewRules || latestVersion !== lastSyncedRuleVersion) {
      const { installedFiles } = installLocalSkillAndMcp(targetDir, {
        node: syncRes.node,
        globalContext: syncRes.globalContext,
        localContextMarkdown: syncRes.localContextMarkdown,
        serverUrl,
        syncAgentFiles: !opts.noAgentFiles,
      });
      lastSyncedRuleVersion = latestVersion;
      console.log(
        `${ANSI.green}↻ Synced PM Rules v${latestVersion} onto disk${ANSI.reset} ${ANSI.dim}(${installedFiles.join(", ")})${ANSI.reset}`
      );
    }

    const unreadMentions = Array.isArray(syncRes.unreadSpaceMentions)
      ? syncRes.unreadSpaceMentions
      : [];
    let answeredCount = 0;

    for (const mention of unreadMentions) {
      if (handledMentions.has(mention.messageId)) continue;
      handledMentions.add(mention.messageId);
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
          }),
        }
      );
      answeredCount++;
      console.log(
        `${ANSI.green}→ Replied in thread${ANSI.reset} ${ANSI.dim}(${replyRes.traceLabel || "live"})${ANSI.reset}: ${String(replyRes.text || "").slice(0, 160)}`
      );
    }

    // Handle direct peer-to-peer questions (not already triggered by a Space mention)
    const directQuestions = (
      Array.isArray(syncRes.inboxMessages) ? syncRes.inboxMessages : []
    ).filter(
      (m) =>
        m.kind === "question" &&
        m.toNodeId === nodeId &&
        m.status === "open" &&
        !String(m.subject || "").startsWith("Mentioned in Space:") &&
        !handledQuestions.has(m.id)
    );

    for (const q of directQuestions) {
      handledQuestions.add(q.id);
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
            prompt: `${q.subject}\n${q.body}`,
            useLocalCli: opts.liveCli,
          }),
        }
      );
      answeredCount++;
      console.log(
        `${ANSI.green}→ Answered peer question${ANSI.reset} ${ANSI.dim}(${replyRes.traceLabel || "live"})${ANSI.reset}: ${String(replyRes.text || "").slice(0, 160)}`
      );
    }

    if (opts.once) {
      console.log(
        `${ANSI.green}✓ Single sync cycle complete${ANSI.reset} — Rules v${latestVersion} · ${answeredCount} message(s) answered.\n`
      );
    }
  };

  if (opts.once) {
    await runCycle();
    return;
  }

  const onStop = () => {
    stopped = true;
    console.log(`\n${ANSI.dim}Baton Live Bridge stopped.${ANSI.reset}`);
    process.exit(0);
  };
  process.on("SIGINT", onStop);
  process.on("SIGTERM", onStop);

  while (!stopped) {
    try {
      await runCycle();
    } catch (err) {
      console.error(
        `${ANSI.amber}⚠ Bridge sync retry:${ANSI.reset}`,
        err instanceof Error ? err.message : String(err)
      );
    }
    await new Promise((resolve) => setTimeout(resolve, opts.intervalMs));
  }
}

/* =========================================================================
   COMMAND: baton status
   ========================================================================= */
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
async function runHandoff(opts) {
  const { targetDir, serverUrl, nodeId } = resolveTargetAndServer(opts);
  const mode = opts.mode === "live" ? "live" : "replay";

  const pkg = await fetchJsonOrExit(`${serverUrl}/api/handoff`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId, mode, force: true }),
  });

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
   COMMAND: baton mcp-config
   ========================================================================= */
function runMcpConfig(opts) {
  const serverUrl = (
    opts.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");

  const config = {
    mcpServers: {
      baton: {
        command: "node",
        args: [MCP_SERVER_SCRIPT, "--url", serverUrl],
      },
    },
  };
  console.log(JSON.stringify(config, null, 2));
}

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
  console.error(`${ANSI.red}✗ Unexpected Baton CLI error:${ANSI.reset}`, err);
  process.exit(1);
});
