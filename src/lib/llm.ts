import fs from "node:fs";
import path from "node:path";
import { detectLlmStatus } from "./db";
import type {
  ADR,
  BlastRadiusItem,
  DomainNode,
  ExecutionMode,
  GlobalConstraint,
  GlobalContext,
  HandoffPackage,
  IntentSnapshot,
  OnboardSynthesisResult,
  RuledOutItem,
} from "./types";

interface RecordedRunFile {
  metadata: {
    schemaVersion: string;
    capturedAt: string;
    provider: string;
    model: string;
  };
  blastRadiusScenarios: {
    id: string;
    traceId: string;
    simulatedLatencyMs: number;
    keywords: string[];
    affected: BlastRadiusItem[];
  }[];
  handoffTraces: Record<
    string,
    {
      traceId: string;
      simulatedLatencyMs: number;
      humanBrief: HandoffPackage["humanBrief"];
      agentPayload: Omit<HandoffPackage["agentPayload"], "systemPromptMarkdown">;
    }
  >;
}

const LIVE_FETCH_TIMEOUT_MS = 30_000;
let cachedRecordedRun: RecordedRunFile | null = null;

function loadRecordedRun(): RecordedRunFile {
  if (cachedRecordedRun) return cachedRecordedRun;
  const filePath = path.join(process.cwd(), "data", "recorded-run.json");
  const raw = fs.readFileSync(filePath, "utf8");
  cachedRecordedRun = JSON.parse(raw) as RecordedRunFile;
  return cachedRecordedRun;
}

async function simulateReplayLatency(ms: number): Promise<void> {
  if (process.env.BATON_FAST_REPLAY === "1") return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function asStringArray(val: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(val)) return fallback;
  return val
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((s) => s.trim());
}

/**
 * Extracts a balanced JSON object/array from an LLM response even when wrapped in
 * markdown code fences or followed by trailing prose.
 */
export function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1]?.trim() || trimmed;

  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    // Fall through to balanced delimiter scan
  }

  let searchFrom = 0;
  while (searchFrom < candidate.length) {
    const start = candidate.indexOf("{", searchFrom);
    if (start === -1) break;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;

    for (let i = start; i < candidate.length; i++) {
      const ch = candidate[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }

    if (end !== -1) {
      const slice = candidate.slice(start, end + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        // Invalid brace block in leading prose (e.g. "Step {1}: {...}") — advance and retry
      }
    }
    searchFrom = start + 1;
  }

  throw new Error("Model response contained an incomplete or malformed JSON object.");
}

async function callLiveLlmJson<T>(
  systemPrompt: string,
  userPrompt: string
): Promise<{ data: T; providerLabel: string }> {
  // @constraint: Enforce strict Structured JSON Outputs across OpenAI, Gemini, and Anthropic; never silently fake live mode when API keys are absent.
  // @contract: All AI pipelines support dual LIVE API and RECORDED REAL RUN execution with explicit provenance labels.
  const status = detectLlmStatus();
  if (!status.configured || !status.provider || !status.model) {
    throw new Error(
      "LIVE_API_NOT_CONFIGURED: No LLM API key found on server. Set OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in .env.local, or switch the top bar toggle to RECORDED REAL RUN."
    );
  }

  const signal = AbortSignal.timeout(LIVE_FETCH_TIMEOUT_MS);

  if (status.provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: status.model,
        response_format: { type: "json_object" },
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 240)}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new Error("OpenAI returned empty content.");
    return {
      data: JSON.parse(extractJsonObject(content)) as T,
      providerLabel: `LIVE API • openai/${status.model}`,
    };
  }

  if (status.provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      status.model
    )}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY || "")}`;

    const res = await fetch(url, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 240)}`);
    }
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const content = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!content) throw new Error("Gemini returned empty content.");
    return {
      data: JSON.parse(extractJsonObject(content)) as T,
      providerLabel: `LIVE API • gemini/${status.model}`,
    };
  }

  // Anthropic
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY || "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: status.model,
      max_tokens: 4096,
      temperature: 0.2,
      system: `${systemPrompt}\n\nCRITICAL: Respond with a single valid JSON object only. No prose or markdown outside the JSON.`,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const json = (await res.json()) as {
    content?: { type: string; text?: string }[];
  };
  const content = json.content?.find((b) => b.type === "text")?.text;
  if (!content) throw new Error("Anthropic returned empty content.");
  return {
    data: JSON.parse(extractJsonObject(content)) as T,
    providerLabel: `LIVE API • anthropic/${status.model}`,
  };
}

