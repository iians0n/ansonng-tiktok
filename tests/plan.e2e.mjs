import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { startWorkspace } from "../scripts/workspace.mjs";

test("Host can draft and revise proposed work, and reviewers see only their selected pod", {
  timeout: 30_000,
}, async t => {
  const app = await startWorkspace({ BATON_DEMO_MODE: "1", BATON_PLAN_DEMO: "1" });
  t.after(() => app.close());
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 } });
  page.setDefaultTimeout(7000);
  await page.goto(app.origin + "/dashboard/plan");
  await page.getByText("Local rehearsal.", { exact: true }).waitFor();
  await page.getByLabel("Idea", { exact: true }).fill("Share the revision number between services.");
  await page.getByRole("button", { name: "Start local draft", exact: true }).click();
  await page.getByText("Local template ready. Edit it before sharing.", { exact: true }).waitFor();
  await page.getByLabel("Plan document", { exact: true }).fill("The producer sends an integer. Check the consumer.");
  const specs = [
    ["Realtime Sync Engine · Test User 1", "Confirm the producer schema", "Check revision type."],
    ["Event & Trace Telemetry · Test User 3", "Check the event consumer", "Review the integer parsing."],
  ];
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  const publish = page.getByRole("button", { name: "Share proposals", exact: true });
  for (const [index, [label, title, instructions]] of specs.entries()) {
    await page.getByRole("button", { name: "Add assignment", exact: true }).click();
    const form = page.getByRole("group", { name: "Assignment " + (index + 1), exact: true });
    const pod = form.getByRole("combobox", { name: "Pod", exact: true });
    assert.equal(await pod.inputValue(), "");
    assert.equal(await save.isEnabled(), false);
    await pod.selectOption({ label });
    await form.getByRole("textbox", { name: "Title", exact: true }).fill(title);
    await form.getByRole("textbox", { name: "Instructions", exact: true }).fill(instructions);
  }
  await save.click();
  await publish.click();
  const inbox = page.getByRole("combobox", { name: "Pod inbox", exact: true });
  const item = (name) => page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  await inbox.selectOption({ label: specs[0][0] });
  await item(specs[0][1]).getByRole("button", { name: "Accept", exact: true }).click();
  await item(specs[0][1]).getByText(/Version 1 · Accepted/).waitFor();
  assert.equal(await item(specs[1][1]).count(), 0);
  await inbox.selectOption({ label: specs[1][0] });
  await item(specs[1][1]).getByLabel("Feedback (required to send back)").fill("Add the missing-field case.");
  await item(specs[1][1]).getByRole("button", { name: "Send back", exact: true }).click();
  await item(specs[1][1]).getByText(/Version 1 · Sent back/).waitFor();
  await page.getByRole("group", { name: "Assignment 2", exact: true })
    .getByRole("textbox", { name: "Instructions", exact: true }).fill("Review parsing and the missing-field case.");
  await save.click();
  await publish.click();
  await item(specs[1][1]).getByText(/Version 2 · Needs a decision/).waitFor();
  await inbox.selectOption({ label: specs[0][0] });
  await item(specs[0][1]).getByText(/Version 1 · Accepted/).waitFor();
});
