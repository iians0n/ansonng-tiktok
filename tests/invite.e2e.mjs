import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { startWorkspace } from "../scripts/workspace.mjs";
import { createMemberJoin } from "../src/lib/member-join.mjs";

// Exercise the exact copied command with a clean cwd, a minimal PATH and no
// checkout, provider keys, workspace passcode or existing member session.
function pasteInTerminal(command, dir, input) {
  return new Promise((resolve) => {
    const shell = process.platform === "darwin" ? "/bin/zsh" : "/bin/bash";
    const child = execFile(shell, ["-c", command], {
      cwd: dir,
      env: { HOME: dir, PATH: dirname(process.execPath) + ":/usr/bin:/bin" },
      timeout: 15_000,
    }, (error, stdout, stderr) => resolve({ code: error ? error.code || 1 : 0, stdout, stderr }));
    child.stdin.on("error", () => {}); // A rejected invite can exit before reading stdin.
    child.stdin.end(input);
  });
}

test("An operator copies a one-use command and a teammate chats from an empty folder", {
  skip: process.platform === "win32" && "The copyable command uses Bash or zsh.",
  timeout: 60_000,
}, async (t) => {
  const passcode = randomUUID();
  const app = await startWorkspace({ BATON_ACCESS_TOKEN: passcode, BATON_CLOUD_MODE: "1" });
  t.after(() => app.close());
  const dir = await mkdtemp(join(tmpdir(), "baton-invited-terminal-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  t.after(() => browser.close());
  const operator = await browser.newPage({ permissions: ["clipboard-read", "clipboard-write"] });
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  for (const tab of [operator, guest]) {
    tab.setDefaultTimeout(8000);
    tab.on("pageerror", (error) => errors.push(error.name));
  }
  await operator.goto(app.origin + "/team");
  await operator.getByLabel("Workspace Passcode").fill(passcode);
  await operator.getByRole("button", { name: "Unlock Workspace" }).click();
  await operator.getByRole("button", { name: "Add member", exact: true }).click();
  await operator.getByLabel("Member name", { exact: true }).fill("Kai");
  await operator.getByLabel("Pod or team", { exact: true }).fill("Export");
  await operator.getByRole("button", { name: "Create invite" }).click();

  await operator.getByRole("button", { name: "Copy link", exact: true }).click();
  await operator.getByText("Copied link.", { exact: true }).waitFor();
  const link = new URL(await operator.evaluate(() => navigator.clipboard.readText()));
  assert.equal(link.origin, app.origin);
  assert.equal(link.pathname, "/join");
  assert.equal(link.search, "");
  const invite = new URLSearchParams(link.hash.slice(1)).get("invite");
  const { command: expected, url } = createMemberJoin(app.origin, invite);
  assert.ok(link.href === url);
  const requested = [];
  guest.on("request", (r) => requested.push(r.url()));
  await guest.goto(link.href);
  await guest.getByRole("button", { name: "Join in browser" }).waitFor();
  assert.equal(new URL(guest.url()).hash, "");
  assert.ok(requested.every((requestUrl) => !requestUrl.includes(invite)));
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await operator.bringToFront();
  await operator.getByRole("button", { name: "Copy command", exact: true }).click();
  await operator.getByText("Copied command.", { exact: true }).waitFor();
  const command = await operator.evaluate(() => navigator.clipboard.readText());
  // Only run the exact reviewed client for this issued loopback invite.
  assert.ok(command === expected && !command.includes(passcode) && !command.includes("\n"));
  const ownerNote = "Note: confirm the public export has two rows.";
  await operator.getByLabel("Your name", { exact: true }).fill("Reviewer");
  const composer = operator.getByLabel("Message your team", { exact: true });
  await composer.fill(ownerNote);
  await composer.press("Enter");
  await operator.getByRole("article").filter({ hasText: ownerNote }).waitFor();

  const memberNote = "Note: I checked both rows in the public export.";
  const joined = await pasteInTerminal(command, dir, `/read\n${memberNote}\n/quit\n`);
  assert.equal(joined.code, 0);
  assert.ok(joined.stdout.includes("Connected as Kai (Export)."));
  assert.ok(joined.stdout.includes("Reviewer: " + ownerNote));
  assert.match(joined.stdout, /Baton \(built-in reply\): .*saved/i);
  assert.ok(![passcode, invite, "bts_"].some((secret) => (joined.stdout + joined.stderr).includes(secret)));
  const shared = operator.getByRole("article").filter({ hasText: memberNote });
  await shared.getByText("Kai", { exact: true }).waitFor();
  assert.equal(await shared.count(), 1);
  assert.deepEqual(await readdir(dir), []);

  const reused = await pasteInTerminal(command, dir, "/quit\n");
  assert.notEqual(reused.code, 0);
  assert.match(reused.stderr, /fresh invite/i);
  await operator.getByRole("button", { name: "Revoke invite", exact: true }).click();
  await operator.getByText(/have been revoked/i).waitFor();
  assert.deepEqual(errors, []);
});
