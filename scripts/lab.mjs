#!/usr/bin/env node
import { once } from "node:events";
import { copyFile, lstat, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { startWorkspace } from "./workspace.mjs";

const root = resolve(import.meta.dirname, "..");
const EXAMPLES = Object.freeze({
  weather: Object.freeze([
    ["weather-api", ["README.md", "package.json", "server.mjs", "test/api.test.mjs"]],
    [
      "weather-web",
      [
        "README.md",
        "package.json",
        "server.mjs",
        "src/unit-conversion.js",
        "test/unit-conversion.test.mjs",
        "public/index.html",
        "public/app.js",
        "public/style.css",
      ],
    ],
  ]),
  amulet: Object.freeze([
    ["amulet-api", ["README.md", "package.json", "server.mjs", "test/craft.test.mjs"]],
    [
      "amulet-web",
      [
        "package.json",
        "server.mjs",
        "src/craft-request.js",
        "src/craft-request.test.mjs",
        "test/workshop.test.mjs",
        "public/index.html",
        "public/app.js",
        "public/style.css",
      ],
    ],
  ]),
});

/** Copy a fixed list of ordinary files, creating parents, into a fresh lab folder. */
export async function copyLabExamples(kind, destination, examplesRoot = join(root, "examples")) {
  if (!Object.hasOwn(EXAMPLES, kind))
    throw new Error(`Unknown lab '${kind}'. Choose ${Object.keys(EXAMPLES).join(" or ")}.`);
  await mkdir(destination, { recursive: true });
  for (const [project, files] of EXAMPLES[kind]) {
    for (const relative of files) {
      const source = join(examplesRoot, kind, project, relative);
      const info = await lstat(source);
      if (!info.isFile() || info.isSymbolicLink())
        throw new Error(`Expected a regular example file at ${source}`);
      const target = join(destination, project, relative);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(source, target);
    }
  }
}

export async function startLab(kind = "weather") {
  if (!Object.hasOwn(EXAMPLES, kind))
    throw new Error(`Unknown lab '${kind}'. Choose ${Object.keys(EXAMPLES).join(" or ")}.`);
  const workspace = await startWorkspace();
  try {
    const labDir = join(workspace.dir, "lab");
    const projectsDir = join(labDir, "examples");
    await copyLabExamples(kind, projectsDir);
    return { ...workspace, labDir, projectsDir, kind };
  } catch (error) {
    await workspace.close();
    throw error;
  }
}

function quote(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function formatInstructions(lab) {
  const cli = join(root, "cli/baton.mjs");
  const mcp = join(root, "examples/call-tool.mjs");
  const common = [
    `export BATON_URL=${quote(lab.origin)}`,
    // zsh may expand aliases before a pasted multi-line block runs. Functions
    // also pin this checkout and its Node binary over a global installation.
    `function baton { ${quote(process.execPath)} ${quote(cli)} "$@"; }`,
    `function mcp-call { ${quote(process.execPath)} ${quote(mcp)} "$@"; }`,
  ].join("\n");
  const api = `${lab.kind}-api`;
  const web = `${lab.kind}-web`;
  const apiPort = lab.kind === "weather" ? 4181 : 4281;
  const webPort = lab.kind === "weather" ? 4180 : 4280;
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const runWeb = `API_URL=${apiOrigin} PORT=${webPort} npm start`;
  const question =
    lab.kind === "weather"
      ? {
          subject: "Temperature units",
          body: "Does GET /api/weather return Celsius or Fahrenheit?",
        }
      : { subject: "Craft request", body: "Which fields should the form send to POST /api/craft?" };
  const args = JSON.stringify({ fromNodeId: web, toNodeId: api, ...question });
  return [
    `Baton ${lab.kind} lab is running at ${lab.origin}`,
    `Dashboard: ${lab.origin}/dashboard`,
    `Two disposable checkouts are at ${lab.projectsDir}. Both start unregistered. Onboard each in its own terminal with --no-agent-files.`,
    "",
    "Terminal 1 · service API",
    common,
    `cd ${quote(join(lab.projectsDir, api))}`,
    "baton init --plan --no-agent-files",
    `baton init --owner Maya --agent API --mode replay --no-agent-files`,
    "",
    "Terminal 2 · browser app",
    common,
    `cd ${quote(join(lab.projectsDir, web))}`,
    `baton init --owner Rin --agent Web --mode replay --no-agent-files`,
    "mcp-call baton_list_pods",
    "",
    "Optional peer question · run once in Terminal 2",
    `mcp-call baton_ask_peer ${quote(args)}`,
    "",
    `Open ${lab.origin}/dashboard to inspect the question.`,
    "",
    "Optional app servers · run each in a separate foreground terminal after onboarding",
    "",
    "API",
    `cd ${quote(join(lab.projectsDir, api))}`,
    `PORT=${apiPort} npm start`,
    "",
    "Web",
    `cd ${quote(join(lab.projectsDir, web))}`,
    runWeb,
    `Open http://127.0.0.1:${webPort} to use the mock app. Press Ctrl+C in each app terminal to stop its server.`,
    "When finished, press Ctrl+C here to stop Baton and remove its temporary workspace.",
  ].join("\n");
}

async function main() {
  const kind = process.argv[2] || "weather";
  if (process.argv.length > 3 || !Object.hasOwn(EXAMPLES, kind)) {
    console.error(`Usage: node scripts/lab.mjs [weather|amulet]`);
    process.exitCode = 2;
    return;
  }
  const lab = await startLab(kind);
  try {
    console.log(formatInstructions(lab));
    await Promise.race([
      once(process, "SIGINT"),
      once(process, "SIGTERM"),
      once(lab.child, "exit"),
    ]);
  } finally {
    console.log("\nStopping the lab and removing its temporary workspace...");
    await lab.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
