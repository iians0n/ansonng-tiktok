#!/usr/bin/env node
/**
 * Baton CLI v2 (`baton join | pull | watch | status | check | handoff | dead-end | mcp | mcp-config`)
 * Zero-dependency Node.js ESM CLI & live multi-agent context orchestrator.
 */

import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startMcpServer } from "./baton-mcp.mjs";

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
  bgRed: "\x1b[48;2;65;12;24m",
  bgCyan: "\x1b[48;2;10;42;42m",
};

const BATON_START_MARKER =
  "<!-- BATON:START (auto-managed by baton — do not hand-edit between markers) -->";
const BATON_END_MARKER = "<!-- BATON:END -->";
const PRE_COMMIT_MARKER = "# BATON-PRE-COMMIT-GUARD";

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
  "join",
  "pull",
  "watch",
  "status",
  "check",
  "handoff",
  "dead-end",
  "ruled-out",
  "mcp",
  "mcp-config",
  "help",
]);

function printUsage() {
  console.log(`
${ANSI.bold}${ANSI.cyan}⚡ BATON CLI v2${ANSI.reset} ${ANSI.dim}— Living Context & Multi-Agent Alignment Hub${ANSI.reset}

${ANSI.bold}Core Commands:${ANSI.reset}
  ${ANSI.cyan}baton join${ANSI.reset} [repo-path]          Onboard repo, sync native agent rules (CLAUDE.md, AGENTS.md, Cursor)
  ${ANSI.cyan}baton pull${ANSI.reset} [repo-path]          Pull latest global constraints & contracts with colored vN diff
  ${ANSI.cyan}baton watch${ANSI.reset} [repo-path]         Live terminal guard: flashes red on AUTO-PAUSE & cyan on RESUME
  ${ANSI.cyan}baton status${ANSI.reset} [repo-path]        Instant service status, context drift & upstream dependency health
  ${ANSI.cyan}baton check${ANSI.reset} [repo-path]         Physical alignment guard (exit 1 if PAUSED or diff breaks dead ends)
  ${ANSI.cyan}baton handoff${ANSI.reset} [nodeId]          Compile Dual-Mode Handoff (--human | --agent | --copy | --write)
  ${ANSI.cyan}baton dead-end${ANSI.reset} "<approach>"     Log a Ruled-Out Dead End (--reason "<why>") from the terminal
  ${ANSI.cyan}baton mcp${ANSI.reset}                       Start zero-dependency stdio MCP server for Claude/Cursor/Codex
  ${ANSI.cyan}baton mcp-config${ANSI.reset}                Print ready-to-paste MCP config JSON for coding agents

${ANSI.bold}Common Options:${ANSI.reset}
  --url <url>          Orchestrator Brain URL (default: http://localhost:3000)
  --node <id>          Override detected node ID
  --mode <mode>        auto | replay | live
  --agent <name>       Active coding agent label (e.g. "Claude Code (Local)", "Cursor Composer")
  --owner <name>       Override git user.name
  --no-agent-files     Write only .baton/CURRENT_CONTEXT.md (skip CLAUDE.md / AGENTS.md / Cursor rules)
  --hook               (join) Install non-destructive Git pre-commit guard running \`baton check --staged\`
  --install-hook       (check) Install Git pre-commit guard into .git/hooks/pre-commit
  --staged             (check) Scan staged git diff for constraint & dead-end regressions
  --human / --agent    (handoff) Select Human Brief or raw Agent Context Payload
  --copy / --write     (handoff) Copy payload to macOS clipboard / write .baton/HANDOFF.md
  --dry-run            (join) Print extracted IntentSnapshot JSON without syncing
`);
}

