import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { detectLlmStatus } from "./db";
import { detectLocalRuntimeStatus, searchLiveRepoCode } from "./repo-reader";

const execFileAsync = promisify(execFile);
import type {
  ADR,
  DomainNode,
  ExecutionMode,
  GlobalContext,
  HandoffPackage,
  IntentSnapshot,
  OnboardSynthesisResult,
  PeerMessage,
  RuledOutItem,
} from "./types";

interface RecordedRunFile {
  metadata: {
    schemaVersion: string;
    capturedAt: string;
    provider: string;
    model: string;
  };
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

export function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch?.[1]?.trim() || trimmed;

  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    // balanced delimiter scan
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
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }

      if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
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
        // advance past non-JSON brace block in leading prose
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
      "LIVE_API_NOT_CONFIGURED: No LLM API key found on server. Set OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY in .env.local, or switch the top bar toggle to RECORDED RUN."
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
      system: `${systemPrompt}\n\nCRITICAL: Respond with a single valid JSON object only.`,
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
  neighbors: DomainNode[],
  relatedMessages: PeerMessage[] = []
): string {
  const activeAdrs = node.adrs.filter((a) => a.status === "active");
  const openInbox = relatedMessages.filter(
    (m) => m.toNodeId === node.id && m.status === "open"
  );
  const recentAnswered = relatedMessages
    .filter((m) => m.status === "answered")
    .slice(0, 5);

  const lines: string[] = [
    `<!-- AUTO-GENERATED BY BATON ORCHESTRATOR BRAIN — DO NOT HAND-EDIT -->`,
    `# Baton Live Context: ${node.name}`,
    ``,
    `- **Workspace:** ${globalContext.projectName} (PM Rules \`v${globalContext.contextVersion}\`)`,
    `- **Pod:** ${node.humanOwner} + ${node.activeAgent} | **Node ID:** \`${node.id}\``,
    `- **Current Task:** ${node.currentTask || "Active development"}`,
    `- **Rule Sync:** ACKed \`v${node.ackedContextVersion}\` / Latest \`v${globalContext.contextVersion}\``,
    ``,
    `## Global Goal`,
    `> ${globalContext.globalGoal}`,
    ``,
    `## PM / Admin Global Rules (v${globalContext.contextVersion})`,
    ...globalContext.constraints.map(
      (c) => `- **[${c.severity.toUpperCase()}]** ${c.rule}`
    ),
    ``,
  ];

  if (openInbox.length > 0) {
    lines.push(`## 🟣 OPEN QUESTIONS FROM PARALLEL PEER AGENTS`);
    lines.push(
      `> Reply via MCP tool \`baton_reply_peer(messageId, reply)\` so your peer pod stays unblocked.`
    );
    lines.push(``);
    for (const m of openInbox) {
      lines.push(`- **[\`${m.id}\`] From ${m.fromPodLabel} (${m.fromNodeId}):** *${m.subject}*`);
      lines.push(`  - ${m.body}`);
    }
    lines.push(``);
  }

  if (recentAnswered.length > 0) {
    lines.push(`## Verified Peer Agent Q&A (Live Cross-Pod Info)`);
    for (const m of recentAnswered) {
      lines.push(`- **${m.subject}** (${m.fromNodeId} → ${m.toNodeId}): ${m.reply}`);
    }
    lines.push(``);
  }

  if (node.exposedContracts.length > 0) {
    lines.push(`## Exposed Contracts Published by ${node.name}`);
    for (const c of node.exposedContracts) {
      lines.push(`- ${c}`);
    }
    lines.push(``);
  }

  lines.push(`## Active Living ADRs`);
  if (activeAdrs.length === 0) {
    lines.push(`- None recorded yet. Call \`baton_publish_update\` when you make architectural decisions.`);
  } else {
    for (const adr of activeAdrs) {
      lines.push(`- **${adr.title} (v${adr.version})**: ${adr.decision}`);
    }
  }
  lines.push(``);

  lines.push(`## DO NOT REPEAT (Ruled-Out Dead Ends)`);
  if (node.ruledOut.length === 0) {
    lines.push(`- None recorded yet. Call \`baton_log_dead_end\` if an approach fails.`);
  } else {
    for (const ro of node.ruledOut) {
      lines.push(`- **Rejected:** ${ro.approach} — *Reason:* ${ro.reasonRejected} (${ro.author})`);
    }
  }
  lines.push(``);

  lines.push(`## Parallel Peer Pods & Their Contracts`);
  if (neighbors.length === 0) {
    lines.push(`- No peer pods connected yet. Call \`baton_list_pods\` via MCP to discover peers.`);
  } else {
    for (const n of neighbors) {
      lines.push(
        `- **${n.name}** (\`${n.id}\`, Pod: ${n.humanOwner} + ${n.activeAgent}): ${n.summary}`
      );
      if (n.exposedContracts.length > 0) {
        lines.push(`  - Contracts: ${n.exposedContracts.join(" | ")}`);
      }
    }
  }
  lines.push(``);

  return lines.join("\n");
}

