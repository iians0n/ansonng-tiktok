import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { startWorkspace } from "../scripts/workspace.mjs";

test("Two teammates can share an update in the browser, retry safely and copy one MCP URL", async (t) => {
  const app = await startWorkspace({ BATON_CLOUD_MODE: "1" });
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  t.after(async () => {
    await browser.close();
    await app.close();
  });
  const errors = [];
  const page = async (width, height) => {
    const tab = await browser.newPage({
      viewport: { width, height },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    tab.setDefaultTimeout(8000);
    tab.on("pageerror", (err) => errors.push(err.message));
    return tab;
  };
  const desktop = await page(1366, 860);
  const phone = await page(390, 844);
  const photo = (tab, name) =>
    process.env.BATON_TEAM_SCREENSHOTS
      ? tab.screenshot({
          animations: "disabled",
          path: process.env.BATON_TEAM_SCREENSHOTS + "/" + name + ".png",
        })
      : Promise.resolve();
  const noOverflow = async (tab) =>
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await desktop.goto(app.origin);
  await desktop.getByRole("link", { name: "Open workspace", exact: true }).first().click();
  await desktop.getByRole("button", { name: "Ask what changed" }).waitFor();
  await photo(desktop, "team-empty");
  await desktop.getByRole("button", { name: "Connect MCP" }).click();
  const dialog = desktop.getByRole("dialog");
  const endpoint = app.origin + "/api/mcp";
  await dialog.getByText(endpoint, { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Copy URL" }).click();
  await dialog.getByText("Copied", { exact: true }).first().waitFor();
  assert.equal(await desktop.evaluate(() => navigator.clipboard.readText()), endpoint);
  await photo(desktop, "team-connect");
  await desktop.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await phone.goto(app.origin + "/team?connect=1");
  await phone.getByRole("dialog").waitFor();
  await noOverflow(phone);
  await photo(phone, "team-mobile-connect");
  await phone.getByRole("button", { name: "Close", exact: true }).click();
  await desktop.getByRole("button", { name: "Join this team" }).click();
  await desktop.getByPlaceholder("Name", { exact: true }).fill("Rin");
  await desktop.getByLabel("Team or project").fill("Weather API");
  await desktop.getByRole("button", { name: "Join team", exact: true }).click();
  await desktop.getByText("You’re in.", { exact: false }).waitFor();
  const note = "Handoff: /forecast sends Celsius. Convert only on the web.";
  const input = desktop.getByRole("textbox", { name: "Message your team" });
  await input.fill(note + " ");
  let attempts = 0;
  await desktop.route("**/api/team", async (route) => {
    if (route.request().method() !== "POST" || ++attempts > 1) return route.continue();
    const response = await route.fetch();
    assert.ok(response.ok());
    await route.abort("failed");
  });
  await input.press("Enter");
  await desktop.getByRole("alert").filter({ hasText: /fetch/i }).waitFor();
  assert.equal((await input.inputValue()).trim(), note);
  await input.press("Enter");
  await desktop.waitForFunction(() => !document.querySelector("textarea").value);
  assert.equal(attempts, 2);
  const messages = (tab) => tab.getByRole("article");
  await messages(phone).filter({ hasText: note }).waitFor();
  assert.equal(await messages(phone).filter({ hasText: note }).count(), 1);
  await phone.getByLabel("Your name", { exact: true }).fill("Lee");
  const mobile = phone.getByLabel("Message your team");
  await mobile.fill("What changed?");
  await mobile.press("Enter");
  await messages(desktop)
    .filter({ hasText: "Recent shared updates" })
    .filter({ hasText: "/forecast" })
    .waitFor();
  await phone.reload();
  await phone.getByRole("dialog").waitFor({ state: "hidden" });
  await messages(phone).filter({ hasText: "What changed?" }).waitFor();
  assert.equal(await phone.getByLabel("Your name", { exact: true }).inputValue(), "Lee");
  assert.equal(await phone.getByRole("dialog").count(), 0);
  await noOverflow(desktop);
  await noOverflow(phone);
  await photo(desktop, "team-chat");
  await photo(phone, "team-mobile");
  assert.deepEqual(errors, []);
});