function parseCli(argv) {
  const rawArgs = argv.slice(2);
  let command = "join";
  let rest = rawArgs;

  if (rawArgs.length === 0) {
    command = "help";
    rest = [];
  } else if (rawArgs[0] === "-h" || rawArgs[0] === "--help") {
    command = "help";
    rest = [];
  } else if (KNOWN_COMMANDS.has(rawArgs[0])) {
    command = rawArgs[0];
    rest = rawArgs.slice(1);
  } else if (!rawArgs[0].startsWith("-")) {
    command = "join";
    rest = rawArgs;
  }

  const opts = {
    command,
    positionals: [],
    serverUrl: process.env.BATON_URL || "",
    mode: "auto",
    activeAgent: "Claude Code (Local)",
    ownerOverride: null,
    nodeId: null,
    reason: null,
    author: null,
    dryRun: false,
    noAgentFiles: false,
    installHook: false,
    staged: false,
    strict: false,
    human: false,
    agentFormat: false,
    copy: false,
    writeFile: false,
    intervalMs: 1500,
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
    } else if (arg === "--agent" && rest[i + 1] && command === "join") {
      opts.activeAgent = rest[++i];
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
    } else if (arg === "--interval" && rest[i + 1]) {
      opts.intervalMs = Math.max(500, Number(rest[++i]) || 1500);
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--no-agent-files") {
      opts.noAgentFiles = true;
    } else if (arg === "--hook" || arg === "--install-hook") {
      opts.installHook = true;
    } else if (arg === "--staged") {
      opts.staged = true;
    } else if (arg === "--strict") {
      opts.strict = true;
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
  const targetDir = path.resolve(opts.positionals[positionalIndex] || process.cwd());
  const localState = readLocalState(targetDir);
  const serverUrl = (
    opts.serverUrl ||
    localState?.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const nodeId = opts.nodeId || localState?.nodeId || slugify(path.basename(targetDir));
  return { targetDir, localState, serverUrl, nodeId };
}

function stripManagedBatonBlock(content) {
  const startIdx = content.indexOf(BATON_START_MARKER);
  const endIdx = content.indexOf(BATON_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      content.slice(0, startIdx) + content.slice(endIdx + BATON_END_MARKER.length)
    ).trim();
  }
  return content;
}

function buildCompactAgentInstructionBlock(node, globalContext, neighbors, serverUrl) {
  const conflicts = (node.adrs || []).filter((a) => a.status === "conflicted");
  const lines = [
    BATON_START_MARKER,
    `## Baton Live Architecture Context — ${node.name} (\`v${globalContext.contextVersion}\`)`,
    ``,
    `- **Status:** \`${node.status.toUpperCase()}\` | **Pod:** ${node.humanOwner} + ${node.activeAgent} | **Dashboard:** ${serverUrl}/dashboard?node=${encodeURIComponent(node.id)}`,
    `- **Full Context File:** \`.baton/CURRENT_CONTEXT.md\` *(auto-synced by Baton)*`,
    ``,
  ];

  if (node.status === "paused") {
    lines.push(
      `> **⛔ STOP — AGENT AUTO-PAUSED BY ORCHESTRATOR BRAIN:** Do NOT edit code or open PRs that rely on conflicted ADRs below until a human approves re-alignment in Baton (\`${serverUrl}/dashboard?node=${encodeURIComponent(node.id)}\`).`
    );
    lines.push(``);
    for (const c of conflicts) {
      lines.push(`- **CONFLICT (${c.title} v${c.version}):** ${c.conflictReason}`);
      if (c.proposedResolution) {
        lines.push(`  - *Proposed Re-alignment:* ${c.proposedResolution}`);
      }
    }
    lines.push(``);
  } else if (node.status === "conflict") {
    lines.push(
      `> **⚠ ADVISORY CONFLICT:** Soft global constraint flagged on this service — coordinate with ${node.humanOwner}.`
    );
    lines.push(``);
  }

  lines.push(`### Mandatory Global Constraints`);
  for (const c of globalContext.constraints || []) {
    lines.push(`- **[${c.severity.toUpperCase()}]** ${c.rule}`);
  }
  lines.push(``);

  lines.push(`### DO NOT REPEAT (Ruled-Out Dead Ends)`);
  if (!node.ruledOut || node.ruledOut.length === 0) {
    lines.push(`- None recorded yet. Log failed approaches via \`baton dead-end "<approach>" --reason "<why>"\`.`);
  } else {
    for (const ro of node.ruledOut) {
      lines.push(`- ❌ **${ro.approach}** — ${ro.reasonRejected}`);
    }
  }
  lines.push(``);

  if (neighbors && neighbors.length > 0) {
    lines.push(`### Adjacent Service Contracts`);
    for (const n of neighbors) {
      lines.push(`- **${n.name}** (\`${n.id}\`, \`${n.status.toUpperCase()}\`): ${n.summary}`);
    }
    lines.push(``);
  }

  lines.push(BATON_END_MARKER);
  return lines.join("\n");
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

function syncLocalContextAndAgentFiles(
  targetDir,
  { node, globalContext, neighbors, localContextMarkdown, serverUrl, syncAgentFiles }
) {
  const batonDir = path.join(targetDir, ".baton");
  fs.mkdirSync(batonDir, { recursive: true });

  // 1. Write full CURRENT_CONTEXT.md
  const contextPath = path.join(batonDir, "CURRENT_CONTEXT.md");
  fs.writeFileSync(contextPath, localContextMarkdown || "", "utf8");

  // 2. Write or remove PAUSE.lock
  const pauseLockPath = path.join(batonDir, "PAUSE.lock");
  const conflictedAdrs = (node.adrs || []).filter((a) => a.status === "conflicted");
  if (node.status === "paused") {
    fs.writeFileSync(
      pauseLockPath,
      JSON.stringify(
        {
          nodeId: node.id,
          name: node.name,
          contextVersion: globalContext.contextVersion,
          pausedAt: new Date().toISOString(),
          dashboardUrl: `${serverUrl}/dashboard?node=${encodeURIComponent(node.id)}`,
          conflicts: conflictedAdrs.map((c) => ({
            id: c.id,
            title: c.title,
            version: c.version,
            conflictReason: c.conflictReason,
          })),
        },
        null,
        2
      ) + "\n",
      "utf8"
    );
  } else if (fs.existsSync(pauseLockPath)) {
    fs.unlinkSync(pauseLockPath);
  }

  // 3. Persist lightweight local state snapshot for diffs & offline checks
  const stateData = {
    nodeId: node.id,
    name: node.name,
    serverUrl,
    status: node.status,
    contextVersion: globalContext.contextVersion,
    constraintRules: (globalContext.constraints || []).map(
      (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
    ),
    activeAdrs: (node.adrs || [])
      .filter((a) => a.status === "active")
      .map((a) => `${a.title} (v${a.version})`),
    conflictedAdrs: conflictedAdrs.map((a) => `${a.title} (v${a.version})`),
    ruledOutApproaches: (node.ruledOut || []).map((r) => r.approach),
    neighborSummary: (neighbors || []).map(
      (n) => `${n.name} (${n.status.toUpperCase()})`
    ),
    syncedAt: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(batonDir, "state.json"),
    JSON.stringify(stateData, null, 2) + "\n",
    "utf8"
  );

  // 4. Sync native agent instruction files (CLAUDE.md, AGENTS.md, .cursor/rules/baton.mdc)
  const syncedFiles = [".baton/CURRENT_CONTEXT.md"];
  if (syncAgentFiles) {
    const managedBlock = buildCompactAgentInstructionBlock(
      node,
      globalContext,
      neighbors,
      serverUrl
    );

    upsertManagedMarkdownFile(
      path.join(targetDir, "CLAUDE.md"),
      managedBlock,
      `# ${node.name} — Claude Code Instructions`
    );
    syncedFiles.push("CLAUDE.md");

    upsertManagedMarkdownFile(
      path.join(targetDir, "AGENTS.md"),
      managedBlock,
      `# ${node.name} — Coding Agent Instructions`
    );
    syncedFiles.push("AGENTS.md");

    const cursorRulePath = path.join(targetDir, ".cursor", "rules", "baton.mdc");
    fs.mkdirSync(path.dirname(cursorRulePath), { recursive: true });
    const cursorMdc = [
      "---",
      `description: Baton Live Architecture Context & Guardrails for ${node.name} (Context v${globalContext.contextVersion})`,
      "alwaysApply: true",
      "---",
      "",
      managedBlock,
      "",
    ].join("\n");
    fs.writeFileSync(cursorRulePath, cursorMdc, "utf8");
    syncedFiles.push(".cursor/rules/baton.mdc");
  }

  return { contextPath, pauseLockPath, syncedFiles, stateData };
}

function installGitPreCommitHook(targetDir) {
  const gitHooksDir = path.join(targetDir, ".git", "hooks");
  if (!fs.existsSync(path.join(targetDir, ".git"))) {
    return { installed: false, reason: "Not a git repository (no .git directory)." };
  }
  fs.mkdirSync(gitHooksDir, { recursive: true });
  const hookPath = path.join(gitHooksDir, "pre-commit");
  const cliScriptPath = fs.realpathSync(process.argv[1]);
  const guardSnippet = [
    PRE_COMMIT_MARKER,
    `if command -v baton >/dev/null 2>&1; then`,
    `  baton check --staged`,
    `else`,
    `  node "${cliScriptPath}" check --staged`,
    `fi`,
  ].join("\n");

  if (fs.existsSync(hookPath)) {
    const existing = fs.readFileSync(hookPath, "utf8");
    if (existing.includes(PRE_COMMIT_MARKER)) {
      return { installed: true, hookPath, status: "already_installed" };
    }
    fs.writeFileSync(
      hookPath,
      `${existing.trimEnd()}\n\n${guardSnippet}\n`,
      "utf8"
    );
  } else {
    fs.writeFileSync(hookPath, `#!/bin/sh\nset -e\n\n${guardSnippet}\n`, "utf8");
  }
  fs.chmodSync(hookPath, 0o755);
  return { installed: true, hookPath, status: "installed" };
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
      if (depth <= MAX_TREE_DEPTH) {
        treeOut.push(`${relPath}/`);
      }
      walkRepository(rootDir, fullPath, depth + 1, treeOut, sourceFilesOut);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
      if (depth <= MAX_TREE_DEPTH) {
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
    if (content !== null) {
      manifests[rel] = content;
    }
  }

  for (const rel of DOC_CANDIDATES) {
    const content = readCapped(path.join(rootDir, rel), 12000, true);
    if (content !== null) {
      docs.push({ filename: rel, content });
    }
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
        if (content !== null) {
          docs.push({ filename: `docs/${f}`, content });
        }
      }
    } catch {
      // ignore docs scan errors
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
          comments.push({
            file: relPath,
            line: idx + 1,
            tag,
            text,
          });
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

async function fetchJsonOrExit(url, init = {}, exitOnError = true) {
  let response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    if (!exitOnError) throw new Error(`Unreachable: ${url}`);
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Could not reach Baton Orchestrator at ${url}${ANSI.reset}`
    );
    console.error(
      `${ANSI.gray}Start the dashboard first with \`npm run dev\` or pass --url <endpoint>.${ANSI.reset}`
    );
    process.exit(1);
  }

  const rawText = await response.text();
  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    if (!exitOnError) {
      throw new Error(`Non-JSON (${response.status}): ${rawText.slice(0, 140)}`);
    }
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Orchestrator returned non-JSON response (${response.status}):${ANSI.reset} ${rawText.slice(0, 180)}`
    );
    process.exit(1);
  }

  if (!response.ok) {
    if (!exitOnError) {
      const err = new Error(payload.error || `HTTP ${response.status}`);
      err.status = response.status;
      throw err;
    }
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Orchestrator error (${response.status}):${ANSI.reset} ${payload.error || "Unknown error"}`
    );
    process.exit(1);
  }

  return payload;
}