export function buildLocalContextMarkdown(
  node: DomainNode,
  globalContext: GlobalContext,
  neighbors: DomainNode[]
): string {
  const conflicts = node.adrs.filter((a) => a.status === "conflicted");
  const activeAdrs = node.adrs.filter((a) => a.status === "active");

  const lines: string[] = [
    `<!-- AUTO-GENERATED BY BATON ORCHESTRATOR BRAIN — DO NOT HAND-EDIT -->`,
    `# Baton Live Context: ${node.name}`,
    ``,
    `- **Workspace:** ${globalContext.projectName} (Context \`v${globalContext.contextVersion}\`)`,
    `- **Node ID:** \`${node.id}\` | **Status:** \`${node.status.toUpperCase()}\` | **Data Source:** \`${node.dataSource}\``,
    `- **Human Owner:** ${node.humanOwner} | **Active Agent:** ${node.activeAgent}`,
    `- **Last Synced:** ${node.updatedAt}`,
    ``,
    `## Global Goal`,
    `> ${globalContext.globalGoal}`,
    ``,
    `## Non-Negotiable Global Constraints`,
    ...globalContext.constraints.map(
      (c) => `- **[${c.severity.toUpperCase()}]** ${c.rule}`
    ),
    ``,
  ];

  if (conflicts.length > 0) {
    const isPaused = node.status === "paused";
    lines.push(
      isPaused
        ? `## ⚠️ ACTIVE CONFLICTS — AGENT AUTO-PAUSED`
        : `## ⚠️ ADVISORY CONFLICTS — REVIEW RECOMMENDED`
    );
    lines.push(
      isPaused
        ? `> **STOP:** Do not implement features that depend on conflicted ADRs below until a human approves re-alignment in the Baton dashboard.`
        : `> **NOTICE:** Soft constraint conflicts detected below. Coordinate with the Human Owner before merging contract changes.`
    );
    lines.push(``);
    for (const c of conflicts) {
      lines.push(`- **${c.title} (v${c.version})**`);
      if (c.conflictReason) lines.push(`  - *Why it broke:* ${c.conflictReason}`);
      if (c.proposedResolution)
        lines.push(`  - *Proposed Re-alignment:* ${c.proposedResolution}`);
    }
    lines.push(``);
  }

  lines.push(`## Active Living ADRs for ${node.name}`);
  if (activeAdrs.length === 0) {
    lines.push(`- No active ADRs yet.`);
  } else {
    for (const adr of activeAdrs) {
      lines.push(`- **${adr.title} (v${adr.version})**: ${adr.decision}`);
    }
  }
  lines.push(``);

  lines.push(`## DO NOT REPEAT (Ruled-Out Dead Ends)`);
  if (node.ruledOut.length === 0) {
    lines.push(
      `- None recorded yet. Annotate rejected approaches with \`@ruled-out:\` in source comments.`
    );
  } else {
    for (const ro of node.ruledOut) {
      lines.push(
        `- **Rejected:** ${ro.approach} — *Reason:* ${ro.reasonRejected} (${ro.author})`
      );
    }
  }
  lines.push(``);

  lines.push(`## Connected Service Contracts`);
  if (neighbors.length === 0) {
    lines.push(`- No direct service dependencies registered yet.`);
  } else {
    for (const n of neighbors) {
      lines.push(
        `- **${n.name}** (\`${n.id}\`, status: \`${n.status.toUpperCase()}\`, owner: ${n.humanOwner}): ${n.summary}`
      );
    }
  }
  lines.push(``);

  lines.push(`## Owned File Boundaries`);
  for (const f of node.ownedFiles) {
    lines.push(`- \`${f}\``);
  }
  lines.push(``);

  return lines.join("\n");
}

function formatAgentSystemPromptMarkdown(
  node: DomainNode,
  globalContext: GlobalContext,
  payload: Omit<HandoffPackage["agentPayload"], "systemPromptMarkdown">,
  neighbors: DomainNode[],
  activeBlockers: string[]
): string {
  const sections: string[] = [
    `# BATON AGENT CONTEXT PAYLOAD — ${node.name.toUpperCase()}`,
    `> Context Version: \`v${globalContext.contextVersion}\` | Node Status: \`${node.status.toUpperCase()}\` | Human Owner: ${node.humanOwner}`,
    ``,
    `## 1. MISSION & BOUNDARY`,
    `- **Global Goal:** ${globalContext.globalGoal}`,
    `- **Service Summary:** ${node.summary}`,
    `- **Owned File Globs (modify ONLY within these boundaries):**`,
    ...payload.ownedFileGlobs.map((g) => `  - \`${g}\``),
    ``,
    `## 2. MANDATORY CONSTRAINTS (HARD GUARDRAILS)`,
    ...payload.activeConstraints.map((c) => `- ${c}`),
    ``,
  ];

  let sectionNum = 3;
  if (activeBlockers.length > 0) {
    sections.push(
      `## ${sectionNum++}. ACTIVE CONFLICTS / BLOCKERS (${
        node.status === "paused" ? "HALT IF UNRESOLVED" : "REVIEW REQUIRED"
      })`
    );
    sections.push(...activeBlockers.map((b) => `- ⚠️ ${b}`));
    sections.push(``);
  }

  sections.push(`## ${sectionNum++}. DO NOT REPEAT — RULED-OUT DEAD ENDS`);
  if (payload.forbiddenApproaches.length === 0) {
    sections.push(`- None recorded.`);
  } else {
    sections.push(...payload.forbiddenApproaches.map((f) => `- ❌ ${f}`));
  }
  sections.push(``);

  if (neighbors.length > 0) {
    sections.push(`## ${sectionNum++}. ADJACENT SERVICE CONTRACTS`);
    sections.push(
      ...neighbors.map(
        (n) => `- **${n.name}** (\`${n.status.toUpperCase()}\`): ${n.summary}`
      )
    );
    sections.push(``);
  }

  sections.push(`## ${sectionNum}. IMMEDIATE NEXT TASK`);
  sections.push(payload.nextActionTask);

  return sections.join("\n");
}

