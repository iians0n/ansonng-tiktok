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

const MAX_HARVEST_BYTES = 50 * 1024; // 50KB strict UTF-8 byte cap per PRD Section 6.1
const MAX_TREE_DEPTH = 3;
const MAX_SOURCE_SCAN_DEPTH = 8; // Scan nested src/app/api/** files for @intent annotations
const MAX_SOURCE_FILES = 300;

// Matches either full-line comments OR inline trailing comments with @intent/@constraint/@contract/@ruled-out
const LINE_COMMENT_INTENT_REGEX =
  /^\s*(?:\/\/|\/\*+|\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)(?:\s*[:\-]\s*|\s+)(.+)$/i;
const INLINE_COMMENT_INTENT_REGEX =
  /(?:\/\/|\/\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)\s*[:\-]\s*(.+)$/i;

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
  npm run join -- [repo-path] [options]
  node ./cli/baton.mjs join [repo-path] [options]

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
  // Canonical path deduplication prevents harvesting README.md + readme.md twice on macOS/Windows
  const seenCanonicalPaths = new Set();

  const readCapped = (fullPath, maxPerFile) => {
    if (remainingBytes <= 0 || !fs.existsSync(fullPath)) return null;
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) return null;
      const canonical = fs.realpathSync(fullPath).toLowerCase();
      if (seenCanonicalPaths.has(canonical)) return null;
      seenCanonicalPaths.add(canonical);

      const raw = fs.readFileSync(fullPath, "utf8");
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
      // Skip obvious code regex literals or JSX documentation snippets
      if (line.includes("LINE_COMMENT_INTENT_REGEX") || line.includes("INLINE_COMMENT_INTENT_REGEX")) {
        continue;
      }

      let match = LINE_COMMENT_INTENT_REGEX.exec(line);
      if (!match) {
        const inlineMatch = INLINE_COMMENT_INTENT_REGEX.exec(line);
        if (inlineMatch && isOutsideStringLiteral(line.slice(0, inlineMatch.index))) {
          match = inlineMatch;
        }
      }
      if (match) {
        const tag = match[1].toLowerCase();
        const text = match[2]
          .replace(/\*\/\s*$/, "")
          .replace(/-->\s*$/, "")
          .trim();
        // Reject trivial fragments or code punctuation artifacts
        if (text.length >= 6 && !text.startsWith("</code>") && !text.startsWith(")")) {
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
  // Use ASCII unit separator (\x1f) so commit messages containing "|" parse losslessly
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

async function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv);

  if (!fs.existsSync(opts.targetDir) || !fs.statSync(opts.targetDir).isDirectory()) {
    console.error(
      `${ANSI.red}${ANSI.bold}✖ Target repository directory does not exist:${ANSI.reset} ${opts.targetDir}`
    );
    process.exit(1);
  }

  if (!opts.dryRun) {
    console.log(
      `\n${ANSI.bold}${ANSI.cyan}⚡ BATON${ANSI.reset} ${ANSI.dim}Living Context Sync${ANSI.reset}`
    );
    console.log(`${ANSI.gray}Target:${ANSI.reset} ${opts.targetDir}`);
  }

  // 1. Identity detection
  const gitUser =
    opts.ownerOverride ||
    safeGit("git config user.name", opts.targetDir) ||
    os.userInfo().username ||
    "Local Engineer";
  const branch =
    safeGit("git rev-parse --abbrev-ref HEAD", opts.targetDir) || "main";
  const repoName = path.basename(opts.targetDir);

  // 2. Skeleton (depth <= 3) + source scan (depth <= 8)
  const directoryTree = [];
  const sourceFiles = [];
  walkRepository(opts.targetDir, opts.targetDir, 1, directoryTree, sourceFiles);

  // 3. Manifest & Doc harvesting (strict 50KB UTF-8 cap + canonical dedupe)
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

  if (opts.dryRun) {
    console.log(JSON.stringify(snapshot, null, 2));
    return;
  }

  console.log(
    `${ANSI.gray}Extracted:${ANSI.reset} ${snapshot.directoryTree.length} paths • ${Object.keys(manifests).length} manifests • ${docs.length} docs • ${intentComments.length} @intent annotations (${sourceFiles.length} source files scanned) • ${recentCommits.length} commits ${ANSI.dim}(${extractMs}ms)${ANSI.reset}`
  );

  // 6. Orchestrator Sync
  const onboardUrl = `${opts.serverUrl}/api/onboard`;
  let response;
  try {
    response = await fetch(onboardUrl, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
    });
  } catch {
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Could not reach Baton Orchestrator at ${onboardUrl}${ANSI.reset}`
    );
    console.error(
      `${ANSI.gray}Start the dashboard first with \`npm run dev\` or specify --url <endpoint>.${ANSI.reset}`
    );
    process.exit(1);
  }

  const rawText = await response.text();
  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    console.error(
      `\n${ANSI.red}${ANSI.bold}✖ Orchestrator returned non-JSON response (${response.status}):${ANSI.reset} ${rawText.slice(0, 180)}`
    );
    process.exit(1);
  }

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
    node.status === "paused"
      ? ANSI.red
      : node.status === "conflict" || node.status === "pending_review"
        ? ANSI.amber
        : ANSI.cyan;

  const statusLabel =
    node.status === "paused"
      ? "CONFLICT DETECTED • AGENT PAUSED"
      : node.status === "conflict"
        ? "ADVISORY CONFLICT FLAGGED (AGENT RUNNING)"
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
