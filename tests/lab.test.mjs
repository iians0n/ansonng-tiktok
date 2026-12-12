import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { copyLabExamples, formatInstructions, startLab } from "../scripts/lab.mjs";

test("a fresh weather lab serves an empty workspace and copies only runnable examples", async (t) => {
  const lab = await startLab("weather");
  t.after(() => lab.close());

  const response = await fetch(`${lab.origin}/api/state`);
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.nodes.length, 0);
  assert.equal(state.messages.length, 0);
  assert.equal(state.tasks.length, 0);

  const web = await readFile(join(lab.projectsDir, "weather-web", "public", "index.html"), "utf8");
  assert.match(web, /Weather/);
  assert.deepEqual((await readdir(join(lab.projectsDir, "weather-api"))).sort(), [
    "README.md",
    "package.json",
    "server.mjs",
    "test",
  ]);
  assert.equal(lab.kind, "weather");
  const instructions = formatInstructions(lab);
  assert.match(instructions, new RegExp(lab.origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(instructions, /--no-agent-files/);
  assert.match(instructions, /function mcp-call/);
  assert.doesNotMatch(instructions, /alias baton=/);
  assert.match(instructions, /Optional app servers/);
  assert.doesNotMatch(instructions, /> server\.log/);
  assert.match(instructions, /Ctrl\+C/);
  // Execute the printed onboarding instructions, including the real stdio tool.
  const block = (heading) => instructions.split(heading + "\n")[1].split("\n\n")[0];
  const ask = block("Optional peer question · run once in Terminal 2");
  const terminals = [
    block("Terminal 1 · service API"),
    block("Terminal 2 · browser app") + "\n" + ask,
  ];
  const shell = process.platform === "darwin" ? "/bin/zsh" : "/bin/bash";
  for (const commands of terminals) {
    const result = spawnSync(shell, ["-ec", commands], {
      encoding: "utf8",
      timeout: 20_000,
      env: { HOME: lab.dir, PATH: process.env.PATH },
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
  }
  const registered = await fetch(`${lab.origin}/api/state`).then((r) => r.json());
  assert.deepEqual(registered.nodes.map((n) => n.id).sort(), ["weather-api", "weather-web"]);
  assert.ok(
    registered.messages.some((m) => m.status === "open" && m.subject === "Temperature units"),
  );
});

test("an amulet lab starts a second empty workspace and prints both foreground server commands", async (t) => {
  const lab = await startLab("amulet");
  t.after(() => lab.close());
  const response = await fetch(`${lab.origin}/api/state`);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).nodes, []);
  assert.match(formatInstructions(lab), /PORT=4281 npm start/);
  assert.match(formatInstructions(lab), /API_URL=http:\/\/127\.0\.0\.1:4281 PORT=4280 npm start/);
});

test("the amulet copier handles spaces and ignores unlisted and hidden files", async (t) => {
  const sourceRoot = await mkdtemp(join(tmpdir(), "lab source "));
  const destination = await mkdtemp(join(tmpdir(), "lab destination "));
  t.after(async () =>
    Promise.all([
      rm(sourceRoot, { recursive: true, force: true }),
      rm(destination, { recursive: true, force: true }),
    ]),
  );
  const amuletApi = join(sourceRoot, "amulet", "amulet-api");
  await mkdir(join(amuletApi, "test"), { recursive: true });
  await writeFile(join(amuletApi, "README.md"), "safe source");
  await writeFile(join(amuletApi, "package.json"), "{}");
  await writeFile(join(amuletApi, "server.mjs"), "export {};");
  await writeFile(join(amuletApi, "test", "craft.test.mjs"), "export {};");
  await writeFile(join(amuletApi, ".env"), "secret");
  await writeFile(join(amuletApi, "personal.db"), "private");

  const web = join(sourceRoot, "amulet", "amulet-web");
  await mkdir(join(web, "public"), { recursive: true });
  await mkdir(join(web, "src"), { recursive: true });
  await mkdir(join(web, "test"), { recursive: true });
  await writeFile(join(web, "src", "craft-request.js"), "export {};");
  await writeFile(join(web, "src", "craft-request.test.mjs"), "export {};");
  await writeFile(join(web, "test", "workshop.test.mjs"), "export {};");
  await writeFile(join(web, "package.json"), "{}");
  await writeFile(join(web, "server.mjs"), "export {};");
  await writeFile(join(web, "public", "index.html"), "<h1>Workshop</h1>");
  await writeFile(join(web, "public", "app.js"), "");
  await writeFile(join(web, "public", "style.css"), "");

  const target = join(destination, "folder with spaces");
  await copyLabExamples("amulet", target, sourceRoot);
  assert.equal(await readFile(join(target, "amulet-api", "README.md"), "utf8"), "safe source");
  assert.equal(
    await readFile(join(target, "amulet-web", "public", "index.html"), "utf8"),
    "<h1>Workshop</h1>",
  );
  await assert.rejects(readFile(join(target, "amulet-api", ".env")));
  await assert.rejects(readFile(join(target, "amulet-api", "personal.db")));
  const leakedFile = join(sourceRoot, "credentials.json");
  await writeFile(leakedFile, '{"secret":"never copy"}');
  await unlink(join(amuletApi, "server.mjs"));
  await symlink(leakedFile, join(amuletApi, "server.mjs"));
  await assert.rejects(
    copyLabExamples("amulet", join(destination, "symlink attack"), sourceRoot),
    /regular example file/,
  );
});

test("the lab command rejects unsupported names without starting a server", () => {
  const result = spawnSync(process.execPath, ["scripts/lab.mjs", "production"], {
    encoding: "utf8",
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: node scripts\/lab\.mjs/);
});