function titleCaseRepoName(repoName: string): string {
  return repoName
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function detectTechStackSummary(snapshot: IntentSnapshot): string {
  const pkgRaw = snapshot.manifests["package.json"];
  if (pkgRaw) {
    try {
      const pkg = JSON.parse(pkgRaw) as {
        description?: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      if (pkg.description && pkg.description.trim().length > 10) {
        return pkg.description.trim();
      }
      const deps = Object.keys({
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
      });
      const notable = deps.slice(0, 4).join(", ");
      if (notable) {
        return `Node/TypeScript service built with ${notable}, tracked on branch '${snapshot.branch}'.`;
      }
    } catch {
      // ignore malformed package.json
    }
  }
  if (snapshot.manifests["pyproject.toml"]) {
    return `Python service defined via pyproject.toml on branch '${snapshot.branch}'.`;
  }
  if (snapshot.manifests["go.mod"]) {
    return `Go microservice defined via go.mod on branch '${snapshot.branch}'.`;
  }
  if (snapshot.manifests["platformio.ini"]) {
    return `Embedded firmware repository configured via platformio.ini on branch '${snapshot.branch}'.`;
  }
  const readme = snapshot.docs.find((d) =>
    d.filename.toLowerCase().includes("readme")
  );
  if (readme) {
    const firstSentence = readme.content
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.length > 20 && !l.startsWith("#") && !l.startsWith("!["));
    if (firstSentence) {
      return firstSentence.slice(0, 180);
    }
  }
  return `Repository '${snapshot.repoName}' onboarded from branch '${snapshot.branch}' with ${snapshot.directoryTree.length} indexed paths.`;
}

function evaluateConstraintConflictHeuristic(
  constraint: GlobalConstraint,
  textBlob: string
): { matches: boolean; reason: string; proposal: string } {
  const ruleLower = constraint.rule.toLowerCase();
  const blobLower = textBlob.toLowerCase();

  if (
    /\beu\b|\bgdpr\b|\bresidency\b|\bpii\b/.test(ruleLower) &&
    /\bus-east-?1?\b|\bpii\b|\bclickhouse\b|\buser_email\b|\bclient_ip\b|\bip audit\b/.test(
      blobLower
    )
  ) {
    return {
      matches: true,
      reason: `Repository intent references cross-region/US-East PII or session data that conflicts with: "${constraint.rule}"`,
      proposal:
        "Isolate EU subject persistence and session telemetry to eu-central-1 and replace raw PII keys with pseudonymous regional routing tokens.",
    };
  }

  if (
    /\bopaque\b|\brevocable\b|\bjwt\b/.test(ruleLower) &&
    /\bjwt\b|\bjwks\b|\brs256\b/.test(blobLower)
  ) {
    return {
      matches: true,
      reason: `Service relies on stateless JWT validation/issuance which conflicts with: "${constraint.rule}"`,
      proposal:
        "Migrate token issuance and edge verification to opaque session tokens backed by low-latency regional revocation store.",
    };
  }

  if (
    /\b150ms\b|\blatency\b|\bhot path\b/.test(ruleLower) &&
    /\bsynchronous\b|\b235ms\b|\bcold archive\b|\bs3 object lock\b/.test(
      blobLower
    )
  ) {
    return {
      matches: true,
      reason: `Synchronous blocking I/O on the request path violates: "${constraint.rule}"`,
      proposal:
        "Move non-essential enrichment and cold archive writes onto an asynchronous transactional outbox worker off the synchronous request path.",
    };
  }

  if (
    /\bpci\b|\bvault\b|\bpan\b/.test(ruleLower) &&
    /\bbilling\b|\bcard\b|\bbin\b|\bwebhook\b/.test(blobLower)
  ) {
    return {
      matches: true,
      reason: `Service caches or persists unredacted billing/card metadata outside the Payment Vault, violating: "${constraint.rule}"`,
      proposal:
        "Replace raw billing/BIN fields with opaque Payment Vault token references and route raw webhooks through Vault redaction ingress.",
    };
  }

  // Generic whole-word overlap check for custom user-typed requirements
  const stopWords = new Set([
    "must",
    "should",
    "with",
    "from",
    "that",
    "this",
    "into",
    "across",
    "within",
    "every",
    "under",
    "over",
    "strict",
    "zero",
    "remain",
    "require",
    "enforce",
    "mandate",
    "services",
    "service",
    "global",
    "system",
    "prefer",
  ]);
  const tokens = ruleLower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));

  const matchedTokens = tokens.filter((t) =>
    new RegExp(`\\b${escapeRegExp(t)}\\b`, "i").test(blobLower)
  );
  if (matchedTokens.length >= 2) {
    return {
      matches: true,
      reason: `Active ADR references [${matchedTokens.slice(0, 3).join(", ")}], which directly intersects newly injected constraint: "${constraint.rule}".`,
      proposal: `Update affected ADR implementation and interface contracts to comply with "${constraint.rule}" and verify regression boundaries before resuming work.`,
    };
  }

  return { matches: false, reason: "", proposal: "" };
}

function dedupeConstraints(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const normalized = raw
      .replace(/^\[(HARD|SOFT)\]\s*/i, "")
      .trim()
      .toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(raw.trim());
  }
  return out;
}