function printContextDiff(prevState, nextState) {
  const changes = [];
  if (!prevState) {
    changes.push(`${ANSI.cyan}+ Initialized local Baton context at v${nextState.contextVersion}${ANSI.reset}`);
  } else {
    if (prevState.contextVersion !== nextState.contextVersion) {
      changes.push(
        `${ANSI.cyan}~ Global Context:${ANSI.reset} v${prevState.contextVersion} -> ${ANSI.bold}v${nextState.contextVersion}${ANSI.reset}`
      );
    }
    if (prevState.status !== nextState.status) {
      const col =
        nextState.status === "paused"
          ? ANSI.red
          : nextState.status === "synced"
            ? ANSI.cyan
            : ANSI.amber;
      changes.push(
        `${col}~ Node Status:${ANSI.reset} ${String(prevState.status).toUpperCase()} -> ${col}${ANSI.bold}${nextState.status.toUpperCase()}${ANSI.reset}`
      );
    }

    const prevRules = new Set(prevState.constraintRules || []);
    for (const r of nextState.constraintRules || []) {
      if (!prevRules.has(r)) {
        changes.push(`${ANSI.red}+ Constraint:${ANSI.reset} ${r}`);
      }
    }

    const prevDead = new Set(prevState.ruledOutApproaches || []);
    for (const d of nextState.ruledOutApproaches || []) {
      if (!prevDead.has(d)) {
        changes.push(`${ANSI.amber}+ DO NOT REPEAT:${ANSI.reset} ${d}`);
      }
    }

    const prevAdrs = new Set(prevState.activeAdrs || []);
    for (const a of nextState.activeAdrs || []) {
      if (!prevAdrs.has(a)) {
        changes.push(`${ANSI.cyan}+ Active ADR:${ANSI.reset} ${a}`);
      }
    }

    const prevNeighbors = new Set(prevState.neighborSummary || []);
    for (const nb of nextState.neighborSummary || []) {
      if (!prevNeighbors.has(nb)) {
        changes.push(`${ANSI.purple}~ Contract:${ANSI.reset} ${nb}`);
      }
    }
  }

  if (changes.length === 0) {
    console.log(`  ${ANSI.gray}No changes since last sync (Context v${nextState.contextVersion} up to date).${ANSI.reset}`);
  } else {
    console.log(`\n  ${ANSI.bold}Context Diff:${ANSI.reset}`);
    for (const line of changes) {
      console.log(`    ${line}`);
    }
  }
}

function formatStatusLabel(status) {
  if (status === "paused") {
    return `${ANSI.red}${ANSI.bold}CONFLICT DETECTED • AGENT PAUSED${ANSI.reset}`;
  }
  if (status === "conflict") {
    return `${ANSI.amber}${ANSI.bold}ADVISORY CONFLICT FLAGGED (AGENT RUNNING)${ANSI.reset}`;
  }
  if (status === "pending_review") {
    return `${ANSI.amber}${ANSI.bold}PENDING REVIEW (REAL CLI SYNC)${ANSI.reset}`;
  }
  return `${ANSI.cyan}${ANSI.bold}SYNCED (REAL CLI SYNC)${ANSI.reset}`;
}

/* ============================================================================
 * COMMAND 1: baton join
 * ========================================================================== */
