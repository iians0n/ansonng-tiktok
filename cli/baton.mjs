#!/usr/bin/env node
/**
 * Baton CLI (`npx baton join` / `npm run join -- <target-repo-path>`)
 * Zero-dependency Node.js ESM extractor for high-signal architectural intent.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[38;2;37;244;238m",
  red: "\x1b[38;2;254;44;85m",
  amber: "\x1b[38;2;245;158;11m",
  white: "\x1b[97m",
  gray: "\x1b[90m",
};

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  ".baton",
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

const MAX_HARVEST_BYTES = 50 * 1024; // 50KB cap per PRD Section 6.1
const MAX_TREE_DEPTH = 3;
const COMMENT_INTENT_REGEX =
  /^\s*(?:\/\/|\/\*+|\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)\s*[:\-]\s*(.+)$/i;

function parseArgs(argv) {
  const args = argv.slice(2);
  let targetPath = null;
  let serverUrl = process.env.BATON_URL || "http://localhost:3000";
  let mode = "auto";
  let activeAgent = "Claude Code (Local)";
  let ownerOverride = null;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "join" && i === 0) continue;
    if (arg === "--help" || arg === "-h") {
      printUsage();
      process.exit(0);
    } else if (arg === "--url" && args[i + 1]) {
      serverUrl = args[++i].replace(/\/+$/, "");
    } else if (arg === "--mode" && args[i + 1]) {
      mode = args[++i];
    } else if (arg === "--live") {
      mode = "live";
    } else if (arg === "--replay") {
      mode = "replay";
    } else if (arg === "--agent" && args[i + 1]) {
      activeAgent = args[++i];
    } else if (arg === "--owner" && args[i + 1]) {
      ownerOverride = args[++i];
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else if (!arg.startsWith("-") && !targetPath) {
      targetPath = arg;
    }
  }

  return {
    targetDir: path.resolve(targetPath || process.cwd()),
    serverUrl,
    mode,
    activeAgent,
    ownerOverride,
    dryRun,
  };
}

function printUsage() {
  console.log(`
${ANSI.bold}${ANSI.cyan}BATON${ANSI.reset} — Living Context & Architecture CLI

${ANSI.bold}Usage:${ANSI.reset}
  npx baton join [repo-path] [options]
  npm run join -- [repo-path] [options]

${ANSI.bold}Options:${ANSI.reset}
  --url <url>        Orchestrator Brain URL (default: http://localhost:3000)
  --mode <mode>      Execution mode: auto | replay | live (default: auto)
  --agent <name>     Active coding agent label (default: "Claude Code (Local)")
  --owner <name>     Override detected git user.name
  --dry-run          Extract and print IntentSnapshot without syncing
`);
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

function walkDirectory(rootDir, currentDir, depth, treeOut, sourceFilesOut) {
  if (depth > MAX_TREE_DEPTH) return;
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
      treeOut.push(`${relPath}/`);
      walkDirectory(rootDir, fullPath, depth + 1, treeOut, sourceFilesOut);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (BINARY_EXTENSIONS.has(ext)) continue;
      const fullPath = path.join(currentDir, entry.name);
      const relPath = path.relative(rootDir, fullPath).split(path.sep).join("/");
      treeOut.push(relPath);
      if (SOURCE_EXTENSIONS.has(ext)) {
        sourceFilesOut.push({ fullPath, relPath });
      }
    }
  }
}

function harvestManifestsAndDocs(rootDir) {
  let remainingBytes = MAX_HARVEST_BYTES;
  const manifests = {};
  const docs = [];

  const readCapped = (fullPath, maxPerFile) => {
    if (remainingBytes <= 0 || !fs.existsSync(fullPath)) return null;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) return null;
      const raw = fs.readFileSync(fullPath, "utf8");
      const cap = Math.min(remainingBytes, maxPerFile);
      const slice = raw.length > cap ? `${raw.slice(0, cap)}\n... [truncated]` : raw;
      remainingBytes -= Buffer.byteLength(slice, "utf8");
      return slice;
    } catch {
      return null;
    }
  };

  for (const rel of MANIFEST_CANDIDATES) {
    const content = readCapped(path.join(rootDir, rel), 12000);
    if (content !== null) {
      manifests[rel] = content;
    }
  }

  for (const rel of DOC_CANDIDATES) {
    const content = readCapped(path.join(rootDir, rel), 12000);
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
        const content = readCapped(path.join(docsDir, f), 8000);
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

function grepIntentComments(sourceFiles) {
  const comments = [];
  for (const { fullPath, relPath } of sourceFiles.slice(0, 180)) {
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
      const match = COMMENT_INTENT_REGEX.exec(line);
      if (match) {
        const tag = match[1].toLowerCase();
        const text = match[2]
          .replace(/\*\/\s*$/, "")
          .replace(/-->\s*$/, "")
          .trim();
        if (text.length >= 6) {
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
  const raw = safeGit('git log -n 8 --pretty=format:"%h|%s|%ai"', rootDir);
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, message, ...rest] = line.split("|");
      return {
        hash: (hash || "").trim(),
        message: (message || "").trim(),
        date: rest.join("|").trim(),
      };
    })
    .filter((c) => c.hash && c.message);
}

async function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv);

  if (!fs.existsSync(opts.targetDir) || !fs.statSync(opts.targetDir).isDirectory()) {
    console.error(
      `${ANSI.red}${ANSI.bold}✖ Target repository directory does not exist:${ANSI.reset} ${opts.targetDir}`
    );
    process.exit(1);
  }

  console.log(
    `\n${ANSI.bold}${ANSI.cyan}⚡ BATON${ANSI.reset} ${ANSI.dim}Living Context Sync${ANSI.reset}`
  );
  console.log(`${ANSI.gray}Target:${ANSI.reset} ${opts.targetDir}`);

  // 1. Identity detection
  const gitUser =
    opts.ownerOverride ||
    safeGit("git config user.name", opts.targetDir) ||
    os.userInfo().username ||
    "Local Engineer";
  const branch =
    safeGit("git rev-parse --abbrev-ref HEAD", opts.targetDir) || "main";
  const repoName = path.basename(opts.targetDir);

  // 2. Skeleton extraction
  const directoryTree = [];
  const sourceFiles = [];
  walkDirectory(opts.targetDir, opts.targetDir, 1, directoryTree, sourceFiles);

  // 3. Manifest & Doc harvesting (50KB cap)
  const { manifests, docs } = harvestManifestsAndDocs(opts.targetDir);

  // 4. Intent comment grepping
  const intentComments = grepIntentComments(sourceFiles);

  // 5. Git momentum
  const recentCommits = extractRecentCommits(opts.targetDir);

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
  console.log(
    `${ANSI.gray}Extracted:${ANSI.reset} ${snapshot.directoryTree.length} paths • ${Object.keys(manifests).length} manifests • ${docs.length} docs • ${intentComments.length} @intent annotations • ${recentCommits.length} commits ${ANSI.dim}(${extractMs}ms)${ANSI.reset}`
  );

  if (opts.dryRun) {
    console.log(`\n${ANSI.amber}[DRY RUN] IntentSnapshot:${ANSI.reset}`);
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  // 6. Orchestrator Sync
  const onboardUrl = `${opts.serverUrl}/api/onboard`;
  let response;
  try {
    response = await fetch(onboardUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    });
  } catch (err) {
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Could not reach Baton Orchestrator at ${onboardUrl}${ANSI.reset}`
    );
    console.error(
      `${ANSI.gray}Start the dashboard first with \`npm run dev\` or specify --url <endpoint>.${ANSI.reset}`
    );
    process.exit(1);
  }

  const payload = await response.json();
  if (!response.ok) {
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Orchestrator rejected onboard (${response.status}):${ANSI.reset} ${payload.error || "Unknown error"}`
    );
    process.exit(1);
  }

  // 7. Bi-directional local injection
  const batonDir = path.join(opts.targetDir, ".baton");
  fs.mkdirSync(batonDir, { recursive: true });
  const contextFilePath = path.join(batonDir, "CURRENT_CONTEXT.md");
  fs.writeFileSync(contextFilePath, payload.localContextMarkdown || "", "utf8");

  // 8. Crisp Terminal Output
  const node = payload.node;
  const conflicts = payload.conflicts || [];
  const totalMs = Date.now() - startedAt;

  const statusColor =
    node.status === "paused" || node.status === "conflict"
      ? ANSI.red
      : node.status === "pending_review"
        ? ANSI.amber
        : ANSI.cyan;

  const statusLabel =
    node.status === "paused"
      ? "CONFLICT DETECTED • AGENT PAUSED"
      : node.status === "pending_review"
        ? "PENDING REVIEW (REAL CLI SYNC)"
        : "SYNCED (REAL CLI SYNC)";

  console.log("");
  console.log(
    `  ${ANSI.bold}Domain Node:${ANSI.reset}   ${ANSI.white}${node.name}${ANSI.reset} ${ANSI.dim}(${node.id})${ANSI.reset}`
  );
  console.log(
    `  ${ANSI.bold}Status:${ANSI.reset}        ${statusColor}${ANSI.bold}${statusLabel}${ANSI.reset}`
  );
  console.log(
    `  ${ANSI.bold}Pod:${ANSI.reset}           ${node.humanOwner} + ${node.activeAgent}`
  );
  console.log(
    `  ${ANSI.bold}ADRs / Dead:${ANSI.reset}   ${node.adrs.length} Living ADR(s) • ${node.ruledOut.length} Ruled-Out Dead End(s) • ${node.dependencies.length} Dependency Edge(s)`
  );
  console.log(
    `  ${ANSI.bold}Execution:${ANSI.reset}     ${payload.traceLabel || payload.executionMode} ${ANSI.dim}(${totalMs}ms total)${ANSI.reset}`
  );
  console.log(
    `  ${ANSI.bold}Local Context:${ANSI.reset} ${ANSI.cyan}${contextFilePath}${ANSI.reset}`
  );
  console.log(
    `  ${ANSI.bold}Inspect UI:${ANSI.reset}    ${ANSI.cyan}${opts.serverUrl}/?node=${encodeURIComponent(node.id)}${ANSI.reset}`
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

main().catch((err) => {
  console.error(`${ANSI.red}Fatal CLI error:${ANSI.reset}`, err);
  process.exit(1);
});
