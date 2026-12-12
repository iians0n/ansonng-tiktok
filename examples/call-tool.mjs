#!/usr/bin/env node
// One-shot MCP client for the local walkthroughs. The adapter inherits BATON_URL
// and BATON_TOKEN, so the example never needs to print credentials.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const [, , name, json = "{}"] = process.argv;
if (!name) {
  console.error("Usage: node examples/call-tool.mjs <tool-name> '<JSON arguments>'");
  process.exit(1);
}
let args;
try {
  args = JSON.parse(json);
} catch {
  console.error("The second argument must be valid JSON.");
  process.exit(1);
}

const adapter = fileURLToPath(new URL("../cli/baton-mcp.mjs", import.meta.url));
const child = spawn(process.execPath, [adapter], { stdio: ["pipe", "pipe", "inherit"] });
const lines = createInterface({ input: child.stdout });
const timeout = setTimeout(() => child.kill(), 30_000);
function send(message) {
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
}

try {
  send({
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "baton-example", version: "1" },
    },
  });
  let received = false;
  for await (const line of lines) {
    const { id, result, error } = JSON.parse(line);
    if (error) throw new Error(error.message);
    if (id === 1) {
      send({ method: "notifications/initialized" });
      send({ id: 2, method: "tools/call", params: { name, arguments: args } });
    }
    if (id === 2) {
      received = true;
      for (const item of result.content) console.log(item.text);
      if (result.isError) process.exitCode = 1;
      break;
    }
  }
  if (!received) throw new Error("Baton MCP exited before returning a tool result.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  lines.close();
  child.stdin.end();
  child.kill();
}