async function runJoin(opts) {
  const startedAt = Date.now();
  const { targetDir, serverUrl } = resolveTargetAndServer(opts, 0);

  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    console.error(
      `${ANSI.red}${ANSI.bold}✖ Target repository directory does not exist:${ANSI.reset} ${targetDir}`
    );
    process.exit(1);
  }

  if (!opts.dryRun) {
    console.log(
      `\n${ANSI.bold}${ANSI.cyan}⚡ BATON${ANSI.reset} ${ANSI.dim}Living Context Sync${ANSI.reset}`
    );
    console.log(`${ANSI.gray}Target:${ANSI.reset} ${targetDir}`);
  }

  const gitUser =
    opts.ownerOverride ||
    safeGit("git config user.name", targetDir) ||
    os.userInfo().username ||
    "Local Engineer";
  const branch =
    safeGit("git rev-parse --abbrev-ref HEAD", targetDir) || "main";
  const repoName = path.basename(targetDir);

  const directoryTree = [];
  const sourceFiles = [];
  walkRepository(targetDir, targetDir, 1, directoryTree, sourceFiles);

  const { manifests, docs } = harvestManifestsAndDocs(targetDir);
  const intentComments = grepIntentComments(sourceFiles);
  const recentCommits = extractRecentCommits(targetDir);

  const snapshot = {
    repoName,
    owner: gitUser,
    branch,
    directoryTree: directoryTree.slice(0, 120),
    manifests,
    docs,
    intentComments,
    recentCommits,
    capturedAt: new Date().toISOString(),
    activeAgent: opts.activeAgent,
    mode: opts.mode,
  };

  const extractMs = Date.now() - startedAt;

  if (opts.dryRun) {
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  console.log(
    `${ANSI.gray}Extracted:${ANSI.reset} ${snapshot.directoryTree.length} paths • ${Object.keys(manifests).length} manifests • ${docs.length} docs • ${intentComments.length} @intent annotations (${sourceFiles.length} source files scanned) • ${recentCommits.length} commits ${ANSI.dim}(${extractMs}ms)${ANSI.reset}`
  );

  const payload = await fetchJsonOrExit(`${serverUrl}/api/onboard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });

  // Fetch full enriched live context (globalContext + neighbors) so native agent rules get full fidelity
  let contextBundle;
  try {
    contextBundle = await fetchJsonOrExit(
      `${serverUrl}/api/context/${encodeURIComponent(payload.node.id)}`,
      {},
      false
    );
  } catch {
    contextBundle = {
      node: payload.node,
      globalContext: {
        contextVersion: payload.node.contextVersion || 1,
        constraints: [],
      },
      neighbors: [],
      localContextMarkdown: payload.localContextMarkdown,
    };
  }

  const { contextPath, syncedFiles } = syncLocalContextAndAgentFiles(targetDir, {
    node: contextBundle.node,
    globalContext: contextBundle.globalContext,
    neighbors: contextBundle.neighbors,
    localContextMarkdown: payload.localContextMarkdown || contextBundle.localContextMarkdown,
    serverUrl,
    syncAgentFiles: !opts.noAgentFiles,
  });

  let hookMsg = null;
  if (opts.installHook) {
    const hookRes = installGitPreCommitHook(targetDir);
    hookMsg = hookRes.installed
      ? `${ANSI.cyan}Installed${ANSI.reset} (${hookRes.hookPath})`
      : `${ANSI.amber}Skipped${ANSI.reset} (${hookRes.reason})`;
  }

  const node = payload.node;
  const conflicts = payload.conflicts || [];
  const totalMs = Date.now() - startedAt;

  console.log("");
  console.log(
    `  ${ANSI.bold}Domain Node:${ANSI.reset}   ${ANSI.white}${node.name}${ANSI.reset} ${ANSI.dim}(${node.id})${ANSI.reset}`
  );
  console.log(`  ${ANSI.bold}Status:${ANSI.reset}        ${formatStatusLabel(node.status)}`);
  console.log(`  ${ANSI.bold}Pod:${ANSI.reset}           ${node.humanOwner} + ${node.activeAgent}`);
  console.log(
    `  ${ANSI.bold}ADRs / Dead:${ANSI.reset}   ${node.adrs.length} Living ADR(s) • ${node.ruledOut.length} Ruled-Out Dead End(s) • ${node.dependencies.length} Dependency Edge(s)`
  );
  console.log(
    `  ${ANSI.bold}Execution:${ANSI.reset}     ${payload.traceLabel || payload.executionMode} ${ANSI.dim}(${totalMs}ms total)${ANSI.reset}`
  );
  console.log(`  ${ANSI.bold}Local Context:${ANSI.reset} ${ANSI.cyan}${contextPath}${ANSI.reset}`);
  console.log(
    `  ${ANSI.bold}Agent Sync:${ANSI.reset}    ${ANSI.cyan}${syncedFiles.join(" • ")}${ANSI.reset}`
  );
  if (hookMsg) {
    console.log(`  ${ANSI.bold}Git Guard:${ANSI.reset}     ${hookMsg}`);
  }
  console.log(
    `  ${ANSI.bold}Inspect UI:${ANSI.reset}    ${ANSI.cyan}${serverUrl}/dashboard?node=${encodeURIComponent(node.id)}${ANSI.reset}`
  );

  if (conflicts.length > 0) {
    console.log(
      `\n  ${ANSI.red}${ANSI.bold}⚠ ${conflicts.length} Conflict(s) Detected Against Global Constraints:${ANSI.reset}`
    );
    for (const c of conflicts) {
      console.log(`    ${ANSI.red}• ${c.title}:${ANSI.reset} ${c.conflictReason}`);
    }
  }
  console.log("");
}

/* ============================================================================
 * COMMAND 2: baton pull
 * ========================================================================== */
async function runPull(opts) {
  const { targetDir, localState, serverUrl, nodeId } = resolveTargetAndServer(opts, 0);

  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ BATON PULL${ANSI.reset} ${ANSI.dim}— Pulling latest Brain context for '${nodeId}'${ANSI.reset}`
  );

  const data = await fetchJsonOrExit(
    `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`
  );

  const { syncedFiles, stateData } = syncLocalContextAndAgentFiles(targetDir, {
    node: data.node,
    globalContext: data.globalContext,
    neighbors: data.neighbors,
    localContextMarkdown: data.localContextMarkdown,
    serverUrl,
    syncAgentFiles: !opts.noAgentFiles,
  });

  console.log(
    `  ${ANSI.bold}Service:${ANSI.reset}       ${ANSI.white}${data.node.name}${ANSI.reset} ${ANSI.dim}(${data.node.id})${ANSI.reset}`
  );
  console.log(`  ${ANSI.bold}Status:${ANSI.reset}        ${formatStatusLabel(data.node.status)}`);
  console.log(
    `  ${ANSI.bold}Brain Version:${ANSI.reset} ${ANSI.cyan}Context v${data.globalContext.contextVersion}${ANSI.reset} (${data.globalContext.constraints.length} constraints)`
  );
  console.log(
    `  ${ANSI.bold}Synced Files:${ANSI.reset}  ${ANSI.cyan}${syncedFiles.join(" • ")}${ANSI.reset}`
  );

  printContextDiff(localState, stateData);

  if (data.upstreamPaused && data.upstreamPaused.length > 0) {
    console.log(
      `\n  ${ANSI.amber}${ANSI.bold}⚠ Upstream Contract Warning:${ANSI.reset} ${data.upstreamPaused
        .map((u) => `${u.name} (${u.status.toUpperCase()})`)
        .join(", ")}`
    );
  }
  console.log("");
}

