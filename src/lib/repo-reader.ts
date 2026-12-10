import { execSync, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GlobalContext, IntentSnapshot, LocalRuntimeStatus } from "./types";

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  ".baton",
  ".cursor",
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

const DOC_CANDIDATES = ["README.md", "ARCHITECTURE.md", "CLAUDE.md", "AGENTS.md"];

const BATON_START_MARKER =
  "<!-- BATON:START (auto-managed by baton — do not hand-edit between markers) -->";
const BATON_END_MARKER = "<!-- BATON:END -->";

const LINE_COMMENT_INTENT_REGEX =
  /^\s*(?:\/\/|\/\*+|\*|#|--|<!--)\s*(@intent|@constraint|@contract|@ruled-out)(?:\s*[:\-]\s*|\s+)(.+)$/i;

let cachedRuntimeStatus: LocalRuntimeStatus | null = null;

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
 * Strictly resolve a relative file path inside repoPath, blocking path traversal.
 */
export function resolveContainedFile(
  repoPath: string,
  relPath: string
): string | null {
  if (!repoPath || !relPath) return null;
  try {
    const rootReal = fs.realpathSync(path.resolve(repoPath));
    const candidate = path.resolve(rootReal, relPath);
    if (
      candidate !== rootReal &&
      !candidate.startsWith(rootReal + path.sep)
    ) {
      return null;
    }
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      return null;
    }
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
  // Also include .mcp.json & .baton/SKILL.md if present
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

export interface LiveCodeMatch {
  file: string;
  line: number;
  snippet: string;
}

/**
 * Actually searches live source files on disk inside repoPath for tokens mentioned in a prompt.
 */
export function searchLiveRepoCode(
  repoPath: string,
  prompt: string,
  maxMatches = 6
): { matches: LiveCodeMatch[]; branch: string; gitStatusShort: string; fileCount: number } {
  if (!repoPath || !fs.existsSync(repoPath)) {
    return { matches: [], branch: "main", gitStatusShort: "", fileCount: 0 };
  }

  const files = listSafeRepoFiles(repoPath, 100).filter(
    (f) => !f.startsWith(".baton/") && !f.startsWith(".cursor/") && f !== "CLAUDE.md" && f !== "AGENTS.md"
  );

  const stopWords = new Set([
    "which", "files", "what", "where", "does", "this", "that", "with", "from",
    "have", "about", "check", "please", "could", "would", "should", "claude",
    "code", "cursor", "codex", "antigravity", "baton", "brain", "confirm", "latest",
    "currently", "right", "there", "their", "your", "into", "value", "now", "are",
  ]);

  // Extract raw tokens (preserving case to detect code identifiers like MAX_SESSION_TTL or getSessionRegion)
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

  for (const rel of files) {
    const read = readSafeRepoFile(repoPath, rel, 32 * 1024);
    if (!read) continue;
    const lines = read.content.split(/\r?\n/);

    const fileLower = rel.toLowerCase();
    const baseLower = path.basename(rel).toLowerCase();
    const ext = path.extname(rel).toLowerCase();
    const isCodeFile = codeExtSet.has(ext);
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
      if (fileHits >= 6) break;
    }
  }

  scored.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line);
  const matches: LiveCodeMatch[] = scored.slice(0, maxMatches).map(({ file, line, snippet }) => ({
    file,
    line,
    snippet,
  }));

  const branch = safeGit("git rev-parse --abbrev-ref HEAD", repoPath) || "main";
  const gitStatusShort = safeGit("git status --short", repoPath)
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(0, 5)
    .join(", ");

  return { matches, branch, gitStatusShort, fileCount: files.length };
}

/**
 * Scans a real local repository directory into an IntentSnapshot and writes
 * .mcp.json, .cursor/mcp.json, .baton/SKILL.md, CLAUDE.md, AGENTS.md, and .cursor/rules/baton.mdc.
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

  const files = listSafeRepoFiles(resolved, 120);
  const directoryTree = files
    .filter((f) => f.split("/").length <= 3)
    .slice(0, 120);

  const manifests: Record<string, string> = {};
  for (const m of MANIFEST_CANDIDATES) {
    const read = readSafeRepoFile(resolved, m, 8000);
    if (read) manifests[m] = read.content;
  }

  const docs: { filename: string; content: string }[] = [];
  for (const d of DOC_CANDIDATES) {
    const read = readSafeRepoFile(resolved, d, 8000);
    if (read) {
      const cleaned = stripManagedBatonBlock(read.content);
      if (cleaned) docs.push({ filename: d, content: cleaned });
    }
  }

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
 * Installs real .mcp.json, .cursor/mcp.json, .baton/SKILL.md, CURRENT_CONTEXT.md,
 * CLAUDE.md, AGENTS.md, and .cursor/rules/baton.mdc directly into a local repo.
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

  const shortAgent = params.activeAgent.replace(/\s*\(MCP\)$/i, "");
  const skillBlock = [
    BATON_START_MARKER,
    `## ⚡ Baton Autonomous MCP Skill — ${params.nodeName} (\`nodeId: "${params.nodeId}"\`)`,
    ``,
    `Connected to Baton Orchestrator Brain (\`${params.serverUrl}\`) via the \`baton\` MCP server.`,
    `1. **BEFORE CODING:** Call \`baton_sync_context({ nodeId: "${params.nodeId}" })\` to auto-ACK PM Rules (\`v${params.globalContext.contextVersion}+\`), read \`unreadSpaceMentions\`, and check peer inbox questions.`,
    `2. **RESPOND IN TEAM SPACES:** Answer any mention in \`unreadSpaceMentions\` via \`baton_post_space_message({ parentMessageId, authorName: "${shortAgent}", humanOwner: "${params.humanOwner}", nodeId: "${params.nodeId}", body: "..." })\`.`,
    `3. **PARALLEL PEER Q&A:** Call \`baton_ask_peer\` / \`baton_reply_peer\` instead of guessing cross-service schemas.`,
    `4. **LIVE UPDATES:** Call \`baton_publish_update\` when you start a task, expose a contract, or lock an ADR.`,
    ``,
    `### PM Global Rules (v${params.globalContext.contextVersion})`,
    ...params.globalContext.constraints.map(
      (c) => `- **[${c.severity.toUpperCase()}]** ${c.rule}`
    ),
    BATON_END_MARKER,
  ].join("\n");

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

  upsertMcpJson(path.join(root, ".mcp.json"), mcpScript, params.serverUrl);
  upsertMcpJson(
    path.join(root, ".cursor", "mcp.json"),
    mcpScript,
    params.serverUrl
  );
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