export async function synthesizeOnboardSnapshot(
  snapshot: IntentSnapshot,
  globalContext: GlobalContext,
  existingNodes: DomainNode[],
  mode: ExecutionMode
): Promise<{
  result: OnboardSynthesisResult;
  replayed: boolean;
  traceLabel: string;
}> {
  if (mode === "live") {
    const systemPrompt = `You are the Baton Orchestrator Brain. Given a repository IntentSnapshot, GlobalContext, and existing DomainNodes, synthesize a concise architectural DomainNode in strict JSON matching:
{
  "name": "Human readable service name",
  "summary": "1 crisp sentence describing architectural intent",
  "ownedFiles": ["glob or path strings (3-6 items)"],
  "dependencies": ["array of matching existing node IDs only"],
  "inferredADRs": [
    {
      "title": "ADR Title",
      "decision": "Concrete architectural decision",
      "rationale": "Why this choice was made",
      "constraints": ["guardrails"],
      "status": "active",
      "version": 1
    }
  ],
  "inferredRuledOut": [
    {
      "approach": "Rejected approach",
      "reasonRejected": "Why rejected",
      "author": "Author or repo owner"
    }
  ],
  "detectedConflicts": [
    {
      "adrTitle": "Exact title of conflicting ADR from inferredADRs (ONLY for HARD GlobalConstraints; leave empty for soft constraints)",
      "conflictReason": "Why it conflicts with a HARD GlobalConstraint",
      "proposedResolution": "Concrete architectural re-alignment"
    }
  ]
}`;

    const userPrompt = JSON.stringify(
      {
        globalContext,
        existingNodes: existingNodes.map((n) => ({
          id: n.id,
          name: n.name,
          summary: n.summary,
        })),
        snapshot,
      },
      null,
      2
    );

    const { data, providerLabel } = await callLiveLlmJson<
      Record<string, unknown>
    >(systemPrompt, userPrompt);

    const existingIds = new Set(existingNodes.map((n) => n.id));
    const safeDeps = asStringArray(data.dependencies).filter((id) =>
      existingIds.has(id)
    );
    const safeOwnedFiles = asStringArray(data.ownedFiles);

    const rawAdrs = Array.isArray(data.inferredADRs) ? data.inferredADRs : [];
    const safeAdrs: Omit<ADR, "id">[] = rawAdrs
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((a, idx) => ({
        title:
          typeof a.title === "string" && a.title.trim()
            ? a.title.trim()
            : `Inferred ADR #${idx + 1}`,
        decision:
          typeof a.decision === "string" && a.decision.trim()
            ? a.decision.trim()
            : detectTechStackSummary(snapshot),
        rationale:
          typeof a.rationale === "string" && a.rationale.trim()
            ? a.rationale.trim()
            : "Synthesized by Live LLM from repository IntentSnapshot.",
        constraints: asStringArray(a.constraints),
        status: "active" as const,
        version: typeof a.version === "number" && a.version >= 1 ? a.version : 1,
      }));

    const rawRuledOut = Array.isArray(data.inferredRuledOut)
      ? data.inferredRuledOut
      : [];
    const safeRuledOut: Omit<RuledOutItem, "id">[] = rawRuledOut
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .filter((r) => typeof r.approach === "string" && r.approach.trim())
      .map((r) => ({
        approach: String(r.approach).trim(),
        reasonRejected:
          typeof r.reasonRejected === "string" && r.reasonRejected.trim()
            ? r.reasonRejected.trim()
            : "Ruled out during repository analysis.",
        author:
          typeof r.author === "string" && r.author.trim()
            ? r.author.trim()
            : snapshot.owner,
      }));

    const rawConflicts = Array.isArray(data.detectedConflicts)
      ? data.detectedConflicts
      : [];
    const safeConflicts = rawConflicts
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .filter(
        (c) =>
          typeof c.adrTitle === "string" &&
          c.adrTitle.trim() &&
          typeof c.conflictReason === "string" &&
          c.conflictReason.trim()
      )
      .map((c) => ({
        adrTitle: String(c.adrTitle).trim(),
        conflictReason: String(c.conflictReason).trim(),
        proposedResolution:
          typeof c.proposedResolution === "string" && c.proposedResolution.trim()
            ? c.proposedResolution.trim()
            : "Amend the conflicting ADR to comply with active global constraints.",
      }));

    const result: OnboardSynthesisResult = {
      name:
        typeof data.name === "string" && data.name.trim()
          ? data.name.trim()
          : titleCaseRepoName(snapshot.repoName),
      summary:
        typeof data.summary === "string" && data.summary.trim()
          ? data.summary.trim()
          : detectTechStackSummary(snapshot),
      ownedFiles:
        safeOwnedFiles.length > 0
          ? safeOwnedFiles
          : snapshot.directoryTree.filter((p) => !p.endsWith("/")).slice(0, 6),
      dependencies: safeDeps,
      inferredADRs: safeAdrs,
      inferredRuledOut: safeRuledOut,
      detectedConflicts: safeConflicts,
      localContextMarkdown: "",
    };

    return { result, replayed: false, traceLabel: providerLabel };
  }

  // Offline / Replay mode — local deterministic synthesis over the REAL IntentSnapshot
  await simulateReplayLatency(420);

  const name = titleCaseRepoName(snapshot.repoName);
  const summary = detectTechStackSummary(snapshot);

  const inferredADRs: Omit<ADR, "id">[] = [];
  const inferredRuledOut: Omit<RuledOutItem, "id">[] = [];
  const seenTitles = new Set<string>();

  for (const comment of snapshot.intentComments) {
    const tagLower = comment.tag.toLowerCase();
    if (tagLower.includes("ruled-out")) {
      inferredRuledOut.push({
        approach: comment.text,
        reasonRejected: `Annotated @ruled-out in ${comment.file}:${comment.line}`,
        author: snapshot.owner,
        createdAt: snapshot.capturedAt,
      });
    } else {
      const baseTitle = `${comment.tag.replace("@", "").toUpperCase()} — ${path.basename(comment.file)}`;
      const uniqueTitle = seenTitles.has(baseTitle.toLowerCase())
        ? `${baseTitle}:${comment.line}`
        : baseTitle;
      seenTitles.add(uniqueTitle.toLowerCase());

      inferredADRs.push({
        title: uniqueTitle,
        decision: comment.text,
        rationale: `Extracted directly from ${comment.file}:${comment.line} on branch '${snapshot.branch}'.`,
        constraints: [`Source annotation: ${comment.file}:${comment.line}`],
        status: "active",
        version: 1,
        updatedAt: snapshot.capturedAt,
      });
    }
  }

  if (inferredADRs.length === 0) {
    const manifestNames = Object.keys(snapshot.manifests);
    const latestCommit = snapshot.recentCommits[0];
    inferredADRs.push({
      title: `Primary Runtime & Module Boundary (${snapshot.repoName})`,
      decision: summary,
      rationale: latestCommit
        ? `Synthesized from ${manifestNames.join(", ") || "repository skeleton"} and recent commit "${latestCommit.message}" (${latestCommit.hash}).`
        : `Synthesized from ${manifestNames.join(", ") || "repository skeleton"} (${snapshot.directoryTree.length} indexed paths).`,
      constraints: [
        `Active branch: ${snapshot.branch}`,
        ...(manifestNames.length > 0
          ? [`Managed manifests: ${manifestNames.join(", ")}`]
          : []),
      ],
      status: "active",
      version: 1,
      updatedAt: snapshot.capturedAt,
    });
  }

  // Cap BEFORE conflict evaluation so conflicts on kept ADRs are never silently dropped
  const keptADRs = inferredADRs.slice(0, 6);
  const keptRuledOut = inferredRuledOut.slice(0, 6);

  // Infer dependencies strictly from manifests and @contract/@intent annotations (NOT raw README prose)
  const structuredCorpus = [
    JSON.stringify(snapshot.manifests),
    snapshot.intentComments
      .filter((c) => c.tag !== "@ruled-out")
      .map((c) => c.text)
      .join("\n"),
  ].join("\n");

  const dependencies: string[] = [];
  for (const existing of existingNodes) {
    const exactIdPattern = new RegExp(`\\b${escapeRegExp(existing.id)}\\b`, "i");
    const exactNamePattern = new RegExp(
      `\\b${escapeRegExp(existing.name)}\\b`,
      "i"
    );
    if (
      exactIdPattern.test(structuredCorpus) ||
      exactNamePattern.test(structuredCorpus)
    ) {
      dependencies.push(existing.id);
    }
  }

  // Check kept ADRs against active non-baseline global constraints
  const detectedConflicts: OnboardSynthesisResult["detectedConflicts"] = [];
  for (const adr of keptADRs) {
    const adrBlob = `${adr.title} ${adr.decision} ${adr.rationale}`;
    for (const constraint of globalContext.constraints) {
      if (constraint.severity !== "hard") continue;
      if (
        constraint.id === "c-idempotency" ||
        constraint.id === "c-contract-boundary"
      ) {
        continue;
      }
      const check = evaluateConstraintConflictHeuristic(constraint, adrBlob);
      if (check.matches) {
        detectedConflicts.push({
          adrTitle: adr.title,
          conflictReason: check.reason,
          proposedResolution: check.proposal,
        });
        break;
      }
    }
  }

  const ownedFiles = snapshot.directoryTree
    .filter(
      (p) =>
        !p.endsWith("/") &&
        !p.startsWith("next-env") &&
        (p.includes("/") ||
          p.endsWith(".ts") ||
          p.endsWith(".tsx") ||
          p.endsWith(".py") ||
          p.endsWith(".go") ||
          p.endsWith(".cpp") ||
          p.endsWith(".h"))
    )
    .slice(0, 6);

  const result: OnboardSynthesisResult = {
    name,
    summary,
    ownedFiles:
      ownedFiles.length > 0
        ? ownedFiles
        : snapshot.directoryTree.filter((p) => !p.endsWith("/")).slice(0, 6),
    dependencies,
    inferredADRs: keptADRs,
    inferredRuledOut: keptRuledOut,
    detectedConflicts,
    localContextMarkdown: "",
  };

  return {
    result,
    replayed: true,
    traceLabel: "[LOCAL DETERMINISTIC SYNTHESIS] (Offline Replay Mode)",
  };
}