/* ============================================================================
 * COMMAND 3: baton watch (Live Real-Time Terminal Guard)
 * ========================================================================== */
async function runWatch(opts) {
  const { targetDir, serverUrl, nodeId } = resolveTargetAndServer(opts, 0);

  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ BATON WATCH${ANSI.reset} ${ANSI.dim}— Live Context & Auto-Pause Guard${ANSI.reset}`
  );
  console.log(
    `  ${ANSI.gray}Watching node:${ANSI.reset} ${ANSI.white}${nodeId}${ANSI.reset} ${ANSI.gray}at ${serverUrl} (every ${opts.intervalMs}ms • Ctrl+C to exit)${ANSI.reset}\n`
  );

  let lastFingerprint = null;
  let lastStatus = null;
  let lastState = readLocalState(targetDir);

  const printPausedBanner = (data) => {
    console.log("");
    console.log(
      `${ANSI.bgRed}${ANSI.red}${ANSI.bold}╔══════════════════════════════════════════════════════════════════╗${ANSI.reset}`
    );
    console.log(
      `${ANSI.bgRed}${ANSI.red}${ANSI.bold}║  ⛔  AGENT AUTO-PAUSED — BLAST RADIUS DETECTED (CONTEXT v${String(data.globalContext.contextVersion).padEnd(2)})     ║${ANSI.reset}`
    );
    console.log(
      `${ANSI.bgRed}${ANSI.red}${ANSI.bold}╚══════════════════════════════════════════════════════════════════╝${ANSI.reset}`
    );
    for (const c of data.conflictedAdrs || []) {
      console.log(`  ${ANSI.red}${ANSI.bold}• Conflicted ADR:${ANSI.reset} ${c.title} (v${c.version})`);
      console.log(`    ${ANSI.white}Reason:${ANSI.reset}   ${c.conflictReason}`);
      if (c.proposedResolution) {
        console.log(`    ${ANSI.cyan}Proposal:${ANSI.reset} ${c.proposedResolution}`);
      }
    }
    console.log(`  ${ANSI.red}Lock File:${ANSI.reset}   .baton/PAUSE.lock written (blocks \`baton check\` & pre-commit)`);
    console.log(`  ${ANSI.cyan}Reconcile:${ANSI.reset}   ${serverUrl}/dashboard?node=${encodeURIComponent(data.node.id)}\n`);
  };

  const printResumedBanner = (data) => {
    const newestActive = [...(data.node.adrs || [])]
      .filter((a) => a.status === "active")
      .sort((a, b) => (b.version || 1) - (a.version || 1))[0];
    console.log("");
    console.log(
      `${ANSI.bgCyan}${ANSI.cyan}${ANSI.bold}╔══════════════════════════════════════════════════════════════════╗${ANSI.reset}`
    );
    console.log(
      `${ANSI.bgCyan}${ANSI.cyan}${ANSI.bold}║  ✓  AGENT RESUMED — RE-ALIGNMENT APPROVED (CONTEXT v${String(data.globalContext.contextVersion).padEnd(2)})          ║${ANSI.reset}`
    );
    console.log(
      `${ANSI.bgCyan}${ANSI.cyan}${ANSI.bold}╚══════════════════════════════════════════════════════════════════╝${ANSI.reset}`
    );
    if (newestActive) {
      console.log(`  ${ANSI.cyan}${ANSI.bold}Active ADR:${ANSI.reset}  ${newestActive.title} (v${newestActive.version})`);
      console.log(`  ${ANSI.white}Decision:${ANSI.reset}    ${newestActive.decision}`);
    }
    console.log(`  ${ANSI.cyan}Unlocked:${ANSI.reset}    .baton/PAUSE.lock removed • CLAUDE.md & AGENTS.md updated\n`);
  };

  const tick = async () => {
    try {
      const data = await fetchJsonOrExit(
        `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`,
        {},
        false
      );
      const fingerprint = JSON.stringify({
        v: data.globalContext.contextVersion,
        s: data.node.status,
        u: data.node.updatedAt,
        ro: data.node.ruledOut.length,
        up: data.upstreamPaused.map((x) => `${x.id}:${x.status}`),
      });

      if (fingerprint === lastFingerprint) return;

      const { stateData } = syncLocalContextAndAgentFiles(targetDir, {
        node: data.node,
        globalContext: data.globalContext,
        neighbors: data.neighbors,
        localContextMarkdown: data.localContextMarkdown,
        serverUrl,
        syncAgentFiles: !opts.noAgentFiles,
      });

      const ts = new Date().toLocaleTimeString();

      if (lastFingerprint === null) {
        console.log(
          `${ANSI.gray}[${ts}]${ANSI.reset} Connected to ${ANSI.bold}${data.node.name}${ANSI.reset} • ${formatStatusLabel(data.node.status)} • Context ${ANSI.cyan}v${data.globalContext.contextVersion}${ANSI.reset}`
        );
        if (data.node.status === "paused") {
          printPausedBanner(data);
        }
      } else if (data.node.status === "paused" && lastStatus !== "paused") {
        printPausedBanner(data);
      } else if (
        data.node.status === "synced" &&
        (lastStatus === "paused" || lastStatus === "conflict" || lastStatus === "pending_review")
      ) {
        printResumedBanner(data);
      } else {
        console.log(
          `${ANSI.gray}[${ts}]${ANSI.reset} ${ANSI.cyan}↻ Context updated${ANSI.reset} (${data.node.name} • Context v${data.globalContext.contextVersion})`
        );
        printContextDiff(lastState, stateData);
      }

      lastFingerprint = fingerprint;
      lastStatus = data.node.status;
      lastState = stateData;
    } catch (err) {
      const ts = new Date().toLocaleTimeString();
      console.log(
        `${ANSI.gray}[${ts}]${ANSI.reset} ${ANSI.amber}Waiting for Baton server / node '${nodeId}'... (${err.message})${ANSI.reset}`
      );
    }
  };

  await tick();
  const timer = setInterval(() => {
    void tick();
  }, opts.intervalMs);

  process.on("SIGINT", () => {
    clearInterval(timer);
    console.log(`\n${ANSI.gray}Stopped baton watch.${ANSI.reset}\n`);
    process.exit(0);
  });
}

