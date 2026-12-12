import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startWorkspace } from '../scripts/workspace.mjs';
let BASE_URL, workspace;
const TEST_PASSCODE = "tiktok-test-secret";

describe("Baton Passcode Gate & Cloud-Mode Security Suite", () => {
  before(async () => {
    workspace = await startWorkspace({BATON_ACCESS_TOKEN: TEST_PASSCODE, BATON_CLOUD_MODE:"1"});
    BASE_URL = workspace.origin;
  });

  after(async () => { await workspace?.close(); });

  test("Public landing page (/) and /api/health stay open while /dashboard redirects and /api/* returns 401", async () => {
    const landing = await fetch(`${BASE_URL}/`);
    assert.equal(landing.status, 200);
    const landingHtml = await landing.text();
    assert.ok(landingHtml.includes("Open workspace"));

    const docs = await fetch(`${BASE_URL}/docs`);
    assert.equal(docs.status, 200);
    const docsHtml = await docs.text();
    assert.ok(docsHtml.includes("From question to handoff"));
    assert.ok(docsHtml.includes("baton_sync_context"));

    const health = await fetch(`${BASE_URL}/api/health`);
    assert.equal(health.status, 200);
    const healthJson = await health.json();
    assert.equal(healthJson.ok, true);

    const dash = await fetch(`${BASE_URL}/dashboard`, { redirect: "manual" });
    assert.equal(dash.status, 307);
    const dashLoc = new URL(dash.headers.get("location") || "", BASE_URL);
    assert.equal(dashLoc.pathname, "/unlock");
    assert.equal(dashLoc.search, "?next=%2Fdashboard");

    // Simulate Railway reverse-proxy headers -> must redirect to public HTTPS origin, never localhost
    const proxiedDash = await fetch(`${BASE_URL}/dashboard`, {
      redirect: "manual",
      headers: {
        "x-forwarded-host": "baton.iians0n.dev",
        "x-forwarded-proto": "https",
      },
    });
    assert.equal(proxiedDash.status, 307);
    assert.equal(
      proxiedDash.headers.get("location"),
      "https://baton.iians0n.dev/unlock?next=%2Fdashboard"
    );

    const stateUnauth = await fetch(`${BASE_URL}/api/state`);
    assert.equal(stateUnauth.status, 401);

    const unlockPage = await fetch(`${BASE_URL}/unlock`);
    assert.equal(unlockPage.status, 200);
    const unlockHtml = await unlockPage.text();
    assert.ok(unlockHtml.includes("Unlock Baton Workspace"));
  });

  test("Passcode login sets HttpOnly cookie, Bearer auth works for CLI/MCP, and BATON_CLOUD_MODE blocks arbitrary server paths", async () => {
    // Wrong password rejected
    const badLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    assert.equal(badLogin.status, 401);

    // Correct password sets HttpOnly baton_session cookie
    const goodLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: TEST_PASSCODE }),
    });
    assert.equal(goodLogin.status, 200);
    const setCookie = goodLogin.headers.get("set-cookie") || "";
    assert.ok(setCookie.includes("baton_session="));
    assert.ok(setCookie.toLowerCase().includes("httponly"));
    const cookiePair = setCookie.split(";")[0];

    // Cookie unlocks both /dashboard and /api/state
    const dashAuthed = await fetch(`${BASE_URL}/dashboard`, {
      headers: { Cookie: cookiePair },
      redirect: "manual",
    });
    assert.equal(dashAuthed.status, 200);

    const stateAuthed = await fetch(`${BASE_URL}/api/state`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(stateAuthed.status, 200);

    // Bearer token unlocks API for CLI/MCP
    const bearerState = await fetch(`${BASE_URL}/api/state`, {
      headers: { Authorization: `Bearer ${TEST_PASSCODE}` },
    });
    assert.equal(bearerState.status, 200);

    // BATON_CLOUD_MODE=1 blocks arbitrary host repo paths with 403
    const blockedConnect = await fetch(`${BASE_URL}/api/repos/connect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_PASSCODE}`,
      },
      body: JSON.stringify({ repoPath: "/etc" }),
    });
    assert.equal(blockedConnect.status, 403);

    // Logout clears cookie
    const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
      method: "POST",
    });
    assert.equal(logoutRes.status, 200);
    assert.ok((logoutRes.headers.get("set-cookie") || "").includes("Max-Age=0"));
  });
});