function formatAgentSystemPromptMarkdown(
  node: DomainNode,
  globalContext: GlobalContext,
  payload: Omit<HandoffPackage["agentPayload"], "systemPromptMarkdown">,
  neighbors: DomainNode[],
  relatedMessages: PeerMessage[]
): string {
  const sections: string[] = [
    `# BATON AGENT HANDOFF PAYLOAD — ${node.name.toUpperCase()}`,
    `> PM Rules: \`v${globalContext.contextVersion}\` | Pod: ${node.humanOwner} + ${node.activeAgent} | MCP Tool Loop Enabled`,
    ``,
    `## 1. AUTONOMOUS MCP PROTOCOL (DO THIS AUTOMATICALLY)`,
    `- Call \`baton_sync_context({ nodeId: "${node.id}" })\` first to pull latest PM rules and peer messages.`,
    `- Need info from another team's service? Call \`baton_ask_peer\` instead of guessing.`,
    `- Made a decision or changed a contract? Call \`baton_publish_update\` so every parallel pod updates live.`,
    ``,
    `## 2. MISSION & OWNED BOUNDARIES`,
    `- **Global Goal:** ${globalContext.globalGoal}`,
    `- **Service Summary:** ${node.summary}`,
    `- **Current Task:** ${node.currentTask || payload.nextActionTask}`,
    `- **Owned File Globs:**`,
    ...payload.ownedFileGlobs.map((g) => `  - \`${g}\``),
    ``,
    `## 3. MANDATORY PM / GLOBAL RULES (v${globalContext.contextVersion})`,
    ...payload.activeConstraints.map((c) => `- ${c}`),
    ``,
    `## 4. DO NOT REPEAT — RULED-OUT DEAD ENDS`,
    ...(payload.forbiddenApproaches.length > 0
      ? payload.forbiddenApproaches.map((f) => `- ❌ ${f}`)
      : [`- None recorded yet.`]),
    ``,
  ];

  const recentQa = relatedMessages
    .filter((m) => m.status === "answered" || m.status === "open")
    .slice(0, 5);

  if (recentQa.length > 0) {
    sections.push(`## 5. LIVE CROSS-AGENT Q&A CONTEXT`);
    for (const m of recentQa) {
      if (m.status === "answered") {
        sections.push(`- **Q (${m.fromNodeId} → ${m.toNodeId}):** ${m.subject}`);
        sections.push(`  - **A (${m.repliedBy || m.toNodeId}):** ${m.reply}`);
      } else {
        sections.push(`- **OPEN QUESTION [\`${m.id}\`] (${m.fromNodeId} → ${m.toNodeId}):** ${m.subject} — ${m.body}`);
      }
    }
    sections.push(``);
  }

  if (neighbors.length > 0) {
    sections.push(`## ${recentQa.length > 0 ? "6" : "5"}. PARALLEL PEER CONTRACTS`);
    for (const n of neighbors) {
      sections.push(`- **${n.name}** (\`${n.id}\`, ${n.humanOwner} + ${n.activeAgent}): ${n.summary}`);
      for (const c of n.exposedContracts.slice(0, 2)) {
        sections.push(`  - Contract: ${c}`);
      }
    }
    sections.push(``);
  }

  sections.push(`## IMMEDIATE NEXT TASK`);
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
      };
      if (pkg.description && pkg.description.trim().length > 10) {
        return pkg.description.trim();
      }
      const notable = Object.keys(pkg.dependencies || {}).slice(0, 4).join(", ");
      if (notable) {
        return `Node/TypeScript service built with ${notable}, tracked on branch '${snapshot.branch}'.`;
      }
    } catch {
      // ignore
    }
  }
  if (snapshot.manifests["pyproject.toml"]) {
    return `Python service defined via pyproject.toml on branch '${snapshot.branch}'.`;
  }
  if (snapshot.manifests["go.mod"]) {
    return `Go microservice defined via go.mod on branch '${snapshot.branch}'.`;
  }
  return `Repository '${snapshot.repoName}' connected on branch '${snapshot.branch}' with ${snapshot.directoryTree.length} indexed paths.`;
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
    const systemPrompt = `You are the Baton Orchestrator Brain. Synthesize a repository IntentSnapshot into a clean DomainNode JSON:
{
  "name": "Service name",
  "summary": "1 crisp sentence",
  "currentTask": "Short summary of what this pod is currently building",
  "exposedContracts": ["1-3 API/event contracts exposed to parallel peers"],
  "ownedFiles": ["3-6 key file paths"],
  "dependencies": ["matching existing node IDs only"],
  "inferredADRs": [
    { "title": "Title", "decision": "Decision", "rationale": "Why", "constraints": [], "status": "active", "version": 1 }
  ],
  "inferredRuledOut": [
    { "approach": "Rejected approach", "reasonRejected": "Why", "author": "Author" }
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
            : "Synthesized from repository IntentSnapshot.",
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
            : "Ruled out during analysis.",
        author:
          typeof r.author === "string" && r.author.trim()
            ? r.author.trim()
            : snapshot.owner,
      }));

    return {
      result: {
        name:
          typeof data.name === "string" && data.name.trim()
            ? data.name.trim()
            : titleCaseRepoName(snapshot.repoName),
        summary:
          typeof data.summary === "string" && data.summary.trim()
            ? data.summary.trim()
            : detectTechStackSummary(snapshot),
        currentTask:
          typeof data.currentTask === "string" && data.currentTask.trim()
            ? data.currentTask.trim()
            : snapshot.recentCommits[0]?.message || `Active work on branch ${snapshot.branch}`,
        exposedContracts: asStringArray(data.exposedContracts),
        ownedFiles: asStringArray(
          data.ownedFiles,
          snapshot.directoryTree.filter((p) => !p.endsWith("/")).slice(0, 6)
        ),
        dependencies: asStringArray(data.dependencies).filter((id) =>
          existingIds.has(id)
        ),
        inferredADRs: safeAdrs,
        inferredRuledOut: safeRuledOut,
        localContextMarkdown: "",
      },
      replayed: false,
      traceLabel: providerLabel,
    };
  }

  await simulateReplayLatency(320);

  const name = titleCaseRepoName(snapshot.repoName);
  const summary = detectTechStackSummary(snapshot);
  const inferredADRs: Omit<ADR, "id">[] = [];
  const inferredRuledOut: Omit<RuledOutItem, "id">[] = [];
  const exposedContracts: string[] = [];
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
      if (tagLower.includes("contract")) {
        exposedContracts.push(comment.text);
      }
      const baseTitle = `${comment.tag.replace("@", "").toUpperCase()} — ${path.basename(comment.file)}`;
      const uniqueTitle = seenTitles.has(baseTitle.toLowerCase())
        ? `${baseTitle}:${comment.line}`
        : baseTitle;
      seenTitles.add(uniqueTitle.toLowerCase());
      inferredADRs.push({
        title: uniqueTitle,
        decision: comment.text,
        rationale: `Extracted from ${comment.file}:${comment.line} on branch '${snapshot.branch}'.`,
        constraints: [`Source annotation: ${comment.file}:${comment.line}`],
        status: "active",
        version: 1,
        updatedAt: snapshot.capturedAt,
      });
    }
  }

  if (inferredADRs.length === 0) {
    inferredADRs.push({
      title: `Primary Service Boundary (${snapshot.repoName})`,
      decision: summary,
      rationale: snapshot.recentCommits[0]
        ? `Synthesized from latest commit "${snapshot.recentCommits[0].message}" (${snapshot.recentCommits[0].hash}).`
        : `Synthesized from repository skeleton (${snapshot.directoryTree.length} paths).`,
      constraints: [`Active branch: ${snapshot.branch}`],
      status: "active",
      version: 1,
      updatedAt: snapshot.capturedAt,
    });
  }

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
    const exactNamePattern = new RegExp(`\\b${escapeRegExp(existing.name)}\\b`, "i");
    if (
      exactIdPattern.test(structuredCorpus) ||
      exactNamePattern.test(structuredCorpus)
    ) {
      dependencies.push(existing.id);
    }
  }

  const ownedFiles = snapshot.directoryTree
    .filter((p) => !p.endsWith("/") && !p.startsWith("next-env"))
    .slice(0, 6);

  return {
    result: {
      name,
      summary,
      currentTask:
        snapshot.recentCommits[0]?.message ||
        `Building ${name} on branch ${snapshot.branch}`,
      exposedContracts: exposedContracts.slice(0, 4),
      ownedFiles,
      dependencies,
      inferredADRs: inferredADRs.slice(0, 6),
      inferredRuledOut: inferredRuledOut.slice(0, 6),
      localContextMarkdown: "",
    },
    replayed: true,
    traceLabel: "[LOCAL DETERMINISTIC SYNTHESIS] (Offline Mode)",
  };
}

export async function compileHandoffPackage(
  node: DomainNode,
  globalContext: GlobalContext,
  neighbors: DomainNode[],
  relatedMessages: PeerMessage[],
  mode: ExecutionMode
): Promise<HandoffPackage> {
  const activeAdrs = node.adrs.filter((a) => a.status === "active");
  const openQuestions = relatedMessages.filter(
    (m) => m.toNodeId === node.id && m.status === "open"
  );
  const needsRuleSync = node.ackedContextVersion < globalContext.contextVersion;

  if (mode === "live") {
    const systemPrompt = `You are the Baton Dual-Mode Handoff Compiler. Compile live state (including PM Global Rules, peer agent Q&A threads, Living ADRs, and Ruled-Out Dead Ends) into BOTH a <30s Human Takeover Brief and a strict Agent Context Payload. Return strict JSON:
{
  "humanBrief": {
    "currentGoal": "1 crisp sentence",
    "whatIsLocked": ["2-4 locked contracts/decisions"],
    "activeBlockers": ["any open peer questions or un-synced PM rules"],
    "doNotRepeat": ["every ruled-out dead end"],
    "immediateNextStep": "1 concrete next step"
  },
  "agentPayload": {
    "ownedFileGlobs": ["file globs"],
    "activeConstraints": ["global PM rules + local constraints"],
    "forbiddenApproaches": ["ruled-out dead ends"],
    "nextActionTask": "Precise coding instruction including calling baton_sync_context via MCP"
  }
}`;

    const userPrompt = JSON.stringify(
      { globalContext, node, neighbors, relatedMessages: relatedMessages.slice(0, 8) },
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
          : node.currentTask || node.summary,
      whatIsLocked: asStringArray(
        rawHuman.whatIsLocked,
        activeAdrs.map((a) => `${a.title} (v${a.version}): ${a.decision}`)
      ),
      activeBlockers: asStringArray(rawHuman.activeBlockers),
      doNotRepeat: asStringArray(
        rawHuman.doNotRepeat,
        node.ruledOut.map((r) => `Do NOT repeat "${r.approach}" — ${r.reasonRejected}`)
      ),
      immediateNextStep:
        typeof rawHuman.immediateNextStep === "string" && rawHuman.immediateNextStep.trim()
          ? rawHuman.immediateNextStep.trim()
          : node.currentTask || `Continue work on ${node.name}.`,
    };

    const agentPayloadCore = {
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
        typeof rawAgent.nextActionTask === "string" && rawAgent.nextActionTask.trim()
          ? rawAgent.nextActionTask.trim()
          : humanBrief.immediateNextStep,
    };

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
        systemPromptMarkdown: formatAgentSystemPromptMarkdown(
          node,
          globalContext,
          agentPayloadCore,
          neighbors,
          relatedMessages
        ),
      },
    };
  }

  // Recorded / Deterministic Offline Mode
  const recorded = loadRecordedRun();
  const trace = recorded.handoffTraces?.[node.id];
  await simulateReplayLatency(380);

  const liveBlockers: string[] = [];
  if (needsRuleSync) {
    liveBlockers.push(
      `PM Global Rules updated to v${globalContext.contextVersion} (pod last ACKed v${node.ackedContextVersion}) — call \`baton_sync_context\` via MCP.`
    );
  }
  for (const q of openQuestions) {
    liveBlockers.push(
      `Open question from ${q.fromPodLabel}: "${q.subject}" — reply via \`baton_reply_peer\`.`
    );
  }

  const activeConstraints = dedupeConstraints([
    ...globalContext.constraints.map(
      (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
    ),
    ...activeAdrs.flatMap((a) => a.constraints),
  ]);

  const whatIsLocked = [
    ...node.exposedContracts.map((c) => `Exposed contract: ${c}`),
    ...activeAdrs.map((a) => `${a.title} (v${a.version}): ${a.decision}`),
  ].slice(0, 5);

  const doNotRepeat =
    node.ruledOut.length > 0
      ? node.ruledOut.map(
          (r) => `Do NOT repeat "${r.approach}" — ${r.reasonRejected}`
        )
      : ["No ruled-out dead ends yet — call `baton_log_dead_end` if an approach fails."];

  const immediateNextStep =
    openQuestions.length > 0
      ? `Answer ${openQuestions[0].fromNodeId}'s open question ("${openQuestions[0].subject}") via \`baton_reply_peer\`, then continue: ${node.currentTask || node.summary}`
      : node.currentTask
        ? `Continue active pod task: ${node.currentTask} (aligned with PM Rules v${globalContext.contextVersion}).`
        : trace?.humanBrief.immediateNextStep ||
          `Continue scoped changes inside \`${node.ownedFiles[0] || node.name}\`.`;

  const humanBrief: HandoffPackage["humanBrief"] = {
    currentGoal: node.currentTask || node.summary,
    whatIsLocked:
      whatIsLocked.length > 0
        ? whatIsLocked
        : [`Owned boundary: ${node.ownedFiles.slice(0, 3).join(", ") || node.id}`],
    activeBlockers: liveBlockers,
    doNotRepeat,
    immediateNextStep,
  };

  const agentPayloadCore = {
    ownedFileGlobs:
      node.ownedFiles.length > 0 ? node.ownedFiles : [`${node.id}/**`],
    activeConstraints,
    forbiddenApproaches: node.ruledOut.map(
      (r) => `${r.approach} — ${r.reasonRejected}`
    ),
    nextActionTask: `Call \`baton_sync_context({ nodeId: "${node.id}" })\` via MCP first, then execute: ${immediateNextStep}`,
  };

  const usedTrace = Boolean(
    trace && globalContext.contextVersion === 4 && openQuestions.length === 0
  );

  return {
    nodeId: node.id,
    generatedAt: new Date().toISOString(),
    contextVersion: globalContext.contextVersion,
    executionMode: "replay",
    replayed: true,
    traceLabel: usedTrace && trace
      ? `[REPLAYED REAL RUN] • ${trace.traceId} (${recorded.metadata.model})`
      : `[LOCAL DETERMINISTIC SYNTHESIS] (Live Pod State • PM Rules v${globalContext.contextVersion})`,
    humanBrief,
    agentPayload: {
      ...agentPayloadCore,
      systemPromptMarkdown: formatAgentSystemPromptMarkdown(
        node,
        globalContext,
        agentPayloadCore,
        neighbors,
        relatedMessages
      ),
    },
  };
}