export async function compileHandoffPackage(
  node: DomainNode,
  globalContext: GlobalContext,
  neighbors: DomainNode[],
  mode: ExecutionMode
): Promise<HandoffPackage> {
  const conflictedAdrs = node.adrs.filter((a) => a.status === "conflicted");
  const activeAdrs = node.adrs.filter((a) => a.status === "active");
  const hasSupersededAdrs = node.adrs.some((a) => a.status === "superseded");

  if (mode === "live") {
    const systemPrompt = `You are the Baton Dual-Mode Handoff Compiler. Compile the exact live state of a service node into BOTH:
1. A <30-second scannable Human Takeover Brief
2. A strict machine-ready Agent Context Payload with explicit DO NOT REPEAT dead-end guardrails.

Return strict JSON matching:
{
  "humanBrief": {
    "currentGoal": "1 crisp sentence",
    "whatIsLocked": ["2-4 bullet points"],
    "activeBlockers": ["0-3 bullet points; must list any conflicted ADRs"],
    "doNotRepeat": ["explicitly list every ruled-out dead end"],
    "immediateNextStep": "1 concrete, actionable next step"
  },
  "agentPayload": {
    "ownedFileGlobs": ["file paths/globs"],
    "activeConstraints": ["global + local constraints"],
    "forbiddenApproaches": ["ruled-out dead ends"],
    "nextActionTask": "Precise coding instruction for the incoming agent"
  }
}`;

    const userPrompt = JSON.stringify(
      {
        globalContext,
        node,
        neighbors: neighbors.map((n) => ({
          id: n.id,
          name: n.name,
          status: n.status,
          summary: n.summary,
        })),
      },
      null,
      2
    );

    const { data, providerLabel } = await callLiveLlmJson<
      Record<string, unknown>
    >(systemPrompt, userPrompt);

    const rawHuman =
      data.humanBrief && typeof data.humanBrief === "object"
        ? (data.humanBrief as Record<string, unknown>)
        : {};
    const rawAgent =
      data.agentPayload && typeof data.agentPayload === "object"
        ? (data.agentPayload as Record<string, unknown>)
        : {};

    const humanBrief: HandoffPackage["humanBrief"] = {
      currentGoal:
        typeof rawHuman.currentGoal === "string" && rawHuman.currentGoal.trim()
          ? rawHuman.currentGoal.trim()
          : node.summary,
      whatIsLocked: asStringArray(
        rawHuman.whatIsLocked,
        activeAdrs.map((a) => `${a.title} (v${a.version}): ${a.decision}`)
      ),
      activeBlockers: asStringArray(
        rawHuman.activeBlockers,
        conflictedAdrs.map(
          (c) =>
            `${node.status === "paused" ? "PAUSED" : "CONFLICT"} on ${c.title} (v${c.version}): ${c.conflictReason || "Conflicts with global constraint."}`
        )
      ),
      doNotRepeat: asStringArray(
        rawHuman.doNotRepeat,
        node.ruledOut.map(
          (r) => `Do NOT repeat "${r.approach}" — ${r.reasonRejected}`
        )
      ),
      immediateNextStep:
        typeof rawHuman.immediateNextStep === "string" &&
        rawHuman.immediateNextStep.trim()
          ? rawHuman.immediateNextStep.trim()
          : `Continue implementation within ${node.ownedFiles[0] || node.name}.`,
    };

    const agentPayloadCore: Omit<
      HandoffPackage["agentPayload"],
      "systemPromptMarkdown"
    > = {
      ownedFileGlobs: asStringArray(
        rawAgent.ownedFileGlobs,
        node.ownedFiles.length > 0 ? node.ownedFiles : [`${node.id}/**`]
      ),
      activeConstraints: dedupeConstraints(
        asStringArray(
          rawAgent.activeConstraints,
          globalContext.constraints.map(
            (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
          )
        )
      ),
      forbiddenApproaches: asStringArray(
        rawAgent.forbiddenApproaches,
        node.ruledOut.map((r) => `${r.approach} — ${r.reasonRejected}`)
      ),
      nextActionTask:
        typeof rawAgent.nextActionTask === "string" &&
        rawAgent.nextActionTask.trim()
          ? rawAgent.nextActionTask.trim()
          : humanBrief.immediateNextStep,
    };

    const systemPromptMarkdown = formatAgentSystemPromptMarkdown(
      node,
      globalContext,
      agentPayloadCore,
      neighbors,
      humanBrief.activeBlockers
    );

    return {
      nodeId: node.id,
      generatedAt: new Date().toISOString(),
      contextVersion: globalContext.contextVersion,
      executionMode: "live",
      replayed: false,
      traceLabel: providerLabel,
      humanBrief,
      agentPayload: {
        ...agentPayloadCore,
        systemPromptMarkdown,
      },
    };
  }

  // RECORDED REAL RUN mode
  const recorded = loadRecordedRun();
  const trace = recorded.handoffTraces[node.id];
  await simulateReplayLatency(trace?.simulatedLatencyMs || 520);

  const liveBlockers = conflictedAdrs.map(
    (c) =>
      `${node.status === "paused" ? "PAUSED" : "ADVISORY CONFLICT"} on ${c.title} (v${c.version}): ${c.conflictReason || "Conflicts with updated global constraint."}`
  );

  const liveDoNotRepeat = node.ruledOut.map(
    (ro) => `Do NOT repeat "${ro.approach}" — ${ro.reasonRejected}`
  );

  const activeConstraints = dedupeConstraints([
    ...globalContext.constraints.map(
      (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
    ),
    ...activeAdrs.flatMap((a) => a.constraints),
  ]);

  let humanBrief: HandoffPackage["humanBrief"];
  let agentPayloadCore: Omit<
    HandoffPackage["agentPayload"],
    "systemPromptMarkdown"
  >;
  let usedPreCapturedTrace = false;

  // Only replay the static pre-captured trace if the node has NOT diverged via conflicts or ADR reconciliations!
  const matchesBaselineTrace =
    Boolean(trace) &&
    conflictedAdrs.length === 0 &&
    !hasSupersededAdrs &&
    globalContext.contextVersion === 4;

  if (matchesBaselineTrace && trace) {
    usedPreCapturedTrace = true;
    humanBrief = {
      ...trace.humanBrief,
      doNotRepeat:
        liveDoNotRepeat.length > 0 ? liveDoNotRepeat : trace.humanBrief.doNotRepeat,
    };
    agentPayloadCore = {
      ...trace.agentPayload,
      ownedFileGlobs:
        node.ownedFiles.length > 0
          ? node.ownedFiles
          : trace.agentPayload.ownedFileGlobs,
      activeConstraints: dedupeConstraints([
        ...activeConstraints,
        ...trace.agentPayload.activeConstraints,
      ]),
      forbiddenApproaches:
        node.ruledOut.length > 0
          ? node.ruledOut.map((r) => `${r.approach} (${r.reasonRejected})`)
          : trace.agentPayload.forbiddenApproaches,
    };
  } else {
    // Prioritize the most recently promoted / updated active ADR (e.g. when ADR #2+ was reconciled)
    const latestActiveAdr = [...activeAdrs].sort((a, b) => {
      const aRealigned = a.version > 1 ? 1 : 0;
      const bRealigned = b.version > 1 ? 1 : 0;
      if (bRealigned !== aRealigned) return bRealigned - aRealigned;
      return (b.updatedAt || "").localeCompare(a.updatedAt || "");
    })[0];

    humanBrief = {
      currentGoal:
        conflictedAdrs.length > 0
          ? `Reconcile ${conflictedAdrs.length} architectural conflict(s) in ${node.name}${node.status === "paused" ? " before resuming automated agent commits" : ""}.`
          : hasSupersededAdrs
            ? `Implement re-aligned contracts on ${node.name} at Context v${globalContext.contextVersion} (superseding outdated ADRs).`
            : node.summary,
      whatIsLocked:
        activeAdrs.length > 0
          ? activeAdrs.map((a) => `${a.title} (v${a.version}): ${a.decision}`)
          : [
              `Owned boundary: ${node.ownedFiles.slice(0, 3).join(", ") || node.id}`,
            ],
      activeBlockers: liveBlockers,
      doNotRepeat:
        liveDoNotRepeat.length > 0
          ? liveDoNotRepeat
          : [
              "No dead ends recorded yet — log failed approaches with @ruled-out.",
            ],
      immediateNextStep:
        conflictedAdrs.length > 0
          ? `Review Orchestrator's proposed resolution for "${conflictedAdrs[0].title}" and click Approve Re-alignment${node.status === "paused" ? ` to unpause ${node.activeAgent}` : ""}.`
          : hasSupersededAdrs && latestActiveAdr
            ? `Execute the newly approved v${latestActiveAdr.version} ADR (${latestActiveAdr.title}) within \`${node.ownedFiles[0] || node.name}\`.`
            : `Continue implementation within \`${node.ownedFiles[0] || node.name}\` while upholding Context v${globalContext.contextVersion} contracts.`,
    };

    agentPayloadCore = {
      ownedFileGlobs:
        node.ownedFiles.length > 0 ? node.ownedFiles : [`${node.id}/**`],
      activeConstraints,
      forbiddenApproaches: node.ruledOut.map(
        (r) => `${r.approach} — ${r.reasonRejected}`
      ),
      nextActionTask:
        conflictedAdrs.length > 0
          ? `${node.status === "paused" ? "HALTED" : "FLAGGED"}: Await human re-alignment approval for "${conflictedAdrs[0].title}". Once approved, implement: ${conflictedAdrs[0].proposedResolution || "updated ADR contract"}.`
          : hasSupersededAdrs && latestActiveAdr
            ? `Implement approved v${latestActiveAdr.version} re-alignment: ${latestActiveAdr.decision}`
            : `Execute the next scoped change inside ${node.ownedFiles[0] || node.name} without violating active ADRs or adjacent service contracts.`,
    };
  }

  const systemPromptMarkdown = formatAgentSystemPromptMarkdown(
    node,
    globalContext,
    agentPayloadCore,
    neighbors,
    humanBrief.activeBlockers
  );

  return {
    nodeId: node.id,
    generatedAt: new Date().toISOString(),
    contextVersion: globalContext.contextVersion,
    executionMode: "replay",
    replayed: true,
    traceLabel: usedPreCapturedTrace
      ? `[REPLAYED REAL RUN] • ${trace.traceId} (${recorded.metadata.model})`
      : `[LOCAL DETERMINISTIC SYNTHESIS] (Live State • Context v${globalContext.contextVersion})`,
    humanBrief,
    agentPayload: {
      ...agentPayloadCore,
      systemPromptMarkdown,
    },
  };
}

export async function analyzeBlastRadius(
  newConstraint: GlobalConstraint,
  nodes: DomainNode[],
  mode: ExecutionMode
): Promise<{
  affected: BlastRadiusItem[];
  replayed: boolean;
  traceLabel: string;
}> {
  const isHard = newConstraint.severity === "hard";

  if (mode === "live") {
    const systemPrompt = `You are the Baton Blast-Radius Governance Engine.
Evaluate ALL DomainNodes and their active ADRs against the newly injected GlobalConstraint (severity: "${newConstraint.severity}").
Be surgical: ONLY flag nodes whose existing active ADRs genuinely conflict with the new constraint. If zero nodes conflict, return {"affected": []}.
Set "shouldPauseAgent" to true ONLY when severity is "hard"; for "soft" constraints always set "shouldPauseAgent" to false.
Return strict JSON:
{
  "affected": [
    {
      "nodeId": "exact node id",
      "affectedAdrIds": ["exact active ADR id(s) that broke"],
      "conflictReason": "Clear, specific explanation of why the ADR conflicts with the new rule",
      "proposedResolution": "Concrete architectural migration/re-alignment plan",
      "shouldPauseAgent": ${isHard}
    }
  ]
}`;

    const userPrompt = JSON.stringify(
      {
        newConstraint,
        nodes: nodes.map((n) => ({
          id: n.id,
          name: n.name,
          summary: n.summary,
          dependencies: n.dependencies,
          adrs: n.adrs.filter((a) => a.status === "active"),
        })),
      },
      null,
      2
    );

    const { data, providerLabel } = await callLiveLlmJson<
      Record<string, unknown>
    >(systemPrompt, userPrompt);

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const rawAffected = Array.isArray(data.affected) ? data.affected : [];
    const sanitized: BlastRadiusItem[] = rawAffected
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .filter(
        (item) =>
          typeof item.nodeId === "string" && nodeMap.has(item.nodeId)
      )
      .map((item) => ({
        nodeId: String(item.nodeId),
        affectedAdrIds: asStringArray(item.affectedAdrIds),
        conflictReason:
          typeof item.conflictReason === "string" && item.conflictReason.trim()
            ? item.conflictReason.trim()
            : `Conflicts with newly injected constraint: "${newConstraint.rule}".`,
        proposedResolution:
          typeof item.proposedResolution === "string" &&
          item.proposedResolution.trim()
            ? item.proposedResolution.trim()
            : `Amend affected ADR to satisfy: "${newConstraint.rule}".`,
        shouldPauseAgent: isHard && item.shouldPauseAgent !== false,
      }));

    return {
      affected: sanitized,
      replayed: false,
      traceLabel: providerLabel,
    };
  }

  // RECORDED REAL RUN mode — strict whole-word scenario matching
  const recorded = loadRecordedRun();
  const ruleText = newConstraint.rule;

  let bestScenario: RecordedRunFile["blastRadiusScenarios"][number] | null =
    null;
  let bestScore = 0;

  for (const scenario of recorded.blastRadiusScenarios) {
    const score = scenario.keywords.reduce((acc, kw) => {
      const re = new RegExp(`\\b${escapeRegExp(kw)}\\b`, "i");
      return acc + (re.test(ruleText) ? 1 : 0);
    }, 0);
    if (score > bestScore) {
      bestScore = score;
      bestScenario = scenario;
    }
  }

  // Require >=2 whole-word keyword hits OR 1 unambiguous domain-specific single-hit keyword
  const UNAMBIGUOUS_SINGLE_KEYWORDS = new Set([
    "gdpr",
    "eu-central-1",
    "residency",
    "150ms",
    "p99",
    "pci",
    "tokenization",
    "revocation",
    "revocable",
    "jwt",
    "jwks",
  ]);
  const strongScenarioMatch = Boolean(
    bestScenario &&
      (bestScore >= 2 ||
        (bestScore === 1 &&
          bestScenario.keywords.some(
            (kw) =>
              UNAMBIGUOUS_SINGLE_KEYWORDS.has(kw.toLowerCase()) &&
              new RegExp(`\\b${escapeRegExp(kw)}\\b`, "i").test(ruleText)
          )))
  );

  await simulateReplayLatency(
    strongScenarioMatch && bestScenario ? bestScenario.simulatedLatencyMs : 560
  );

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const affected: BlastRadiusItem[] = [];
  const handledNodeIds = new Set<string>();

  if (strongScenarioMatch && bestScenario) {
    for (const item of bestScenario.affected) {
      const targetNode = nodeMap.get(item.nodeId);
      if (!targetNode) continue;
      const activeAdrIds = item.affectedAdrIds.filter((adrId) =>
        targetNode.adrs.some((a) => a.id === adrId && a.status === "active")
      );
      if (activeAdrIds.length > 0) {
        affected.push({
          ...item,
          affectedAdrIds: activeAdrIds,
          shouldPauseAgent: isHard && item.shouldPauseAgent,
        });
        handledNodeIds.add(item.nodeId);
      }
    }
  }

  // For pre-captured scenarios, trust the surgical recorded blast radius for seeded nodes,
  // and only scan freshly CLI-onboarded repos. For custom rules, scan all nodes accurately.
  for (const node of nodes) {
    if (handledNodeIds.has(node.id)) continue;
    if (strongScenarioMatch && node.dataSource === "seeded") continue;
    const activeAdrs = node.adrs.filter((a) => a.status === "active");
    for (const adr of activeAdrs) {
      const blob = `${node.name} ${node.summary} ${adr.title} ${adr.decision} ${adr.rationale} ${adr.constraints.join(" ")}`;
      const evalResult = evaluateConstraintConflictHeuristic(newConstraint, blob);
      if (evalResult.matches) {
        affected.push({
          nodeId: node.id,
          affectedAdrIds: [adr.id],
          conflictReason: evalResult.reason,
          proposedResolution: evalResult.proposal,
          shouldPauseAgent: isHard,
        });
        handledNodeIds.add(node.id);
        break;
      }
    }
  }

  return {
    affected,
    replayed: true,
    traceLabel:
      strongScenarioMatch && bestScenario
        ? `[REPLAYED REAL RUN] • ${bestScenario.traceId} (${recorded.metadata.model})`
        : `[LOCAL DETERMINISTIC RUBRIC] (Offline Replay Mode)`,
  };
}
