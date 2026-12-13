import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { startWorkspace } from "../scripts/workspace.mjs";
import { createMemberJoin } from "../src/lib/member-join.mjs";

test("Separate invitees get scoped terminal pokes, decisions and revised versions", {
  timeout: 35_000,
  skip: process.platform === "win32" && "Uses POSIX shell launchers",
}, async (t) => {
  const operator = randomUUID();
  const app = await startWorkspace({ BATON_ACCESS_TOKEN: operator, BATON_CLOUD_MODE: "1" });
  const children = [];
  t.after(async () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await app.close();
  });
  const request = async (path, body, token = operator) => fetch(app.origin + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(4000),
  });
  const json = async (...args) => {
    const response = await request(...args);
    assert.ok(response.ok, "Workspace request HTTP " + response.status);
    return response.json();
  };

  async function join(name, team, shell) {
    const { invite } = await json("/api/member", { action: "invite", name, team });
    const { command } = createMemberJoin(app.origin, invite);
    const child = spawn(shell, ["-c", command], {
      cwd: tmpdir(), env: { PATH: dirname(process.execPath) }, stdio: ["pipe", "pipe", "pipe"],
    });
    const done = once(child, "close");
    children.push(child);
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", s => { output += s; });
    const wait = async (piece) => {
      for (let i = 0; i < 350; i++) {
        if (output.includes(piece)) return;
        if (child.exitCode !== null || child.signalCode !== null) break;
        await delay(20);
      }
      assert.fail("Expected terminal to show " + piece);
    };
    await wait("Connected as " + name + " (" + team + ").");
    return { child, done, wait, send: line => child.stdin.write(line + "\n"), saw: text => output.includes(text) };
  }
  const [rin, lee] = await Promise.all([
    join("Rin", "Weather API", "/bin/sh"),
    join("Lee", "Weather Web", process.platform === "darwin" ? "/bin/zsh" : "/bin/bash"),
  ]);
  const { members } = await json("/api/team");
  const [api, web] = ["Rin", "Lee"].map(name => members.find(m => m.owner === name).id);
  const assignments = [
    { id: "api-test", podId: api, title: "Confirm Celsius", instructions: "Check the producer schema." },
    { id: "web-test", podId: web, title: "Check web conversion", instructions: "Review the unit conversion once." },
  ];
  const plan = (body) => json("/api/plan", body);
  const save = async (expectedRevision) => (await plan({ action: "save", expectedRevision,
    idea: "Show the right temperature", document: "The API sends Celsius", assignments })).plan.revision;
  let revision = await save(0);
  revision = (await plan({ action: "publish", expectedRevision: revision })).plan.revision;
  await Promise.all([rin.wait("New proposal: Confirm Celsius"), lee.wait("New proposal: Check web conversion")]);
  assert.equal(rin.saw("Check web conversion"), false);
  assert.equal(lee.saw("Confirm Celsius"), false);
  rin.send("/plan");
  lee.send("/plan");
  await Promise.all([rin.wait("1. Confirm Celsius (v1)"), lee.wait("1. Check web conversion (v1)")]);
  rin.send("/yes 1");
  await rin.wait("Accepted. You can start when ready; Baton has not run any code.");

  // The test deliberately retains Lee's old on-screen review, then publishes a correction.
  assignments[1] = { ...assignments[1], instructions: "Also check a below-freezing temperature." };
  revision = await save(revision);
  await plan({ action: "publish", expectedRevision: revision });
  await lee.wait("Updated proposal: Check web conversion (v2)");
  lee.send("/yes 1");
  await lee.wait("The item changed or was already reviewed.");
  lee.send("/plan");
  await lee.wait("1. Check web conversion (v2)");
  lee.send("/back 1 Add an explicit freezing-point example");
  await lee.wait("Sent back with your feedback.");
  const statuses = (await plan()).plan.proposals.map(p => [p.id, p.version, p.status, p.feedback]);
  assert.deepEqual(statuses, [
    ["api-test", 1, "accepted", ""],
    ["web-test", 2, "sent_back", "Add an explicit freezing-point example"],
  ]);
  rin.send("/quit");
  lee.send("/quit");
  assert.deepEqual(await Promise.all([rin.done, lee.done]), [[0, null], [0, null]]);
});
