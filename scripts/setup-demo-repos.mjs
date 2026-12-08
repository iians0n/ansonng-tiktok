#!/usr/bin/env node
/**
 * One-command live interview demo environment setup (`npm run demo:setup`)
 * Creates two realistic mini-repos in /tmp/baton-demo/ (Agent 1 & Agent 2)
 * and resets the running Baton workspace to the clean 5-service baseline.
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

// Repo 1: Agent 1 (Claude Code + Maya Lin)
fs.writeFileSync(
  path.join(REPO1, "package.json"),
  JSON.stringify(
    {
      name: "@pulse/session-vault",
      version: "1.2.0",
      description:
        "Persists authenticated buyer session PII and device fingerprints for Auth & Identity Service.",
    },
    null,
    2
  ) + "\n"
);

fs.writeFileSync(
  path.join(REPO1, "README.md"),
  "# Session Vault\nOwned by Maya Lin + Claude Code (Local). Stores buyer session PII audit trails and device bindings.\n"
);

fs.writeFileSync(
  path.join(REPO1, "src", "sessions", "store.ts"),
  [
    "// @intent: Persist buyer PII session audit logs and client_ip bindings in us-east-1 PostgreSQL for fast global lookup.",
    "// @contract: Consumes RS256 identity claims from auth-service to bind device sessions.",
    "// @ruled-out: Storing raw session tokens in client localStorage — failed security XSS pen-test.",
    "export async function recordSessionAudit(userEmail: string, clientIp: string) {",
    '  return { region: "us-east-1", userEmail, clientIp };',
    "}",
    "",
  ].join("\n")
);

execSync(
  'git init -b feat/session-audit -q && git config user.name "Maya Lin" && git config user.email "maya@pulsecommerce.dev" && git add -A && git commit -q -m "feat(sessions): add US-East PII session audit writer"',
  { cwd: REPO1 }
);

// Repo 2: Agent 2 (Cursor Composer + Devon Brooks)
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
  "# Checkout Notifier\nOwned by Devon Brooks + Cursor Composer. Delivers real-time receipts and suspicious-login alerts.\n"
);

fs.writeFileSync(
  path.join(REPO2, "src", "dispatch", "receipt.ts"),
  [
    "// @intent: Fan out asynchronous order receipts over WebSocket & push notifications without blocking checkout.",
    "// @contract: Subscribes to verified session residency headers from session-vault and order events from checkout-engine.",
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

// Reset running Baton workspace if server is up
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
⚡ BATON LIVE DEMO READY

  Workspace Reset: ${resetOk ? "✓ Clean 5-service PulseCommerce baseline (CTX v4)" : "⚠ Server not running yet (start with npm run dev)"}
  Dashboard URL:   ${SERVER_URL}

  Terminal 1 (Agent 1 • Claude Code / Maya):
    cd ${REPO1}

  Terminal 2 (Agent 2 • Cursor Composer / Devon):
    cd ${REPO2}

  Full spoken walkthrough: ./DEMO_SCRIPT.md
`);
