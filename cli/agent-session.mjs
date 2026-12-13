import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const agents = ["codex", "gemini", "claude"];
const help = [
  "  /codex /gemini /claude   Switch this terminal only",
  "  /agents                  Show active and installed CLIs",
  "  /auth [agent]            Open the provider's sign-in flow",
  "  /auth status             Check local sign-in without sending a prompt",
].join("\n");

function installed(name) {
  if (!agents.includes(name)) return false;
  return (process.env.PATH || "").split(path.delimiter).some((dir) => {
    if (!dir) return false;
    const file = path.join(dir, process.platform === "win32" ? name + ".exe" : name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

function loginStatus(targetDir) {
  if (installed("codex")) {
    const result = spawnSync("codex", ["login", "status"], {
      cwd: targetDir, stdio: "ignore", timeout: 10000,
    });
    console.log(result.status === 0 ? "codex: signed in" : "codex: sign-in unconfirmed. Try /auth codex.");
  }
  if (installed("gemini")) console.log("gemini: use /auth gemini to review or replace credentials.");
  if (installed("claude")) console.log("claude: use /auth claude to sign in.");
}

// Give the actual provider exclusive ownership of the TTY. Baton never reads,
// stores or forwards the user's sign-in input as a chat message.
function login(name, targetDir, rl) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log("Sign-in requires an interactive terminal. No credentials were read.");
    return;
  }
  const args = name === "gemini" ? ["-i", "/auth"] : name === "codex" ? ["login"] : ["auth", "login"];
  if (name === "gemini") {
    console.log("In Gemini, choose Use Gemini API Key. After sign-in, type /quit in Gemini to return to Baton.");
  }
  const wasRaw = process.stdin.isRaw;
  const wasPaused = process.stdin.isPaused();
  rl.pause();
  try {
    if (wasRaw) process.stdin.setRawMode(false);
    const res = spawnSync(name, args, { cwd: targetDir, stdio: "inherit" });
    console.log(res.status === 0 ? "Back in Baton. Try a short prompt to check access." :
      "Sign-in interrupted or unsuccessful. Your current agent is unchanged.");
  } finally {
    if (wasRaw) process.stdin.setRawMode(true);
    if (!wasPaused) rl.resume();
  }
}

function runProvider(name, targetDir, prompt) {
  const fail = (text) => ({ ok: false, text });
  if (!installed(name)) return fail("No local provider available. Use /agents to see installed CLIs.");
  const dir = name === "codex" ? fs.mkdtempSync(path.join(os.tmpdir(), "baton-turn-")) : null;
  try {
    const output = dir && path.join(dir, "reply.txt");
    const args = name === "codex"
      ? ["exec", "--sandbox", "workspace-write", "-C", targetDir, "-o", output, "-"]
      : ["-p", prompt];
    console.log("   Running local " + name + " in " + path.basename(targetDir) + "...");
    const res = spawnSync(name, args, {
      cwd: targetDir, encoding: "utf8", timeout: 180000, maxBuffer: 4 * 1024 * 1024,
      input: name === "codex" ? prompt : undefined,
    });
    if (res.error) return fail(name + " could not finish (" + (res.error.code || "process error") + ").");
    const stdout = (res.stdout || "").trim();
    const reply = output && fs.existsSync(output) ? fs.readFileSync(output, "utf8").trim() : stdout;
    const diagnostic = (res.stderr || "") + "\n" + stdout;
    if ((res.status !== 0 || !reply) && /API_KEY_INVALID|api key not valid|invalid api key|unauthorized|not logged in|authentication (failed|required)|failed to authenticate|login required|sign.in required|\b401\b/i.test(diagnostic)) {
      const alternative = agents.find((a) => a !== name && installed(a));
      return fail(name + " sign-in failed. Type /auth " + name +
        (alternative ? " or /" + alternative + " to switch agents." : " to sign in."));
    }
    // CLI stderr can include provider credentials or the full local configuration.
    if (res.status !== 0) return fail(name + " exited unsuccessfully. Check /auth status or try /agents.");
    return reply ? { ok: true, text: reply.slice(0, 3500) } : fail(name + " returned no response.");
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function createAgentSession({ targetDir, activeAgent }) {
  const preferred = agents.find((agent) => String(activeAgent).toLowerCase().includes(agent));
  let current = preferred ? (installed(preferred) ? preferred : null) : agents.find(installed) || null;
  return {
    get current() { return current; },
    help,
    run(prompt) { return runProvider(current, targetDir, prompt); },
    handleCommand(line, rl) {
      const [cmd, arg, extra] = line.trim().toLowerCase().split(/\s+/);
      if (!cmd.startsWith("/")) return false;
      const direct = agents.includes(cmd.slice(1));
      if (!direct && !["/auth", "/agent", "/agents"].includes(cmd)) return false;
      if (cmd === "/agents" || (cmd === "/agent" && !arg)) {
        for (const name of agents) console.log(name + ": " + (installed(name) ? "installed" : "not installed") +
          (name === current ? " (active)" : ""));
        return true;
      }
      if (cmd === "/auth" && arg === "status" && !extra) {
        loginStatus(targetDir);
        return true;
      }
      const name = direct ? cmd.slice(1) : arg || current;
      if ((direct && arg) || extra || !agents.includes(name)) {
        console.log("Use /codex, /gemini, /claude or /auth [agent]. Never type a key at the Baton prompt.");
      } else if (!installed(name)) {
        console.log(name + " is not installed or missing from PATH. Your current agent is unchanged.");
      } else if (cmd === "/auth") {
        login(name, targetDir, rl);
      } else {
        console.log((current === name ? "Already using " : "Switched to ") + name + " in this terminal.");
        current = name;
      }
      return true;
    },
  };
}
