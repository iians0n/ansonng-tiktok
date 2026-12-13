import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const ROOT_DIR = path.resolve(import.meta.dirname, "..");
let tempDir;
let db;
let runtime;

before(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-runtime-provider-"));
  const libOut = path.join(tempDir, "lib");
  fs.mkdirSync(libOut);
  fs.symlinkSync(path.join(ROOT_DIR, "node_modules"), path.join(tempDir, "node_modules"), "dir");
  for (const file of fs.readdirSync(path.join(ROOT_DIR, "src/lib")).filter((name) => name.endsWith(".ts"))) {
    const source = fs.readFileSync(path.join(ROOT_DIR, "src/lib", file), "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    fs.writeFileSync(path.join(libOut, file.replace(/\.ts$/, ".js")), compiled.outputText);
  }
  process.env.BATON_DB_PATH = path.join(tempDir, "provider.db");
  process.env.BATON_FAST_REPLAY = "1";
  const base = require(path.join(libOut, "db.js"));
  const agentRuntime = require(path.join(libOut, "agent-runtime.js"));
  db = base;
  runtime = agentRuntime;
});

after(() => {
  delete process.env.BATON_DB_PATH;
  delete process.env.BATON_FAST_REPLAY;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

test("native tool loop uses configured provider and does not replay after a committed write", async () => {
  const savedEnv = {
    provider: process.env.BATON_LLM_PROVIDER,
    openai: process.env.OPENAI_API_KEY,
    gemini: process.env.GEMINI_API_KEY,
    openaiModel: process.env.OPENAI_MODEL,
    geminiModel: process.env.GEMINI_MODEL,
    demo: process.env.BATON_DEMO_MODE,
  };
  const originalFetch = globalThis.fetch;
  try {
    process.env.BATON_LLM_PROVIDER = "openai";
    delete process.env.BATON_DEMO_MODE;
    process.env.OPENAI_API_KEY = "test-placeholder";
    process.env.GEMINI_API_KEY = "test-placeholder";
    process.env.OPENAI_MODEL = "provider-test-model";
    delete process.env.GEMINI_MODEL;
    db.resetWorkspace("real_repos");

    const requests = [];
    globalThis.fetch = async (url, init) => {
      const parsed = new URL(url);
      const payload = JSON.parse(init.body);
      requests.push({ host: parsed.hostname, model: payload.model });
      if (requests.length === 1) {
        return Response.json({
          choices: [{ message: {
            tool_calls: [{
              id: "call-1",
              function: { name: "baton_delegate_task", arguments: JSON.stringify({
                toNodeId: "sync-engine",
                title: "Review tenant validation",
                instructions: "Check the tenant_region validation path.",
              }) },
            }],
          } }],
        });
      }
      return Response.json({ error: "simulated provider failure after write" }, { status: 503 });
    };

    const turn = await runtime.runAutonomousAgentTurn({
      targetNode: db.getDomainNode("auth-service"),
      globalContext: db.getGlobalContext(),
      promptText: "Delegate the tenant validation check to sync-engine.",
      history: [],
      mode: "live",
      useLocalCli: false,
      spaceId: "space-core",
    });

    assert.equal(requests.length, 2);
    assert.deepEqual(requests.map((request) => request.host), ["api.openai.com", "api.openai.com"]);
    assert.deepEqual(requests.map((request) => request.model), ["provider-test-model", "provider-test-model"]);
    assert.equal(db.listAgentTasks().filter((task) => task.title === "Review tenant validation").length, 1);
    assert.equal(turn.traceLabel, "Partial Live MCP Tool Loop");
    assert.equal(turn.replayed, false);
    assert.ok(turn.delegatedTasks.some((task) => task.title === "Review tenant validation"));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries({
      BATON_LLM_PROVIDER: savedEnv.provider,
      OPENAI_API_KEY: savedEnv.openai,
      GEMINI_API_KEY: savedEnv.gemini,
      OPENAI_MODEL: savedEnv.openaiModel,
      GEMINI_MODEL: savedEnv.geminiModel,
      BATON_DEMO_MODE: savedEnv.demo,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("Team replies use saved history only with explicit live mode and keep the note during provider failure", async () => {
  const { chatWithTeam } = require(path.join(tempDir, "lib/team.js"));
  const originalFetch = globalThis.fetch;
  const keys = ["BATON_LLM_PROVIDER", "OPENAI_API_KEY", "BATON_DEMO_MODE"];
  const saved = keys.map(key => [key, process.env[key]]);
  try {
    delete process.env.BATON_DEMO_MODE;
    process.env.BATON_LLM_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "isolated-test-key";
    db.resetWorkspace("empty");
    const requests = [];
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      if (requests.length > 1) throw new Error("Private provider failure");
      return Response.json({ choices: [{ message: { content: JSON.stringify({ reply: "Convert on the web." }) } }] });
    };
    await chatWithTeam({ name:"Rin", message:"Handoff: send Celsius to the web." });
    assert.equal(requests.length, 0);
    const live = await chatWithTeam({ name:"Lee", message:"Which client converts?", mode:"live" });
    assert.equal(live.reply, "Convert on the web.");
    assert.match(requests[0].messages[1].content, /send Celsius/);
    const fallback = await chatWithTeam({ name:"Rin", message:"Handoff: mobile also converts.", mode:"live" });
    assert.equal(fallback.snapshot.mode, "replay");
    assert.ok(fallback.snapshot.messages.some(m => m.body.includes("mobile also converts")));
    assert.match(fallback.snapshot.messages.at(-1).traceLabel, /provider unavailable/);
    assert.doesNotMatch(JSON.stringify(fallback), /Private provider failure|isolated-test-key/);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k,v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("OpenAI reasoning models honor OPENAI_REASONING_EFFORT and omit temperature", async () => {
  const { buildOpenAiChatOptions, compileHandoffPackage } = require(path.join(tempDir, "lib/llm.js"));
  const originalFetch = globalThis.fetch;
  const keys = ["BATON_LLM_PROVIDER", "OPENAI_API_KEY", "OPENAI_MODEL", "OPENAI_REASONING_EFFORT", "BATON_DEMO_MODE"];
  const saved = keys.map(key => [key, process.env[key]]);
  try {
    delete process.env.BATON_DEMO_MODE;
    process.env.BATON_LLM_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "isolated-test-key";
    process.env.OPENAI_MODEL = "gpt-6.2-sol";
    process.env.OPENAI_REASONING_EFFORT = "low";

    const status = db.detectLlmStatus();
    assert.deepEqual(status, {
      configured: true,
      provider: "openai",
      model: "gpt-6.2-sol",
      reasoningEffort: "low",
    });
    assert.deepEqual(buildOpenAiChatOptions("gpt-6.2-sol", "low"), { reasoning_effort: "low" });
    assert.deepEqual(buildOpenAiChatOptions("gpt-6.2-sol", null), {});
    assert.deepEqual(buildOpenAiChatOptions("gpt-4o-mini", null), { temperature: 0.2 });

    db.resetWorkspace("real_repos");
    const bodies = [];
    globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      if (bodies.length === 1) {
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ currentGoal: "Ship token rotation safely." }) } }],
        });
      }
      return Response.json({
        choices: [{ message: { content: "Verified sync status across peers." } }],
      });
    };

    const node = db.getDomainNode("auth-service");
    const handoff = await compileHandoffPackage(node, db.getGlobalContext(), [], [], "live", []);
    assert.equal(handoff.traceLabel, "Goal summarized by LIVE API • openai/gpt-6.2-sol (low) · workspace facts from SQLite");
    assert.equal(bodies[0].model, "gpt-6.2-sol");
    assert.equal(bodies[0].reasoning_effort, "low");
    assert.equal("temperature" in bodies[0], false);

    const turn = await runtime.runAutonomousAgentTurn({
      targetNode: node,
      globalContext: db.getGlobalContext(),
      promptText: "Summarize current status.",
      history: [],
      mode: "live",
      useLocalCli: false,
      spaceId: "space-core",
    });
    assert.equal(turn.traceLabel, "Live MCP Tool Loop (OpenAI gpt-6.2-sol · low)");
    assert.equal(bodies[1].model, "gpt-6.2-sol");
    assert.equal(bodies[1].reasoning_effort, "low");
    assert.equal("temperature" in bodies[1], false);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