/* ============================================================================
 * COMMAND 4: baton status
 * ========================================================================== */
async function runStatus(opts) {
  const { targetDir, localState, serverUrl, nodeId } = resolveTargetAndServer(opts, 0);
  const data = await fetchJsonOrExit(
    `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`
  );

  const localVer = localState?.contextVersion ?? null;
  const brainVer = data.globalContext.contextVersion;
  const isStale = localVer !== null && localVer < brainVer;
  const activeAdrs = data.node.adrs.filter((a) => a.status === "active").length;
  const conflictedAdrs = data.conflictedAdrs.length;

  console.log(`\n${ANSI.bold}${ANSI.cyan}⚡ BATON STATUS${ANSI.reset} ${ANSI.dim}— ${data.globalContext.projectName}${ANSI.reset}\n`);
  console.log(`  ${ANSI.bold}Service:${ANSI.reset}         ${ANSI.white}${data.node.name}${ANSI.reset} ${ANSI.dim}(${data.node.id})${ANSI.reset}`);
  console.log(`  ${ANSI.bold}Status:${ANSI.reset}          ${formatStatusLabel(data.node.status)}`);
  console.log(`  ${ANSI.bold}Pod:${ANSI.reset}             ${data.node.humanOwner} + ${data.node.activeAgent}`);
  console.log(
    `  ${ANSI.bold}Context Version:${ANSI.reset} Brain ${ANSI.cyan}v${brainVer}${ANSI.reset} • Local ${
      localVer === null
        ? `${ANSI.amber}not synced${ANSI.reset}`
        : isStale
          ? `${ANSI.amber}v${localVer} (STALE — run \`baton pull\`)${ANSI.reset}`
          : `${ANSI.cyan}v${localVer} (UP TO DATE)${ANSI.reset}`
    }`
  );
  console.log(
    `  ${ANSI.bold}Governance:${ANSI.reset}      ${activeAdrs} Active ADR(s) • ${
      conflictedAdrs > 0
        ? `${ANSI.red}${conflictedAdrs} Conflicted${ANSI.reset}`
        : `0 Conflicted`
    } • ${data.node.ruledOut.length} Ruled-Out Dead End(s)`
  );

  const agentFilesPresent = ["CLAUDE.md", "AGENTS.md", ".cursor/rules/baton.mdc", ".baton/CURRENT_CONTEXT.md"].filter(
    (f) => fs.existsSync(path.join(targetDir, f))
  );
  console.log(
    `  ${ANSI.bold}Agent Files:${ANSI.reset}     ${agentFilesPresent.length > 0 ? `${ANSI.cyan}${agentFilesPresent.join(" • ")}${ANSI.reset}` : `${ANSI.gray}none synced yet${ANSI.reset}`}`
  );

  if (data.neighbors.length > 0) {
    console.log(`\n  ${ANSI.bold}Connected Contracts:${ANSI.reset}`);
    for (const nb of data.neighbors) {
      const col =
        nb.status === "paused"
          ? ANSI.red
          : nb.status === "synced"
            ? ANSI.cyan
            : ANSI.amber;
      console.log(`    ${col}● ${nb.name}${ANSI.reset} (${nb.id}) — ${nb.status.toUpperCase()} [Owner: ${nb.humanOwner}]`);
    }
  }

  if (conflictedAdrs > 0) {
    console.log(`\n  ${ANSI.red}${ANSI.bold}Active Conflicts:${ANSI.reset}`);
    for (const c of data.conflictedAdrs) {
      console.log(`    ${ANSI.red}• ${c.title} (v${c.version}):${ANSI.reset} ${c.conflictReason}`);
    }
  }
  console.log(`\n  ${ANSI.bold}Dashboard:${ANSI.reset}       ${ANSI.cyan}${serverUrl}/dashboard?node=${encodeURIComponent(data.node.id)}${ANSI.reset}\n`);
}

/* ============================================================================
 * COMMAND 5: baton check (Physical Alignment & Pre-Commit Guard)
 * ========================================================================== */
function extractDeadEndTokens(approach) {
  const stop = new Set([
    "storing",
    "using",
    "client",
    "server",
    "service",
    "direct",
    "inline",
    "global",
    "cross",
    "region",
    "without",
    "inside",
    "every",
    "request",
    "table",
    "tables",
    "tokens",
    "token",
    "session",
    "sessions",
    "checkout",
    "payment",
    "ledger",
    "cache",
    "caching",
    "dispatch",
    "forwarding",
    "webhook",
  ]);
  const tokens = String(approach || "").match(/[A-Za-z][A-Za-z0-9_-]{3,}/g) || [];
  // Prioritize technical identifiers (camelCase like localStorage, ALLCAPS like SMTP/HS256, or distinctive libs)
  return tokens.filter((t) => {
    const low = t.toLowerCase();
    if (stop.has(low)) return false;
    const isTechnical =
      /[a-z][A-Z]/.test(t) ||
      /^[A-Z0-9_-]{3,}$/.test(t) ||
      /^(localstorage|sessionstorage|dynamodb|openresty|graphql|clickhouse|smtp|hs256|kafka|postgres|mysql|mongo|eval)$/i.test(
        low
      );
    return isTechnical;
  });
}

async function runCheck(opts) {
  const { targetDir, localState, serverUrl, nodeId } = resolveTargetAndServer(opts, 0);

  if (opts.installHook) {
    const res = installGitPreCommitHook(targetDir);
    if (res.installed) {
      console.log(
        `\n${ANSI.cyan}${ANSI.bold}✓ Baton Pre-Commit Guard installed:${ANSI.reset} ${res.hookPath}\n`
      );
    } else {
      console.error(`${ANSI.red}✖ Could not install hook:${ANSI.reset} ${res.reason}`);
      process.exit(1);
    }
    if (!opts.staged) return;
  }

  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ BATON CHECK${ANSI.reset} ${ANSI.dim}— Architectural Alignment Guard (${nodeId})${ANSI.reset}`
  );

  const blockers = [];
  const warnings = [];
  let data = null;

  try {
    data = await fetchJsonOrExit(
      `${serverUrl}/api/context/${encodeURIComponent(nodeId)}`,
      {},
      false
    );
  } catch {
    // Offline fallback: honor .baton/PAUSE.lock if present!
    const lockPath = path.join(targetDir, ".baton", "PAUSE.lock");
    if (fs.existsSync(lockPath)) {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      blockers.push(
        `AGENT AUTO-PAUSED (offline lock): ${lock.conflicts?.[0]?.title || "Active conflict"} — approve re-alignment at ${lock.dashboardUrl}`
      );
    } else {
      warnings.push(
        `Baton server unreachable at ${serverUrl}; verified against local .baton/ state only.`
      );
    }
  }

  if (data) {
    // Gate 1: Pause Lock
    if (data.node.status === "paused") {
      const firstConflict = data.conflictedAdrs?.[0];
      blockers.push(
        `Service '${data.node.name}' is AUTO-PAUSED by Orchestrator Brain (Context v${data.globalContext.contextVersion}).` +
          (firstConflict
            ? `\n      Broken ADR: ${firstConflict.title} (v${firstConflict.version}) — ${firstConflict.conflictReason}`
            : "") +
          `\n      Approve re-alignment at: ${serverUrl}/dashboard?node=${encodeURIComponent(data.node.id)}`
      );
    }

    // Gate 2: Local Context Drift
    if (
      localState?.contextVersion &&
      localState.contextVersion < data.globalContext.contextVersion
    ) {
      const msg = `Local context is stale (v${localState.contextVersion} < Brain v${data.globalContext.contextVersion}). Run \`baton pull\` to sync global constraints.`;
      if (opts.strict) blockers.push(msg);
      else warnings.push(msg);
    }

    // Gate 3: Upstream Paused Dependencies
    if (data.upstreamPaused && data.upstreamPaused.length > 0) {
      warnings.push(
        `Upstream dependency paused/conflicted: ${data.upstreamPaused
          .map((u) => `${u.name} (${u.status.toUpperCase()})`)
          .join(", ")}`
      );
    }

    // Gate 4: Code Diff Scan (added source lines, excluding Baton's own managed instruction files)
    const excludeSpecs =
      " -- . ':(exclude)CLAUDE.md' ':(exclude)AGENTS.md' ':(exclude).cursor/rules/baton.mdc' ':(exclude).baton'";
    const diffCmd = opts.staged
      ? `git diff --cached -U0${excludeSpecs}`
      : `git diff -U0${excludeSpecs}`;
    const diffText = safeGit(diffCmd, targetDir);
    if (diffText) {
      const addedLines = diffText
        .split(/\r?\n/)
        .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
        .map((l) => l.slice(1));
      const addedCode = addedLines.join("\n");

      // Check EU residency hard constraint violation in newly added code
      const hasEuHardRule = (data.globalContext.constraints || []).some(
        (c) =>
          c.severity === "hard" &&
          /\beu\b|\bgdpr\b|\beu-central-1\b/i.test(c.rule)
      );
      if (hasEuHardRule && /\bus-east-1\b/i.test(addedCode)) {
        blockers.push(
          `Diff introduces 'us-east-1', violating active [HARD] EU PII Data Residency constraint (Context v${data.globalContext.contextVersion}).`
        );
      }

      // Check newly added code against Ruled-Out Dead Ends
      for (const ro of data.node.ruledOut || []) {
        const keywords = extractDeadEndTokens(ro.approach);
        for (const kw of keywords) {
          const re = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
          // Skip comment-only lines documenting @ruled-out
          const matchingCodeLine = addedLines.find(
            (ln) =>
              !/^\s*(?:\/\/|\/\*|\*|#|--)/.test(ln) && re.test(ln)
          );
          if (matchingCodeLine) {
            blockers.push(
              `Diff appears to re-introduce ruled-out dead end "${ro.approach}" (matched '${kw}'). Reason previously rejected: ${ro.reasonRejected}`
            );
            break;
          }
        }
      }
    }
  }

  for (const w of warnings) {
    console.log(`  ${ANSI.amber}⚠ WARNING:${ANSI.reset} ${w}`);
  }

  if (blockers.length > 0) {
    console.log("");
    for (const b of blockers) {
      console.log(`  ${ANSI.red}${ANSI.bold}✖ BLOCKED:${ANSI.reset} ${b}`);
    }
    console.log(
      `\n  ${ANSI.red}${ANSI.bold}Baton alignment check FAILED (${blockers.length} blocker).${ANSI.reset}\n`
    );
    process.exit(1);
  }

  console.log(
    `  ${ANSI.cyan}${ANSI.bold}✓ ALIGNED:${ANSI.reset} Safe to proceed (Context v${data?.globalContext?.contextVersion ?? localState?.contextVersion ?? "?"} • 0 blockers).\n`
  );
}

/* ============================================================================
 * COMMAND 6: baton handoff
 * ========================================================================== */
async function runHandoff(opts) {
  const cwd = process.cwd();
  const localState = readLocalState(cwd);
  const serverUrl = (
    opts.serverUrl ||
    localState?.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const nodeId =
    opts.nodeId ||
    opts.positionals[0] ||
    localState?.nodeId ||
    slugify(path.basename(cwd));
  const mode = opts.mode === "live" ? "live" : "replay";

  const pkg = await fetchJsonOrExit(`${serverUrl}/api/handoff`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId, mode }),
  });

  const markdown = pkg.agentPayload.systemPromptMarkdown;

  if (opts.writeFile) {
    const outPath = path.join(cwd, ".baton", "HANDOFF.md");
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, markdown + "\n", "utf8");
    if (process.stdout.isTTY) {
      console.error(`${ANSI.cyan}✓ Wrote ${outPath}${ANSI.reset}`);
    }
  }

  if (opts.copy) {
    const res = spawnSync("pbcopy", [], { input: markdown, encoding: "utf8" });
    if (res.status === 0 && process.stdout.isTTY) {
      console.error(
        `${ANSI.cyan}✓ Copied Agent Context Payload (${markdown.length} chars) to clipboard!${ANSI.reset}`
      );
    }
  }

  // Raw Agent Payload when --agent is passed or when piping to another command
  if (opts.agentFormat || (!opts.human && !process.stdout.isTTY)) {
    process.stdout.write(`${markdown}\n`);
    return;
  }

  // Default interactive TTY output: crisp <30s Human Takeover Brief
  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ BATON HANDOFF BRIEF${ANSI.reset} ${ANSI.dim}(${pkg.nodeId} • Context v${pkg.contextVersion} • ${pkg.traceLabel || mode})${ANSI.reset}\n`
  );
  console.log(`  ${ANSI.cyan}${ANSI.bold}CURRENT GOAL${ANSI.reset}`);
  console.log(`  ${pkg.humanBrief.currentGoal}\n`);

  if (pkg.humanBrief.activeBlockers.length > 0) {
    console.log(`  ${ANSI.red}${ANSI.bold}⚠ ACTIVE BLOCKERS${ANSI.reset}`);
    for (const b of pkg.humanBrief.activeBlockers) {
      console.log(`  ${ANSI.red}•${ANSI.reset} ${b}`);
    }
    console.log("");
  }

  console.log(`  ${ANSI.white}${ANSI.bold}LOCKED CONTRACTS & DECISIONS${ANSI.reset}`);
  for (const item of pkg.humanBrief.whatIsLocked) {
    console.log(`  ${ANSI.cyan}✓${ANSI.reset} ${item}`);
  }
  console.log("");

  console.log(`  ${ANSI.red}${ANSI.bold}DO NOT REPEAT (DEAD ENDS)${ANSI.reset}`);
  for (const item of pkg.humanBrief.doNotRepeat) {
    console.log(`  ${ANSI.red}✕${ANSI.reset} ${item}`);
  }
  console.log("");

  console.log(`  ${ANSI.cyan}${ANSI.bold}IMMEDIATE NEXT STEP${ANSI.reset}`);
  console.log(`  ${ANSI.white}${pkg.humanBrief.immediateNextStep}${ANSI.reset}\n`);
  console.log(
    `  ${ANSI.gray}Tip: Run \`baton handoff ${pkg.nodeId} --agent --copy\` to copy the strict Agent Payload for Cursor/Claude Code.${ANSI.reset}\n`
  );
}

