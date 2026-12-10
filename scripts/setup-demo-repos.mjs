#!/usr/bin/env node
/**
 * One-command live parallel multi-agent demo setup (`npm run demo:setup`)
 * Creates two realistic repos in /tmp/baton-demo/ (User 1 + Claude Code & User 2 + Cursor Composer)
 * and resets the running Baton workspace to the clean 5-pod parallel baseline.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DEMO_DIR = "/tmp/baton-demo";
const REPO1 = path.join(DEMO_DIR, "session-vault");
const REPO2 = path.join(DEMO_DIR, "checkout-notifier");
const SERVER_URL = (process.env.BATON_URL || "http://localhost:3000").replace(
  /\/+$/,
  ""
);

fs.rmSync(DEMO_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(REPO1, "src", "sessions"), { recursive: true });
fs.mkdirSync(path.join(REPO2, "src", "dispatch"), { recursive: true });

// Repo 1: User 1 (Maya Lin + Claude Code MCP)
fs.writeFileSync(
  path.join(REPO1, "package.json"),
  JSON.stringify(
    {
      name: "@pulse/session-vault",
      version: "1.2.0",
      description:
        "Persists authenticated buyer session metadata and regional routing tokens for Auth & Identity Service.",
    },
    null,
    2
  ) + "\n"
);

fs.writeFileSync(
  path.join(REPO1, "README.md"),
  "# Session Vault\nOwned by Maya Lin + Claude Code (MCP). Manages regional buyer session tokens.\n"
);

fs.writeFileSync(
  path.join(REPO1, "src", "sessions", "store.ts"),
  [
    "// @intent: Persist buyer session metadata keyed by tenant_region for regional compliance.",
    "// @contract: GET /v1/sessions/:id returns { sessionId, sub, tenant_region: 'us-east-1' | 'eu-central-1' }",
    "// @ruled-out: Storing raw session tokens in client localStorage — failed security XSS pen-test.",
    "export async function getSessionRegion(sessionId: string) {",
    '  return { sessionId, tenant_region: "eu-central-1" };',
    "}",
    "",
  ].join("\n")
);

execSync(
  'git init -b feat/session-region -q && git config user.name "Maya Lin" && git config user.email "maya@pulsecommerce.dev" && git add -A && git commit -q -m "feat(sessions): expose tenant_region on session lookup"',
  { cwd: REPO1 }
);

// Repo 2: User 2 (Devon Brooks + Cursor Composer MCP)
fs.writeFileSync(
  path.join(REPO2, "package.json"),
  JSON.stringify(
    {
      name: "@pulse/checkout-notifier",
      version: "0.9.0",
      description:
        "Dispatches live order receipts and session security alerts downstream of checkout-engine and session-vault.",
    },
    null,
    2
  ) + "\n"
);

fs.writeFileSync(
  path.join(REPO2, "README.md"),
  "# Checkout Notifier\nOwned by Devon Brooks + Cursor Composer (MCP). Sends regional order receipts.\n"
);

fs.writeFileSync(
  path.join(REPO2, "src", "dispatch", "receipt.ts"),
  [
    "// @intent: Fan out asynchronous order receipts over WebSocket & push notifications without blocking checkout.",
    "// @contract: Consumes order.completed.v2 events from checkout-engine and session regions from session-vault.",
    "// @ruled-out: Synchronous SMTP dispatch inside checkout webhook — caused 1.4s tail spikes during drops.",
    "export async function dispatchReceipt(orderId: string) {",
    '  return { orderId, channel: "push" };',
    "}",
    "",
  ].join("\n")
);

execSync(
  'git init -b feat/eu-receipts -q && git config user.name "Devon Brooks" && git config user.email "devon@pulsecommerce.dev" && git add -A && git commit -q -m "feat(notifier): wire async receipt fanout to session-vault"',
  { cwd: REPO2 }
);

let resetOk = false;
try {
  const res = await fetch(`${SERVER_URL}/api/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seedProfile: "real_repos" }),
    signal: AbortSignal.timeout(4000),
  });
  resetOk = res.ok;
} catch {
  resetOk = false;
}

console.log(`
⚡ BATON PARALLEL MCP DEMO READY

  Workspace Reset: ${resetOk ? "✓ 5-Pod Parallel Baseline (PM Rules v4)" : "⚠ Server not running yet (start with npm run dev)"}
  Landing Page:    ${SERVER_URL}
  Live Dashboard:  ${SERVER_URL}/dashboard

  User 1 Terminal (Maya Lin + Claude Code):
    cd ${REPO1} && baton init . --agent "Claude Code (MCP)"

  User 2 Terminal (Devon Brooks + Cursor Composer):
    cd ${REPO2} && baton init . --agent "Cursor Composer (MCP)"

  After \`baton init\`, humans run ZERO more CLI commands — agents use the 7 MCP tools automatically!
  Full spoken demo walkthrough: ./DEMO_SCRIPT.md
`);
