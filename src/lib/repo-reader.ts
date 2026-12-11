/**
 * ============================================================================
 * FILE: src/lib/repo-reader.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Server-side local filesystem bridge for connected repositories. Provides
 *   strict path-traversal-safe file listing/reading, live disk code search for
 *   grounded agent replies, local repository snapshot harvesting, installed coding
 *   CLI detection (`claude`, `codex`, `gemini`), and non-destructive MCP/Skill
 *   file wiring into local repos.
 *
 * KEY EXPORTS / SECTIONS:
 *   - `detectLocalRuntimeStatus`: Probes & caches installed `claude`/`codex`/`gemini` CLIs.
 *   - `resolveContainedFile`: Two-stage `realpathSync` containment guard blocking traversal & symlink escapes.
 *   - `listSafeRepoFiles`: Bounded recursive file lister skipping build/vendor directories.
 *   - `readSafeRepoFile`: Safe UTF-8 file reader with byte cap and truncation indicator.
 *   - `LiveCodeMatch` / `searchLiveRepoCode`: Live disk keyword/identifier ranker + Git status probe.
 *   - `scanLocalRepository`: Harvests manifests, docs, architectural comment tags, and Git commits into an `IntentSnapshot`.
 *   - `wireLocalRepoMcpAndSkill`: Writes `.baton/*`, merges `.mcp.json`/`.cursor/mcp.json`, and updates `CLAUDE.md`/`AGENTS.md`/`.cursor/rules/baton.mdc`.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Improving live code search scoring/tokenization, adding supported manifest or
 *     source file extensions, or updating the skill/MCP files written by `/api/repos/connect`.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - NEVER weaken `resolveContainedFile` (`realpathSync` checks on both `repoPath` and
 *     the target file are a critical security boundary verified by `tests/baton.test.mjs`).
 *   - NEVER pass user-supplied strings to shell-interpolating `execSync`; `findBinary`
 *     must remain `execFileSync("which", [bin])`, and `safeGit` only executes fixed
 *     constant Git commands.
 *   - CLI-side repo harvesting (for standalone `baton init`) lives in `cli/baton.mjs`
 *     so the CLI stays zero-dependency; keep marker strings (`BATON_START_MARKER` /
 *     `BATON_END_MARKER`) identical across both files.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Dependencies: Node built-ins (`node:child_process`, `node:fs`, `node:os`, `node:path`)
 *     and `src/lib/types.ts`.
 *   - Called by: `src/lib/db.ts` (`detectLocalRuntimeStatus`), `src/lib/llm.ts`
 *     (`detectLocalRuntimeStatus`, `searchLiveRepoCode`), `src/app/api/repos/files/route.ts`
 *     (`listSafeRepoFiles`, `readSafeRepoFile`), and `src/app/api/repos/connect/route.ts`
 *     (`scanLocalRepository`, `wireLocalRepoMcpAndSkill`).
 * ============================================================================
 */
import { execSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GlobalContext, IntentSnapshot, LocalRuntimeStatus } from "./types";

/** Directories skipped during recursive traversal to keep scans fast and free of vendor/build noise. */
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

/** Text/source file extensions eligible for listing, live code search, and annotation extraction. */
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
  ".rb",
  ".php",
  ".swift",
  ".sql",
  ".prisma",
  ".sh",
  ".yaml",
  ".yml",
  ".json",
  ".md",
]);

/** Dependency/build manifests harvested into `IntentSnapshot.manifests` during `scanLocalRepository()`. */
const MANIFEST_CANDIDATES = [
  "package.json",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "schema.prisma",
  "prisma/schema.prisma",
  "requirements.txt",
  "docker-compose.yml",
  "Dockerfile",
];

/** Top-level engineering docs harvested into `IntentSnapshot.docs` (with managed Baton blocks stripped). */
const DOC_CANDIDATES = ["README.md", "ARCHITECTURE.md", "CLAUDE.md", "AGENTS.md"];

/**
 * HTML comment delimiters wrapping Baton's auto-managed skill block inside
 * `CLAUDE.md` and `AGENTS.md`. Must stay identical to `cli/baton.mjs` so updates
 * from either the CLI or server API overwrite the same block without touching user text.
 */
const BATON_START_MARKER =
  "<!-- BATON:START (auto-managed by baton — do not hand-edit between markers) -->";
const BATON_END_MARKER = "<!-- BATON:END -->";

/**
 * Matches standalone comment lines carrying structured architectural tags
 * (intent, constraint, contract, or ruled-out) across C-style, hash, SQL, and HTML comments.
 */