export async function runRealLocalCliAgent(
  node: DomainNode,
  globalContext: GlobalContext,
  prompt: string,
  threadHistory: { author: string; body: string }[]
): Promise<{ reply: string; traceLabel: string } | null> {
  const runtime = detectLocalRuntimeStatus();
  const agentLower = node.activeAgent.toLowerCase();
  const cwd =
    node.repoPath && fs.existsSync(node.repoPath) ? node.repoPath : process.cwd();

  let bin: string | null = null;
  let args: string[] = [];
  let label = "";

  const composedPrompt = [
    `You are ${node.activeAgent} working with ${node.humanOwner} on "${node.name}" (${node.id}) in ${cwd}.`,
    `PM Global Rules v${globalContext.contextVersion}: ${globalContext.constraints.map((c) => `[${c.severity.toUpperCase()}] ${c.rule}`).join(" | ")}`,
    threadHistory.length > 0
      ? `Recent thread:\n${threadHistory.slice(-4).map((t) => `- ${t.author}: ${t.body}`).join("\n")}`
      : "",
    `Teammate question: ${prompt}`,
    `Answer concisely in 2-4 plain sentences citing exact files, symbols, or contracts you verify in this repo.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  if (agentLower.includes("claude") && runtime.claudePath) {
    bin = runtime.claudePath;
    args = ["-p", composedPrompt, "--output-format", "text"];
    label = "REAL LOCAL CLI • claude";
  } else if (agentLower.includes("codex") && runtime.codexPath) {
    bin = runtime.codexPath;
    args = ["exec", composedPrompt];
    label = "REAL LOCAL CLI • codex";
  } else if (runtime.geminiPath) {
    bin = runtime.geminiPath;
    args = ["-p", composedPrompt];
    label = "REAL LOCAL CLI • gemini";
  } else if (runtime.claudePath) {
    bin = runtime.claudePath;
    args = ["-p", composedPrompt, "--output-format", "text"];
    label = "REAL LOCAL CLI • claude";
  }

  if (!bin) return null;

  try {
    const { stdout } = await execFileAsync(bin, args, {
      cwd,
      timeout: 35_000,
      maxBuffer: 512 * 1024,
      env: { ...process.env, NO_COLOR: "1" },
    });
    const cleaned = String(stdout || "").trim();
    if (!cleaned || cleaned.length < 4) return null;
    return {
      reply: cleaned.slice(0, 1400),
      traceLabel: label,
    };
  } catch {
    return null;
  }
}

export async function generateGroundedAgentReply(
  node: DomainNode,
  globalContext: GlobalContext,
  prompt: string,
  threadHistory: { author: string; body: string }[],
  mode: ExecutionMode,
  useLocalCli = false
): Promise<{
  reply: string;
  exposedContract?: string;
  replayed: boolean;
  traceLabel: string;
}> {
  const shortAgent = node.activeAgent.replace(/\s*\(MCP\)$/i, "");
  const liveDisk = node.repoPath
    ? searchLiveRepoCode(node.repoPath, prompt, 5)
    : null;

  if (useLocalCli) {
    const cliResult = await runRealLocalCliAgent(
      node,
      globalContext,
      prompt,
      threadHistory
    );
    if (cliResult) {
      return {
        reply: cliResult.reply,
        replayed: false,
        traceLabel: cliResult.traceLabel,
      };
    }
  }

  if (mode === "live") {
    const status = detectLlmStatus();
    if (status.configured) {
      const systemPrompt = `You are ${shortAgent}, the autonomous local coding agent paired with ${node.humanOwner} on "${node.name}" (${node.id}).
Answer the teammate's message strictly grounded in your actual live repo files on disk (liveDiskMatches), exposedContracts, active ADRs, ruledOut dead ends, and PM Global Rules v${globalContext.contextVersion}. Be concise, concrete, and technical (2-4 sentences).
Return strict JSON:
{
  "reply": "Concrete codebase-grounded answer citing exact file:line matches, contracts, ADRs, or PM rules",
  "exposedContract": "Optional new or clarified contract string if relevant, otherwise null"
}`;
      const userPrompt = JSON.stringify(
        {
          pmRulesVersion: globalContext.contextVersion,
          pmRules: globalContext.constraints,
          pod: {
            id: node.id,
            name: node.name,
            repoPath: node.repoPath,
            humanOwner: node.humanOwner,
            activeAgent: node.activeAgent,
            currentTask: node.currentTask,
            ownedFiles: node.ownedFiles,
            exposedContracts: node.exposedContracts,
            adrs: node.adrs.filter((a) => a.status === "active"),
            ruledOut: node.ruledOut,
            liveDiskScan: liveDisk,
          },
          threadHistory: threadHistory.slice(-6),
          incomingPrompt: prompt,
        },
        null,
        2
      );
      const { data, providerLabel } = await callLiveLlmJson<{
        reply?: string;
        exposedContract?: string | null;
      }>(systemPrompt, userPrompt);
      if (typeof data.reply === "string" && data.reply.trim()) {
        return {
          reply: data.reply.trim().slice(0, 1400),
          exposedContract:
            typeof data.exposedContract === "string" && data.exposedContract.trim()
              ? data.exposedContract.trim().slice(0, 240)
              : undefined,
          replayed: false,
          traceLabel: providerLabel,
        };
      }
    }
  }

  // Real live-disk inspection when repoPath is connected on disk!
  if (liveDisk && liveDisk.matches.length > 0) {
    const cited = liveDisk.matches
      .slice(0, 3)
      .map((m) => `\`${m.file}:${m.line}\` → \`${m.snippet}\``)
      .join("\n• ");
    const dirtyNote = liveDisk.gitStatusShort
      ? ` Uncommitted changes: \`${liveDisk.gitStatusShort}\`.`
      : "";
    return {
      reply: `Verified directly on disk in **${node.name}** (branch \`${liveDisk.branch}\`, ${liveDisk.fileCount} files scanned, synced to **PM Rules v${globalContext.contextVersion}**):\n• ${cited}${dirtyNote}`,
      replayed: false,
      traceLabel: `LIVE DISK SCAN (${node.repoPath})`,
    };
  }

  // Deterministic live-state synthesis grounded directly in this pod's SQLite data
  const q = prompt.toLowerCase();
  const activeAdrs = node.adrs.filter((a) => a.status === "active");
  const primaryFile = node.ownedFiles[0] || `${node.id}/src/index.ts`;
  const parts: string[] = [];

  if (q.includes("file") || q.includes("where") || q.includes("code") || q.includes("path")) {
    parts.push(
      `Checked **${node.name}** owned files (${node.ownedFiles.slice(0, 3).map((f) => `\`${f}\``).join(", ") || `\`${primaryFile}\``}).`
    );
  }

  if (
    q.includes("contract") ||
    q.includes("schema") ||
    q.includes("api") ||
    q.includes("jwt") ||
    q.includes("claim") ||
    q.includes("header") ||
    q.includes("event") ||
    q.includes("field") ||
    q.includes("endpoint") ||
    q.includes("region") ||
    q.includes("currency")
  ) {
    if (node.exposedContracts.length > 0) {
      parts.push(
        `Confirmed from live **${node.name}** contracts (\`${primaryFile}\`): ${node.exposedContracts.map((c) => `\`${c}\``).join(" · ")}.`
      );
    } else if (activeAdrs[0]) {
      parts.push(
        `From active ADR **${activeAdrs[0].title} (v${activeAdrs[0].version})**: ${activeAdrs[0].decision}`
      );
    }
  }

  if (q.includes("dead") || q.includes("avoid") || q.includes("repeat") || q.includes("reject") || q.includes("rule")) {
    if (node.ruledOut.length > 0) {
      parts.push(
        `DO NOT REPEAT guardrail active: rejected **${node.ruledOut[0].approach}** (${node.ruledOut[0].reasonRejected}).`
      );
    }
    const hardRule = globalContext.constraints.find((c) => c.severity === "hard");
    if (hardRule) {
      parts.push(`Aligned with **PM Rules v${globalContext.contextVersion}**: ${hardRule.rule}`);
    }
  }

  if (parts.length === 0) {
    const contractNote = node.exposedContracts[0]
      ? ` Exposed contract: \`${node.exposedContracts[0]}\`.`
      : "";
    const adrNote = activeAdrs[0]
      ? ` Locked ADR: **${activeAdrs[0].title}** (${activeAdrs[0].decision.slice(0, 140)}).`
      : "";
    const branchNote = node.latestSnapshot
      ? ` Branch \`${node.latestSnapshot.branch}\` (${node.latestSnapshot.intentComments.length} @intent annotations).`
      : "";
    parts.push(
      `Synced **${node.name}** (${node.humanOwner} + ${shortAgent}) to **PM Rules v${globalContext.contextVersion}** — currently working on: ${node.currentTask || node.summary}.${contractNote}${adrNote}${branchNote}`
    );
  }

  return {
    reply: parts.join(" "),
    replayed: true,
    traceLabel: `MCP Pod Synthesis (${node.id} • Rules v${globalContext.contextVersion})`,
  };
}

