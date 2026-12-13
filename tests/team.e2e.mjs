import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { chromium } from "playwright";
import { startWorkspace } from "../scripts/workspace.mjs";

test("The original dashboard connects MCP in place and shares one Baton Brain history", async (t) => {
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
  const entry = desktop.getByRole("link", { name: "Open workspace", exact: true });
  assert.ok((await entry.count()) > 0);
  for (const link of await entry.all()) assert.equal(await link.getAttribute("href"), "/dashboard");
  assert.equal(await desktop.locator('a[href^="/team"]').count(), 0);
  await entry.first().click();
  await desktop.waitForURL(app.origin + "/dashboard");
  await desktop.getByRole("button", { name: "Baton Channels" }).waitFor();
  await desktop.getByRole("button", { name: "Context & Handoff" }).waitFor();
  await desktop.locator(".baton-chromatic-bar").waitFor();
  assert.equal(await desktop.locator('a[href^="/team"]').count(), 0);
  await photo(desktop, "workspace-dashboard");

  // The setup dialog is an overlay. Opening it must not replace an in-progress draft.
  const draft = desktop.locator("textarea:visible").first();
  await draft.fill("Keep this draft");
  const connect = desktop.getByRole("button", { name: "Connect MCP", exact: true });
  await connect.click();
  const dialog = desktop.getByRole("dialog");
  const endpoint = app.origin + "/api/mcp";
  await dialog.getByText(endpoint, { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Copy URL" }).click();
  await dialog.getByText("Copied", { exact: true }).first().waitFor();
  const copied = await desktop.evaluate(() => navigator.clipboard.readText());
  assert.equal(copied, endpoint);
  await photo(desktop, "workspace-connect");
  await dialog.getByText("Manual configuration").click();
  assert.deepEqual(JSON.parse(await dialog.locator("pre").innerText()), {
    mcpServers: { baton: { url: endpoint } },
  });
  await desktop.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(desktop.url(), app.origin + "/dashboard");
  assert.equal(await draft.inputValue(), "Keep this draft");
  assert.ok(await connect.evaluate((el) => el === document.activeElement));
  await draft.fill("");

  // Deep links and old bookmarks both land in the same dashboard.
  for (const path of ["/dashboard?connect=1", "/team?connect=1"]) {
    await phone.goto(app.origin + path);
    const setup = phone.getByRole("dialog");
    await setup.getByText(endpoint, { exact: true }).waitFor();
    await noOverflow(phone);
    await photo(phone, "workspace-mobile-connect");
    await setup.getByRole("button", { name: "Close", exact: true }).click();
    await phone.waitForURL(app.origin + "/dashboard");
    await phone.reload();
    await phone.getByRole("button", { name: "Connect MCP", exact: true }).waitFor();
    assert.equal(await phone.getByRole("dialog").count(), 0);
  }
  await phone.getByRole("button", { name: "Channels", exact: true }).click();
  await phone.getByRole("button", { name: "Baton Brain", exact: true }).first().click();
  await phone.getByRole("heading", { name: "Baton Brain", exact: true }).waitFor();
  await phone.getByRole("button", { name: "Toggle Members panel" }).click();
  await phone.getByRole("button", { name: "Close members pane" }).click();
  await phone.goto(app.origin + "/team");
  await phone.waitForURL(app.origin + "/dashboard?space=space-brain");
  await phone.getByRole("heading", { name: "Baton Brain", exact: true }).waitFor();
  await desktop.getByRole("button", { name: "Baton Brain", exact: true }).first().click();

  // Use the URL from the actual clipboard with a real MCP client and a fresh database.
  const client = new Client({ name: "Weather", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(copied));
  await client.connect(transport);
  try {
    const call = async (name, args) => {
      const response = await client.callTool({ name, arguments: args });
      assert.ok(!response.isError, response.content[0].text);
      return JSON.parse(response.content[0].text);
    };
    await call("baton_join_team", { name: "Rin", team: "Weather API" });
    const note = "Handoff: forecast sends Celsius. Convert only on the web.";
    const post = { name: "Rin", message: note, requestId: "weather-handoff" };
    const saved = await call("baton_chat", post);
    assert.equal((await call("baton_chat", post)).userMessageId, saved.userMessageId);
    for (const tab of [desktop, phone]) {
      const message = tab.getByText(note, { exact: true });
      await message.waitFor();
      assert.equal(await message.count(), 1);
      await noOverflow(tab);
    }
    const reply = "What are our recent notes?";
    const input = desktop.locator("textarea:visible").first();
    await input.fill(reply);
    await input.press("Enter");
    await phone.getByText(reply, { exact: true }).waitFor();
    await desktop.getByText(/Recent team conversation:.*Celsius/s).first().waitFor();
    const result = await client.readResource({ uri: "baton://team/updates" });
    const messages = JSON.parse(result.contents[0].text).messages;
    assert.equal(messages.filter((m) => m.body === reply).length, 1);
    await photo(desktop, "workspace-brain");
    await phone.getByText(/Recent team conversation:.*Celsius/s).first().scrollIntoViewIfNeeded();
    await photo(phone, "workspace-mobile");
  } finally {
    try { await transport.terminateSession(); } finally { await client.close(); }
  }
  assert.deepEqual(errors, []);
});