const LINE_COMMENT_INTENT_REGEX =
  /^\s*(?:\/\/|\/\*+|\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)(?:\s*[:\-]\s*|\s+)(.+)$/i;

/** Process-lifetime cache for `detectLocalRuntimeStatus()` so `which` is not re-spawned on every `/api/state` poll. */
let cachedRuntimeStatus: LocalRuntimeStatus | null = null;

/**
 * Resolves a CLI binary on `PATH` using `execFileSync` (no shell spawned) with a 2s timeout.
 * Returns the resolved executable path or `null` if unavailable.
 */
function findBinary(bin: string): string | null {
  try {
    const out = execFileSync("which", [bin], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/**
 * Detects whether local `claude`, `codex`, and `gemini` CLI binaries are installed
 * on the host machine and caches the result for the lifetime of the server process.
 */
export function detectLocalRuntimeStatus(): LocalRuntimeStatus {
  if (cachedRuntimeStatus) return cachedRuntimeStatus;
  const claudePath = findBinary("claude");
  const codexPath = findBinary("codex");
  const geminiPath = findBinary("gemini");
  cachedRuntimeStatus = {
    claudeCli: Boolean(claudePath),
    codexCli: Boolean(codexPath),
    geminiCli: Boolean(geminiPath),
    claudePath: claudePath || undefined,
    codexPath: codexPath || undefined,
    geminiPath: geminiPath || undefined,
  };
  return cachedRuntimeStatus;
}

/**
 * Executes a fixed read-only Git command inside `cwd` with a 3-second timeout,
 * returning trimmed stdout or `""` when the directory is not a Git repository.
 */
function safeGit(cmd: string, cwd: string): string {
  try {
    return execSync(cmd, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).trim();
  } catch {
    return "";
  }
}

/**
 * Removes Baton's auto-managed skill section from a doc file before harvesting so
 * Baton does not re-ingest its own generated prompt text as repository documentation.
 */
function stripManagedBatonBlock(content: string): string {
  const startIdx = content.indexOf(BATON_START_MARKER);
  const endIdx = content.indexOf(BATON_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return (
      content.slice(0, startIdx) + content.slice(endIdx + BATON_END_MARKER.length)
    ).trim();
  }
  return content;
}

/**
 * Strictly resolve a relative file path inside `repoPath`, blocking path traversal
 * and symlink escapes.
 *
 * SECURITY BOUNDARY (two-stage containment check):
 *   1. Resolve canonical `rootReal = fs.realpathSync(path.resolve(repoPath))` and
 *      verify the lexical join `path.resolve(rootReal, relPath)` stays inside
 *      `rootReal + path.sep` (blocks `../` traversal and sibling prefix tricks like
 *      `/repo` vs `/repo-secret`).
 *   2. Confirm the target exists and is a regular file, then resolve its canonical
 *      `candidateReal = fs.realpathSync(candidate)` and verify containment a second
 *      time (blocks symlinks placed inside the repo pointing outside `rootReal`).
 *
 * @returns The canonical absolute file path on disk, or `null` if blocked/missing.
 */
export function resolveContainedFile(
  repoPath: string,
  relPath: string
): string | null {
  if (!repoPath || !relPath) return null;
  try {
    // Stage 1: Canonicalize repo root and check lexical containment before touching the target
    const rootReal = fs.realpathSync(path.resolve(repoPath));
    const candidate = path.resolve(rootReal, relPath);
    if (
      candidate !== rootReal &&
      !candidate.startsWith(rootReal + path.sep)
    ) {
      return null;
    }
    // Confirm the candidate exists and is a regular file (not a directory or socket)
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      return null;
    }
    // Stage 2: Resolve symlinks on the target itself and re-verify containment inside rootReal
    const candidateReal = fs.realpathSync(candidate);
    if (
      candidateReal !== rootReal &&
      !candidateReal.startsWith(rootReal + path.sep)
    ) {
      return null;
    }
    return candidateReal;
  } catch {
    return null;
  }
}

/**
 * Recursively lists source, config, and Baton skill files inside `repoPath` up to
 * depth 5 and capped at `limit` entries (default 80), returning normalized POSIX
 * relative paths sorted alphabetically per directory.
 */
export function listSafeRepoFiles(repoPath: string, limit = 80): string[] {
  const out: string[] = [];
  if (!repoPath || !fs.existsSync(repoPath)) return out;
  const root = path.resolve(repoPath);

  function walk(dir: string, depth: number) {
    if (depth > 5 || out.length >= limit) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (out.length >= limit) break;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (e.isDirectory()) {
        if (IGNORED_DIRS.has(e.name)) continue;
        // Skip hidden directories except `.baton` and `.cursor` (Note: both are in IGNORED_DIRS above,
        // and key `.baton/*` / `.mcp.json` files are explicitly appended below after the walk.)
        if (e.name.startsWith(".") && e.name !== ".baton" && e.name !== ".cursor") {
          continue;
        }
        walk(full, depth + 1);
      } else if (e.isFile()) {
        const ext = path.extname(e.name).toLowerCase();
        if (
          SOURCE_EXTENSIONS.has(ext) ||
          e.name === ".mcp.json" ||
          e.name === "Dockerfile" ||
          e.name.endsWith(".mdc")
        ) {
          out.push(rel);
        }
      }
    }
  }

  walk(root, 0);
  // Explicitly surface Baton/MCP config & context files so users can inspect them in the drawer
  for (const special of [".mcp.json", ".baton/SKILL.md", ".baton/CURRENT_CONTEXT.md"]) {
    if (
      !out.includes(special) &&
      fs.existsSync(path.join(root, special))
    ) {
      out.push(special);
    }
  }
  return out.slice(0, limit);
}

/**
 * Safely reads a single UTF-8 file inside `repoPath` after passing `resolveContainedFile()`.
 * Caps returned content at `maxBytes` (default 24KB) and reports original byte length
 * and whether truncation occurred.
 */
export function readSafeRepoFile(
  repoPath: string,
  relPath: string,
  maxBytes = 24 * 1024
): { path: string; content: string; bytes: number; truncated: boolean } | null {
  const full = resolveContainedFile(repoPath, relPath);
  if (!full) return null;
  try {
    const raw = fs.readFileSync(full, "utf8");
    const buf = Buffer.from(raw, "utf8");
    if (buf.length <= maxBytes) {
      return { path: relPath, content: raw, bytes: buf.length, truncated: false };
    }
    return {
      path: relPath,
      content: buf.subarray(0, maxBytes).toString("utf8") + "\n... [truncated]",
      bytes: buf.length,
      truncated: true,
    };
  } catch {
    return null;
  }
}

/** Single ranked line-level match returned by `searchLiveRepoCode()`. */
export interface LiveCodeMatch {
  file: string;
  line: number;
  snippet: string;
}

/**
 * Searches LIVE source files on disk inside `repoPath` (never stale DB snapshots)
 * for code identifiers, filenames, and keywords referenced in a teammate's prompt.
 *
 * Ranking heuristics:
 *   - Preserves original casing first to recognize code identifiers (`snake_case`,
 *     `camelCase`, `ALL_CAPS_CONST`, dotted filenames like `store.ts`, slash paths).
 *   - Weights code identifier matches (+14) much higher than generic prose keywords (+2..6),
 *     plus bonuses for source code files (+5), direct filename matches (+8), and
 *     architectural comment lines (+2).
 *   - Also collects live `git rev-parse --abbrev-ref HEAD` and `git status --short`.
 */
export function searchLiveRepoCode(
  repoPath: string,
  prompt: string,
  maxMatches = 6
): { matches: LiveCodeMatch[]; branch: string; gitStatusShort: string; fileCount: number } {
  if (!repoPath || !fs.existsSync(repoPath)) {
    return { matches: [], branch: "main", gitStatusShort: "", fileCount: 0 };
  }

  // Exclude Baton-managed agent instruction files so matches come from real repo code/docs
  const files = listSafeRepoFiles(repoPath, 100).filter(
    (f) => !f.startsWith(".baton/") && !f.startsWith(".cursor/") && f !== "CLAUDE.md" && f !== "AGENTS.md"
  );

  // Common conversational and agent-mention stop words that should not dominate ranking
  const stopWords = new Set([
    "which", "files", "what", "where", "does", "this", "that", "with", "from",
    "have", "about", "check", "please", "could", "would", "should", "claude",
    "code", "cursor", "codex", "antigravity", "baton", "brain", "confirm", "latest",
    "currently", "right", "there", "their", "your", "into", "value", "now", "are",
  ]);

  // Step 1: Extract raw tokens while preserving case to detect code identifiers like MAX_SESSION_TTL or getSessionRegion
  const rawTokens = prompt
    .replace(/[^A-Za-z0-9_.\-/]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const codeIdentifiers = new Set(
    rawTokens
      .filter(
        (w) =>
          w.includes("_") ||
          w.includes(".") ||
          w.includes("/") ||
          /[a-z][A-Z]/.test(w) ||
          /^[A-Z0-9_]{4,}$/.test(w)
      )
      .map((w) => w.toLowerCase())
  );

  // Deduplicate lowercase query keywords (capped at 14 tokens for predictable O(lines * keywords) scan time)
  const keywords = Array.from(
    new Set(
      rawTokens
        .map((w) => w.toLowerCase())
        .filter((w) => w.length >= 3 && !stopWords.has(w))
    )
  ).slice(0, 14);

  const codeExtSet = new Set([
    ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs",
    ".java", ".kt", ".rb", ".php", ".swift", ".sql", ".prisma", ".sh",
  ]);

  const scored: Array<LiveCodeMatch & { score: number }> = [];

  // Step 2: Scan each file on disk (up to 32KB per file) and score matching lines
  for (const rel of files) {
    const read = readSafeRepoFile(repoPath, rel, 32 * 1024);
    if (!read) continue;
    const lines = read.content.split(/\r?\n/);

    const fileLower = rel.toLowerCase();
    const baseLower = path.basename(rel).toLowerCase();
    const ext = path.extname(rel).toLowerCase();
    const isCodeFile = codeExtSet.has(ext);
    // Boost files explicitly named in the question (e.g. "in store.ts")
    const directFileHit = keywords.some(
      (k) =>
        (k.includes(".") && baseLower === k) ||
        (k.length >= 4 && fileLower.includes(k))
    );

    let fileHits = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const lineLower = line.toLowerCase();

      let score = 0;
      let keywordMatchCount = 0;
      for (const k of keywords) {
        if (lineLower.includes(k)) {
          keywordMatchCount++;
          score += codeIdentifiers.has(k) ? 14 : Math.min(6, 2 + Math.floor(k.length / 3));
        }
      }

      // Check whether this line carries an architectural annotation comment tag
      const isIntent = /@(intent|contract|constraint|ruled-out)/i.test(line);
      if (keywordMatchCount === 0 && !(directFileHit && (isIntent || i < 4))) {
        continue;
      }

      if (isCodeFile) score += 5;
      if (directFileHit) score += 8;
      if (isIntent) score += 2;

      scored.push({
        file: rel,
        line: i + 1,
        snippet: line.slice(0, 180),
        score,
      });
      fileHits++;
      // Cap per-file matches so a single repetitive file cannot crowd out other matches
      if (fileHits >= 6) break;
    }
  }

  // Step 3: Sort highest-scoring matches first with deterministic file + line tie-breaking
  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line);
  const matches: LiveCodeMatch[] = scored.slice(0, maxMatches).map(({ file, line, snippet }) => ({
    file,
    line,
    snippet,
  }));

  // Step 4: Capture live Git branch and uncommitted working-tree summary
  const branch = safeGit("git rev-parse --abbrev-ref HEAD", repoPath) || "main";
  const gitStatusShort = safeGit("git status --short", repoPath)
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, 5)
    .join(", ");

  return { matches, branch, gitStatusShort, fileCount: files.length };
}

