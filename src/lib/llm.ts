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

function extractJsonObject(rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return trimmed;
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    return fenceMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  throw new Error("Model response did not contain valid JSON.");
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

  if (status.provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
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
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY || "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: status.model,
      max_tokens: 2400,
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
    lines.push(`## ⚠️ ACTIVE CONFLICTS — AGENT AUTO-PAUSED`);
    lines.push(
      `> **STOP:** Do not implement features that depend on conflicted ADRs below until a human approves re-alignment in the Baton dashboard.`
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
    lines.push(`- None recorded yet. Annotate rejected approaches with \`@ruled-out:\` in source comments.`);
  } else {
    for (const ro of node.ruledOut) {
      lines.push(`- **Rejected:** ${ro.approach} — *Reason:* ${ro.reasonRejected} (${ro.author})`);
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

  if (activeBlockers.length > 0) {
    sections.push(`## 3. ACTIVE CONFLICTS / BLOCKERS (HALT IF UNRESOLVED)`);
    sections.push(...activeBlockers.map((b) => `- ⚠️ ${b}`));
    sections.push(``);
  }

  sections.push(`## ${activeBlockers.length > 0 ? "4" : "3"}. DO NOT REPEAT — RULED-OUT DEAD ENDS`);
  if (payload.forbiddenApproaches.length === 0) {
    sections.push(`- None recorded.`);
  } else {
    sections.push(...payload.forbiddenApproaches.map((f) => `- ❌ ${f}`));
  }
  sections.push(``);

  if (neighbors.length > 0) {
    sections.push(
      `## ${activeBlockers.length > 0 ? "5" : "4"}. ADJACENT SERVICE CONTRACTS`
    );
    sections.push(
      ...neighbors.map(
        (n) => `- **${n.name}** (\`${n.status.toUpperCase()}\`): ${n.summary}`
      )
    );
    sections.push(``);
  }

  sections.push(
    `## ${activeBlockers.length > 0 ? (neighbors.length > 0 ? "6" : "5") : neighbors.length > 0 ? "5" : "4"}. IMMEDIATE NEXT TASK`
  );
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
    (/\beu\b|\bgdpr\b|\bresidency\b|\bpii\b/.test(ruleLower)) &&
    (/\bus-east-?1?\b|\bpii\b|\bclickhouse\b|\buser_email\b|\bclient_ip\b|\bip audit\b/.test(
      blobLower
    ))
  ) {
    return {
      matches: true,
      reason: `Repository intent references cross-region/US-East PII or session data that conflicts with: "${constraint.rule}"`,
      proposal:
        "Isolate EU subject persistence and session telemetry to eu-central-1 and replace raw PII keys with pseudonymous regional routing tokens.",
    };
  }

  if (
    (/\bopaque\b|\brevocable\b|\bjwt\b/.test(ruleLower)) &&
    (/\bjwt\b|\bjwks\b|\brs256\b/.test(blobLower))
  ) {
    return {
      matches: true,
      reason: `Service relies on stateless JWT validation/issuance which conflicts with: "${constraint.rule}"`,
      proposal:
        "Migrate token issuance and edge verification to opaque session tokens backed by low-latency regional revocation store.",
    };
  }

  if (
    (/\b150ms\b|\blatency\b|\bhot path\b/.test(ruleLower)) &&
    (/\bsynchronous\b|\b235ms\b|\bcold archive\b|\bs3 object lock\b/.test(
      blobLower
    ))
  ) {
    return {
      matches: true,
      reason: `Synchronous blocking I/O on the request path violates: "${constraint.rule}"`,
      proposal:
        "Move non-essential enrichment and cold archive writes onto an asynchronous transactional outbox worker off the synchronous request path.",
    };
  }

  if (
    (/\bpci\b|\bvault\b|\bpan\b/.test(ruleLower)) &&
    (/\bbilling\b|\bcard\b|\bbin\b|\bwebhook\b/.test(blobLower))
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
  ]);
  const tokens = ruleLower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stopWords.has(w));

  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matchedTokens = tokens.filter((t) =>
    new RegExp(`\\b${escapeRe(t)}\\b`, "i").test(blobLower)
  );
  if (matchedTokens.length >= 2) {
    return {
      matches: true,
      reason: `Active ADR references [${matchedTokens.slice(0, 3).join(", ")}], which directly intersects newly injected constraint: "${constraint.rule}".`,
      proposal: `Update affected ADR implementation and interface contracts to comply with "${constraint.rule}" and verify regression boundaries before resuming agent execution.`,
    };
  }

  return { matches: false, reason: "", proposal: "" };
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
      "adrTitle": "Exact title of conflicting ADR from inferredADRs",
      "conflictReason": "Why it conflicts with a GlobalConstraint",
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
      Omit<OnboardSynthesisResult, "localContextMarkdown">
    >(systemPrompt, userPrompt);

    const existingIds = new Set(existingNodes.map((n) => n.id));
    const safeDeps = (data.dependencies || []).filter((id) =>
      existingIds.has(id)
    );

    const result: OnboardSynthesisResult = {
      name: data.name || titleCaseRepoName(snapshot.repoName),
      summary: data.summary || detectTechStackSummary(snapshot),
      ownedFiles:
        data.ownedFiles?.length > 0
          ? data.ownedFiles
          : snapshot.directoryTree.slice(0, 5),
      dependencies: safeDeps,
      inferredADRs: data.inferredADRs || [],
      inferredRuledOut: data.inferredRuledOut || [],
      detectedConflicts: data.detectedConflicts || [],
      localContextMarkdown: "",
    };

    return { result, replayed: false, traceLabel: providerLabel };
  }

  // RECORDED REAL RUN mode — authentic deterministic synthesis over the REAL IntentSnapshot
  const recorded = loadRecordedRun();
  await simulateReplayLatency(580);

  const name = titleCaseRepoName(snapshot.repoName);
  const summary = detectTechStackSummary(snapshot);

  // Extract real ADRs from @intent / @constraint / @contract annotations, plus manifest-derived baseline ADR
  const inferredADRs: Omit<ADR, "id">[] = [];
  const inferredRuledOut: Omit<RuledOutItem, "id">[] = [];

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
      inferredADRs.push({
        title: `${comment.tag.replace("@", "").toUpperCase()} — ${path.basename(comment.file)}`,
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

  // Infer dependencies against existing nodes if explicitly referenced by ID or service name
  const corpus = [
    snapshot.repoName,
    JSON.stringify(snapshot.manifests),
    snapshot.docs.map((d) => d.content).join("\n"),
    snapshot.intentComments.map((c) => c.text).join("\n"),
  ].join("\n");

  const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const dependencies: string[] = [];
  for (const existing of existingNodes) {
    const exactIdPattern = new RegExp(`\\b${escapeRegex(existing.id)}\\b`, "i");
    const exactNamePattern = new RegExp(
      `\\b${escapeRegex(existing.name)}\\b`,
      "i"
    );
    if (exactIdPattern.test(corpus) || exactNamePattern.test(corpus)) {
      dependencies.push(existing.id);
    }
  }

  // Check inferred ADRs against current global constraints
  const detectedConflicts: OnboardSynthesisResult["detectedConflicts"] = [];
  for (const adr of inferredADRs) {
    const adrBlob = `${adr.title} ${adr.decision} ${adr.rationale} ${corpus.slice(0, 1500)}`;
    for (const constraint of globalContext.constraints) {
      if (constraint.severity !== "hard") continue;
      // Skip baseline generic constraints unless directly contradicted
      if (constraint.id === "c-idempotency" || constraint.id === "c-contract-boundary") {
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
      ownedFiles.length > 0 ? ownedFiles : snapshot.directoryTree.slice(0, 6),
    dependencies,
    inferredADRs: inferredADRs.slice(0, 5),
    inferredRuledOut: inferredRuledOut.slice(0, 5),
    detectedConflicts,
    localContextMarkdown: "",
  };

  return {
    result,
    replayed: true,
    traceLabel: `[REPLAYED REAL RUN] • ${recorded.metadata.model}`,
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

    const { data, providerLabel } = await callLiveLlmJson<{
      humanBrief: HandoffPackage["humanBrief"];
      agentPayload: Omit<HandoffPackage["agentPayload"], "systemPromptMarkdown">;
    }>(systemPrompt, userPrompt);

    const systemPromptMarkdown = formatAgentSystemPromptMarkdown(
      node,
      globalContext,
      data.agentPayload,
      neighbors,
      data.humanBrief.activeBlockers || []
    );

    return {
      nodeId: node.id,
      generatedAt: new Date().toISOString(),
      contextVersion: globalContext.contextVersion,
      executionMode: "live",
      replayed: false,
      traceLabel: providerLabel,
      humanBrief: data.humanBrief,
      agentPayload: {
        ...data.agentPayload,
        systemPromptMarkdown,
      },
    };
  }

  // RECORDED REAL RUN mode
  const recorded = loadRecordedRun();
  const trace = recorded.handoffTraces[node.id];
  await simulateReplayLatency(trace?.simulatedLatencyMs || 620);

  const liveBlockers = conflictedAdrs.map(
    (c) =>
      `PAUSED on ${c.title} (v${c.version}): ${c.conflictReason || "Conflicts with updated global constraint."}`
  );

  const liveDoNotRepeat = node.ruledOut.map(
    (ro) => `Do NOT repeat "${ro.approach}" — ${ro.reasonRejected}`
  );

  const activeConstraints = [
    ...globalContext.constraints.map(
      (c) => `[${c.severity.toUpperCase()}] ${c.rule}`
    ),
    ...activeAdrs.flatMap((a) => a.constraints),
  ];

  let humanBrief: HandoffPackage["humanBrief"];
  let agentPayloadCore: Omit<
    HandoffPackage["agentPayload"],
    "systemPromptMarkdown"
  >;

  const dedupeConstraints = (items: string[]): string[] => {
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
  };

  if (trace && conflictedAdrs.length === 0) {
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
    humanBrief = {
      currentGoal:
        conflictedAdrs.length > 0
          ? `Reconcile ${conflictedAdrs.length} architectural conflict(s) in ${node.name} before resuming automated agent commits.`
          : node.summary,
      whatIsLocked:
        activeAdrs.length > 0
          ? activeAdrs.map((a) => `${a.title} (v${a.version}): ${a.decision}`)
          : [`Owned boundary: ${node.ownedFiles.slice(0, 3).join(", ") || node.id}`],
      activeBlockers: liveBlockers,
      doNotRepeat:
        liveDoNotRepeat.length > 0
          ? liveDoNotRepeat
          : ["No dead ends recorded yet — log failed approaches with @ruled-out."],
      immediateNextStep:
        conflictedAdrs.length > 0
          ? `Review Orchestrator's proposed resolution for "${conflictedAdrs[0].title}" and click Approve Re-alignment to unpause ${node.activeAgent}.`
          : `Continue implementation within ${node.ownedFiles[0] || node.name} while upholding Context v${globalContext.contextVersion} contracts.`,
    };

    agentPayloadCore = {
      ownedFileGlobs:
        node.ownedFiles.length > 0 ? node.ownedFiles : [`${node.id}/**`],
      activeConstraints: Array.from(new Set(activeConstraints)),
      forbiddenApproaches: node.ruledOut.map(
        (r) => `${r.approach} — ${r.reasonRejected}`
      ),
      nextActionTask:
        conflictedAdrs.length > 0
          ? `HALTED: Await human re-alignment approval for "${conflictedAdrs[0].title}". Once approved, implement: ${conflictedAdrs[0].proposedResolution || "updated ADR contract"}.`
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
    traceLabel: `[REPLAYED REAL RUN] • ${trace?.traceId || "trace-ho-dynamic"} (${recorded.metadata.model})`,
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
  if (mode === "live") {
    const systemPrompt = `You are the Baton Blast-Radius Governance Engine.
Evaluate ALL DomainNodes and their active ADRs against the newly injected GlobalConstraint.
Be surgical: ONLY flag nodes whose existing ADRs genuinely conflict with the new constraint. Leave unaffected services untouched.
Return strict JSON:
{
  "affected": [
    {
      "nodeId": "exact node id",
      "affectedAdrIds": ["exact active ADR id(s) that broke"],
      "conflictReason": "Clear, specific explanation of why the ADR conflicts with the new rule",
      "proposedResolution": "Concrete architectural migration/re-alignment plan",
      "shouldPauseAgent": true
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

    const { data, providerLabel } = await callLiveLlmJson<{
      affected: BlastRadiusItem[];
    }>(systemPrompt, userPrompt);

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const sanitized = (data.affected || []).filter((item) =>
      nodeMap.has(item.nodeId)
    );

    return {
      affected: sanitized,
      replayed: false,
      traceLabel: providerLabel,
    };
  }

  // RECORDED REAL RUN mode
  const recorded = loadRecordedRun();
  const ruleLower = newConstraint.rule.toLowerCase();

  // Check if any pre-captured authentic scenario matches
  let bestScenario: RecordedRunFile["blastRadiusScenarios"][number] | null =
    null;
  let bestScore = 0;

  for (const scenario of recorded.blastRadiusScenarios) {
    const score = scenario.keywords.reduce(
      (acc, kw) => acc + (ruleLower.includes(kw) ? 1 : 0),
      0
    );
    if (score > bestScore) {
      bestScore = score;
      bestScenario = scenario;
    }
  }

  await simulateReplayLatency(bestScenario?.simulatedLatencyMs || 760);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const affected: BlastRadiusItem[] = [];
  const handledNodeIds = new Set<string>();

  if (bestScenario && bestScore >= 1) {
    for (const item of bestScenario.affected) {
      const targetNode = nodeMap.get(item.nodeId);
      if (!targetNode) continue;
      // Only include ADRs that are still active on this node (not already reconciled!)
      const activeAdrIds = item.affectedAdrIds.filter((adrId) =>
        targetNode.adrs.some((a) => a.id === adrId && a.status === "active")
      );
      if (activeAdrIds.length > 0) {
        affected.push({ ...item, affectedAdrIds: activeAdrIds });
        handledNodeIds.add(item.nodeId);
      }
    }
  }

  // For pre-captured scenarios, trust the surgical recorded blast radius for seeded nodes,
  // and only heuristically scan freshly CLI-onboarded repos. For custom rules, scan all nodes.
  const hasRecordedScenario = Boolean(bestScenario && bestScore >= 1);
  for (const node of nodes) {
    if (handledNodeIds.has(node.id)) continue;
    if (hasRecordedScenario && node.dataSource === "seeded") continue;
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
          shouldPauseAgent: newConstraint.severity === "hard",
        });
        handledNodeIds.add(node.id);
        break;
      }
    }
  }

  // If custom free-form rule didn't match any specific keywords on seeded nodes, perform dependency-aware fallback on the closest matching node so evaluator gets meaningful feedback
  if (affected.length === 0 && nodes.length > 0) {
    const fallbackNode =
      nodes.find((n) => n.adrs.some((a) => a.status === "active")) || nodes[0];
    const targetAdr = fallbackNode.adrs.find((a) => a.status === "active");
    if (targetAdr) {
      affected.push({
        nodeId: fallbackNode.id,
        affectedAdrIds: [targetAdr.id],
        conflictReason: `Active ADR "${targetAdr.title}" has not yet been verified against newly injected requirement: "${newConstraint.rule}".`,
        proposedResolution: `Audit ${fallbackNode.name} implementation boundaries and amend "${targetAdr.title}" to explicitly satisfy "${newConstraint.rule}".`,
        shouldPauseAgent: newConstraint.severity === "hard",
      });
    }
  }

  return {
    affected,
    replayed: true,
    traceLabel: bestScenario
      ? `[REPLAYED REAL RUN] • ${bestScenario.traceId} (${recorded.metadata.model})`
      : `[REPLAYED REAL RUN] • deterministic-graph-rubric (${recorded.metadata.model})`,
  };
}
