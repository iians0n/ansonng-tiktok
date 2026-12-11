import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

const ROOT_DIR = path.resolve(import.meta.dirname, "..");
const TEST_PORT = 3201;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_PASSCODE = "tiktok-test-secret";

let serverProc = null;
let tempDir = null;

async function waitForHealth(url, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Auth test server at ${url} did not become ready in time`);
}

describe("Baton Passcode Gate & Cloud-Mode Security Suite", () => {
  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "baton-auth-test-"));
    const dbPath = path.join(tempDir, "baton-auth.db");
    const nextBin = path.join(ROOT_DIR, "node_modules", ".bin", "next");

    serverProc = spawn(nextBin, ["start", "-H", "127.0.0.1", "-p", String(TEST_PORT)], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        BATON_DB_PATH: dbPath,
        BATON_ACCESS_TOKEN: TEST_PASSCODE,
        BATON_CLOUD_MODE: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    await waitForHealth(BASE_URL);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 300));
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test("Public landing page (/) and /api/health stay open while /dashboard redirects and /api/* returns 401", async () => {
    const landing = await fetch(`${BASE_URL}/`);
    assert.equal(landing.status, 200);
    const landingHtml = await landing.text();
    assert.ok(landingHtml.includes("Launch Live Orchestrator Hub"));

    const docs = await fetch(`${BASE_URL}/docs`);
    assert.equal(docs.status, 200);
    const docsHtml = await docs.text();
    assert.ok(docsHtml.includes("Everything Baton Can Do"));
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