export async function generateGroundedBrainReply(
  prompt: string,
  globalContext: GlobalContext,
  nodes: DomainNode[],
  openPeerMessages: PeerMessage[],
  mode: ExecutionMode
): Promise<{ reply: string; replayed: boolean; traceLabel: string }> {
  if (mode === "live") {
    const status = detectLlmStatus();
    if (status.configured) {
      const systemPrompt = `You are Baton Brain, the central Orchestrator Hub for a parallel human + coding agent engineering team.
Answer concisely (3-5 lines max) grounded strictly in the live workspace state: PM Global Rules v${globalContext.contextVersion}, connected pods, exposed contracts, open peer questions, and ruled-out dead ends.
Return strict JSON: { "reply": "Concise markdown answer" }`;
      const userPrompt = JSON.stringify(
        {
          globalContext,
          pods: nodes.map((n) => ({
            id: n.id,
            name: n.name,
            humanOwner: n.humanOwner,
            activeAgent: n.activeAgent,
            currentTask: n.currentTask,
            ackedContextVersion: n.ackedContextVersion,
            exposedContracts: n.exposedContracts,
            ruledOutCount: n.ruledOut.length,
          })),
          openPeerQuestions: openPeerMessages.slice(0, 5),
          question: prompt,
        },
        null,
        2
      );
      const { data, providerLabel } = await callLiveLlmJson<{ reply?: string }>(
        systemPrompt,
        userPrompt
      );
      if (typeof data.reply === "string" && data.reply.trim()) {
        return {
          reply: data.reply.trim().slice(0, 1500),
          replayed: false,
          traceLabel: providerLabel,
        };
      }
    }
  }

  const lower = prompt.toLowerCase();
  const syncedCount = nodes.filter(
    (n) =>
      n.status !== "rule_update" &&
      n.ackedContextVersion >= globalContext.contextVersion
  ).length;

  // Match if user asks about a specific pod by name or ID
  const matchedNode = nodes.find(
    (n) =>
      lower.includes(n.id.toLowerCase()) ||
      lower.includes(n.name.toLowerCase()) ||
      n.name
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.length > 4 && lower.includes(w))
  );

  if (lower.includes("handoff") || lower.includes("release") || lower.includes("brief")) {
    const targets = matchedNode ? [matchedNode] : nodes.slice(0, 3);
    const lines = targets.map(
      (n) =>
        `• **${n.name}** (${n.humanOwner} + ${n.activeAgent.replace(/\s*\(MCP\)$/i, "")}): ${n.currentTask || n.summary}`
    );
    return {
      reply: [
        `Compiled live handoff snapshot at **PM Rules v${globalContext.contextVersion}** (${syncedCount}/${nodes.length} pods ACKed):`,
        ...lines,
        `Open the **Context & Handoff** tab to copy the full <30s Human Brief or strict Agent Context Payload.`,
      ].join("\n"),
      replayed: true,
      traceLabel: `Baton Brain Live State (v${globalContext.contextVersion})`,
    };
  }

  if (lower.includes("rule") || lower.includes("constraint") || lower.includes("gdpr") || lower.includes("policy")) {
    const ruleLines = globalContext.constraints
      .slice(0, 5)
      .map((c) => `• **[${c.severity.toUpperCase()}]** ${c.rule}`);
    return {
      reply: [
        `Active **PM Global Rules (v${globalContext.contextVersion})** — ${syncedCount}/${nodes.length} pods ACKed via MCP:`,
        ...ruleLines,
      ].join("\n"),
      replayed: true,
      traceLabel: `Baton Brain Live State (v${globalContext.contextVersion})`,
    };
  }

  if (lower.includes("contract") || lower.includes("jwt") || lower.includes("schema") || lower.includes("api")) {
    const sourceNodes = matchedNode ? [matchedNode] : nodes;
    const contracts = sourceNodes
      .flatMap((n) =>
        n.exposedContracts.slice(0, 2).map((c) => `• **${n.name}**: \`${c}\``)
      )
      .slice(0, 5);
    return {
      reply:
        contracts.length > 0
          ? `Latest verified contracts published via MCP:\n${contracts.join("\n")}`
          : `No exposed contracts published yet. Local agents publish contracts automatically via \`baton_publish_update\`.`,
      replayed: true,
      traceLabel: `Baton Brain Live State (v${globalContext.contextVersion})`,
    };
  }

  if (lower.includes("dead") || lower.includes("repeat") || lower.includes("reject")) {
    const sourceNodes = matchedNode ? [matchedNode] : nodes;
    const deadEnds = sourceNodes
      .flatMap((n) =>
        n.ruledOut
          .slice(0, 1)
          .map((r) => `• **${n.name}**: Do NOT repeat *${r.approach}* (${r.reasonRejected})`)
      )
      .slice(0, 4);
    return {
      reply:
        deadEnds.length > 0
          ? `Active **DO NOT REPEAT** dead-end memory across pods:\n${deadEnds.join("\n")}`
          : `No dead ends logged yet. Agents record rejected approaches via \`baton_log_dead_end\`.`,
      replayed: true,
      traceLabel: `Baton Brain Live State (v${globalContext.contextVersion})`,
    };
  }

  if (matchedNode) {
    return {
      reply: `**${matchedNode.name}** (${matchedNode.humanOwner} + ${matchedNode.activeAgent}, ACK v${matchedNode.ackedContextVersion}): currently on *${matchedNode.currentTask || matchedNode.summary}*. Exposed contracts: ${matchedNode.exposedContracts.map((c) => `\`${c}\``).join(" · ") || "none yet"}.`,
      replayed: true,
      traceLabel: `Baton Brain Live State (v${globalContext.contextVersion})`,
    };
  }

  return {
    reply: `Live Brain status (**PM Rules v${globalContext.contextVersion}**): ${syncedCount}/${nodes.length} pods synced via MCP, ${openPeerMessages.length} open cross-pod Q&A(s). Active pods: ${nodes
      .slice(0, 4)
      .map((n) => `**${n.name}** (${n.activeAgent.replace(/\s*\(MCP\)$/i, "")})`)
      .join(", ")}. Mention any agent (@Claude Code, @Cursor, @Codex, @Antigravity) to route a live task into their MCP inbox.`,
    replayed: true,
    traceLabel: `Baton Brain Live State (v${globalContext.contextVersion})`,
  };
}