/* ============================================================================
 * COMMAND 7: baton dead-end (alias: ruled-out)
 * ========================================================================== */
async function runDeadEnd(opts) {
  const targetDir = process.cwd();
  const localState = readLocalState(targetDir);
  const serverUrl = (
    opts.serverUrl ||
    localState?.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const nodeId = opts.nodeId || localState?.nodeId || slugify(path.basename(targetDir));
  const approach = opts.positionals[0];
  const reasonRejected = opts.reason || opts.positionals[1];

  if (!approach || !reasonRejected) {
    console.error(
      `${ANSI.red}Usage:${ANSI.reset} baton dead-end "<approach>" --reason "<why it failed>" [--node <id>]`
    );
    process.exit(1);
  }

  const author =
    opts.author ||
    safeGit("git config user.name", targetDir) ||
    os.userInfo().username ||
    "Local Engineer";

  const res = await fetchJsonOrExit(`${serverUrl}/api/node/ruled-out`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nodeId, approach, reasonRejected, author }),
  });

  console.log(
    `\n${ANSI.red}${ANSI.bold}✕ DEAD END RECORDED${ANSI.reset} on ${ANSI.white}${res.updatedNode.name}${ANSI.reset} (${res.updatedNode.id})`
  );
  console.log(`  ${ANSI.bold}Rejected:${ANSI.reset} ${res.item.approach}`);
  console.log(`  ${ANSI.bold}Reason:${ANSI.reset}   ${res.item.reasonRejected}`);
  console.log(`  ${ANSI.bold}Author:${ANSI.reset}   ${res.item.author}`);

  // Immediately refresh local context + agent rule files if inside the matching repo
  if (localState?.nodeId === res.updatedNode.id) {
    try {
      const ctx = await fetchJsonOrExit(
        `${serverUrl}/api/context/${encodeURIComponent(res.updatedNode.id)}`,
        {},
        false
      );
      const { syncedFiles } = syncLocalContextAndAgentFiles(targetDir, {
        node: ctx.node,
        globalContext: ctx.globalContext,
        neighbors: ctx.neighbors,
        localContextMarkdown: ctx.localContextMarkdown,
        serverUrl,
        syncAgentFiles: !opts.noAgentFiles,
      });
      console.log(
        `  ${ANSI.cyan}Synced:${ANSI.reset}   ${syncedFiles.join(" • ")}`
      );
    } catch {
      // non-fatal
    }
  }
  console.log(
    `  ${ANSI.gray}All future handoffs & \`baton pull\` calls will now carry this DO NOT REPEAT guardrail.${ANSI.reset}\n`
  );
}