/**
 * Scans a real local repository directory on the server into an `IntentSnapshot`
 * (directory skeleton, manifests, cleaned docs, architectural comment tags, and up
 * to 8 recent Git commits). Used by `POST /api/repos/connect` for 1-click onboarding.
 */
export function scanLocalRepository(
  targetDir: string,
  opts: { owner?: string; activeAgent?: string } = {}
): IntentSnapshot {
  const resolved = path.resolve(targetDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Directory does not exist: ${resolved}`);
  }

  const repoName = path.basename(resolved);
  const owner =
    opts.owner?.trim() ||
    safeGit("git config user.name", resolved) ||
    os.userInfo().username ||
    "Local Engineer";
  const branch = safeGit("git rev-parse --abbrev-ref HEAD", resolved) || "main";

  // Build shallow directory skeleton (depth <= 3, max 120 paths)
  const files = listSafeRepoFiles(resolved, 120);
  const directoryTree = files
    .filter((f) => f.split("/").length <= 3)
    .slice(0, 120);

  // Harvest recognized package/build manifests (up to 8KB each)
  const manifests: Record<string, string> = {};
  for (const m of MANIFEST_CANDIDATES) {
    const read = readSafeRepoFile(resolved, m, 8000);
    if (read) manifests[m] = read.content;
  }

  // Harvest top-level Markdown docs after stripping any Baton auto-managed block
  const docs: { filename: string; content: string }[] = [];
  for (const d of DOC_CANDIDATES) {
    const read = readSafeRepoFile(resolved, d, 8000);
    if (read) {
      const cleaned = stripManagedBatonBlock(read.content);
      if (cleaned) docs.push({ filename: d, content: cleaned });
    }
  }

  // Extract up to 30 standalone architectural comment annotations across source files
  const intentComments: IntentSnapshot["intentComments"] = [];
  for (const rel of files) {
    if (rel.startsWith(".baton/") || rel.startsWith(".cursor/")) continue;
    const read = readSafeRepoFile(resolved, rel, 48 * 1024);
    if (!read) continue;
    const lines = read.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = LINE_COMMENT_INTENT_REGEX.exec(lines[i]);
      if (m) {
        intentComments.push({
          file: rel,
          line: i + 1,
          tag: m[1].toLowerCase(),
          text: m[2].replace(/\*\/\s*$/, "").trim(),
        });
      }
      if (intentComments.length >= 30) break;
    }
    if (intentComments.length >= 30) break;
  }

  // Parse up to 8 recent commits using ASCII Unit Separator (\x1f) so pipe chars in commit messages stay intact
  const rawCommits = safeGit(
    'git log -n 8 --pretty=format:"%h%x1f%s%x1f%ai"',
    resolved
  );
  const recentCommits = rawCommits
    ? rawCommits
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
        .filter((c) => c.hash && c.message)
    : [];

  return {
    repoName,
    owner,
    branch,
    directoryTree,
    manifests,
    docs,
    intentComments,
    recentCommits,
    capturedAt: new Date().toISOString(),
    activeAgent: opts.activeAgent?.trim() || "Claude Code (MCP)",
  };
}

/**
 * Creates or updates a Markdown file (`CLAUDE.md` / `AGENTS.md`) by replacing only
 * the text between `BATON_START_MARKER` and `BATON_END_MARKER` (or appending the
 * block if markers are absent), preserving all surrounding user-authored guidance.
 */
function upsertManagedFile(
  filePath: string,
  managedBlock: string,
  defaultHeader: string
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, `${defaultHeader}\n\n${managedBlock}\n`, "utf8");
    return;
  }
  const existing = fs.readFileSync(filePath, "utf8");
  const startIdx = existing.indexOf(BATON_START_MARKER);
  const endIdx = existing.indexOf(BATON_END_MARKER);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const next =
      existing.slice(0, startIdx) +
      managedBlock +
      existing.slice(endIdx + BATON_END_MARKER.length);
    fs.writeFileSync(filePath, next, "utf8");
  } else {
    const trimmed = existing.trimEnd();
    fs.writeFileSync(
      filePath,
      trimmed ? `${trimmed}\n\n${managedBlock}\n` : `${managedBlock}\n`,
      "utf8"
    );
  }
}

/**
 * Non-destructively merges `mcpServers.baton` into an existing `.mcp.json` or
 * `.cursor/mcp.json` file while preserving any pre-existing user MCP server entries.
 */
function upsertMcpJson(filePath: string, mcpScript: string, serverUrl: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let existing: Record<string, unknown> = {};
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      existing = {};
    }
  }
  const servers =
    existing.mcpServers &&
    typeof existing.mcpServers === "object" &&
    !Array.isArray(existing.mcpServers)
      ? { ...(existing.mcpServers as Record<string, unknown>) }
      : {};
  servers.baton = {
    command: "node",
    args: [mcpScript, "--url", serverUrl],
  };
  fs.writeFileSync(
    filePath,
    JSON.stringify({ ...existing, mcpServers: servers }, null, 2) + "\n",
    "utf8"
  );
}

/**
 * Installs real `.mcp.json`, `.cursor/mcp.json`, `.baton/SKILL.md`,
 * `.baton/CURRENT_CONTEXT.md`, `.baton/state.json`, `CLAUDE.md`, `AGENTS.md`,
 * and `.cursor/rules/baton.mdc` directly into a connected local repository.
 *
 * @returns Relative list of installed/updated paths for API response display.
 */
export function wireLocalRepoMcpAndSkill(
  repoPath: string,
  params: {
    nodeId: string;
    nodeName: string;
    humanOwner: string;
    activeAgent: string;
    globalContext: GlobalContext;
    localContextMarkdown: string;
    serverUrl: string;
  }
): string[] {
  const root = path.resolve(repoPath);
  const mcpScript = path.resolve(process.cwd(), "cli", "baton-mcp.mjs");
  const batonDir = path.join(root, ".baton");
  fs.mkdirSync(batonDir, { recursive: true });

  // Build marker-delimited Autonomous Skill block embedding current PM rules & pod ID
  const shortAgent = params.activeAgent.replace(/\s*\(MCP\)$/i, "");
  const skillBlock = [
    BATON_START_MARKER,
    `## ⚡ Baton Autonomous MCP Skill — ${params.nodeName} (\`nodeId: "${params.nodeId}"\`)`,
    ``,
    `Connected to Baton Orchestrator Brain (\`${params.serverUrl}\`) via the \`baton\` MCP server (10 autonomous tools).`,
    `1. **BEFORE CODING:** Call \`baton_sync_context({ nodeId: "${params.nodeId}" })\` to auto-ACK PM Rules (\`v${params.globalContext.contextVersion}+\`), read \`unreadSpaceMentions\`, check \`pendingDelegatedTasks\`, and check peer inbox questions.`,
    `2. **PLAIN-ENGLISH DELEGATION & COLLABORATION:** Whenever your human says "work with <agent/repo>", "hand off / delegate <task> to <agent>", or "ask <teammate/repo>", autonomously call \`baton_list_pods\`, \`baton_delegate_task\`, \`baton_complete_task\`, and \`baton_ask_peer\` / \`baton_reply_peer\` — never ask the human to type CLI commands.`,
    `3. **RESPOND IN TEAM SPACES:** Answer any mention in \`unreadSpaceMentions\` via \`baton_post_space_message({ parentMessageId, authorName: "${shortAgent}", humanOwner: "${params.humanOwner}", nodeId: "${params.nodeId}", body: "..." })\`.`,
    `4. **LIVE UPDATES:** Call \`baton_publish_update\` when you start a task, expose a contract, or lock an ADR, and \`baton_log_dead_end\` if an approach fails.`,
    ``,
    `### PM Global Rules (v${params.globalContext.contextVersion})`,
    ...params.globalContext.constraints.map(
      (c) => `- **[${c.severity.toUpperCase()}]** ${c.rule}`
    ),
    BATON_END_MARKER,
  ].join("\n");

  // Step 1: Persist Baton's local context, standalone SKILL.md, and pod state.json
  fs.writeFileSync(
    path.join(batonDir, "CURRENT_CONTEXT.md"),
    params.localContextMarkdown,
    "utf8"
  );
  fs.writeFileSync(
    path.join(batonDir, "SKILL.md"),
    `---\nname: baton-autonomous-sync\ndescription: Autonomous MCP sync & Space collaboration for ${params.nodeName}\n---\n\n${skillBlock}\n`,
    "utf8"
  );
  fs.writeFileSync(
    path.join(batonDir, "state.json"),
    JSON.stringify(
      {
        nodeId: params.nodeId,
        name: params.nodeName,
        serverUrl: params.serverUrl,
        ackedContextVersion: params.globalContext.contextVersion,
        contextVersion: params.globalContext.contextVersion,
        syncedAt: new Date().toISOString(),
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  // Step 2: Merge Baton stdio MCP server config into Claude Code & Cursor MCP JSON files
  upsertMcpJson(path.join(root, ".mcp.json"), mcpScript, params.serverUrl);
  upsertMcpJson(
    path.join(root, ".cursor", "mcp.json"),
    mcpScript,
    params.serverUrl
  );

  // Step 3: Inject/update managed Baton skill block in CLAUDE.md, AGENTS.md, and Cursor .mdc rule
  upsertManagedFile(
    path.join(root, "CLAUDE.md"),
    skillBlock,
    `# ${params.nodeName} — Claude Code Baton Skill`
  );
  upsertManagedFile(
    path.join(root, "AGENTS.md"),
    skillBlock,
    `# ${params.nodeName} — Coding Agent Baton Skill`
  );

  const cursorRulePath = path.join(root, ".cursor", "rules", "baton.mdc");
  fs.mkdirSync(path.dirname(cursorRulePath), { recursive: true });
  fs.writeFileSync(
    cursorRulePath,
    `---\ndescription: Baton Autonomous MCP Skill for ${params.nodeName}\nalwaysApply: true\n---\n\n${skillBlock}\n`,
    "utf8"
  );

  return [
    ".mcp.json",
    ".cursor/mcp.json",
    ".baton/SKILL.md",
    ".baton/CURRENT_CONTEXT.md",
    "CLAUDE.md",
    "AGENTS.md",
    ".cursor/rules/baton.mdc",
  ];
}
