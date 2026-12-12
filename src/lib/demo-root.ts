import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The demo can share a Next process but must never share a directory across test runs.
const local = globalThis as typeof globalThis & { __batonDemoRoot?: string };
export function getDemoRoot(): string {
  if (local.__batonDemoRoot) return local.__batonDemoRoot;
  const configured = process.env.BATON_DEMO_ROOT;
  const root = configured ? path.resolve(configured) : fs.mkdtempSync(path.join(os.tmpdir(), "baton-example-"));
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  return (local.__batonDemoRoot = fs.realpathSync(root));
}

/** Apply the same server-folder policy to file browsing and agent searches. */
export function canReadRepo(repoPath: string): boolean {
  if (["1","true"].includes(process.env.BATON_DEMO_MODE || "")) return false;
  if (!["1","true"].includes(process.env.BATON_CLOUD_MODE || "")) return true;
  try {
    const target = fs.realpathSync(repoPath);
    return target.startsWith(getDemoRoot() + path.sep);
  } catch {
    return false;
  }
}