/* ============================================================================
 * COMMAND 8 & 9: baton mcp & baton mcp-config
 * ========================================================================== */
function runMcpConfig(opts) {
  const serverUrl = (
    opts.serverUrl ||
    process.env.BATON_URL ||
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const mcpPath = path.join(
    path.dirname(fs.realpathSync(process.argv[1])),
    "baton-mcp.mjs"
  );

  const config = {
    mcpServers: {
      baton: {
        command: "node",
        args: [mcpPath, "--url", serverUrl],
      },
    },
  };

  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ BATON MCP CONFIG${ANSI.reset} ${ANSI.dim}(Add to Claude Code .mcp.json, Cursor .cursor/mcp.json, or Antigravity)${ANSI.reset}\n`
  );
  console.log(JSON.stringify(config, null, 2));
  console.log(
    `\n${ANSI.gray}Exposed tools: baton_list_services, baton_get_context, baton_check_status, baton_get_handoff, baton_log_dead_end${ANSI.reset}\n`
  );
}

async function main() {
  const opts = parseCli(process.argv);

  if (opts.help || opts.command === "help") {
    printUsage();
    return;
  }

  switch (opts.command) {
    case "join":
      await runJoin(opts);
      break;
    case "pull":
      await runPull(opts);
      break;
    case "watch":
      await runWatch(opts);
      break;
    case "status":
      await runStatus(opts);
      break;
    case "check":
      await runCheck(opts);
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
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(`${ANSI.red}Fatal CLI error:${ANSI.reset}`, err);
  process.exit(1);
});
