import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DomainNode } from "./types";

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "repo";
}

/** Resolve an existing registration by canonical path before allocating a name-based ID. */
export function resolveRepoIdentity(
  name: string,
  repoPath: string | undefined,
  nodes: DomainNode[],
): { id: string; existing?: DomainNode } {
  const canonicalPath = repoPath ? canonicalRepoPath(repoPath) : undefined;
  const existing = canonicalPath
    ? nodes.find((node) => node.repoPath && canonicalRepoPath(node.repoPath) === canonicalPath)
    : undefined;
  if (existing) return { id: existing.id, existing };

  const base = slugify(name);
  const collision = nodes.find((node) => node.id === base);
  if (!collision) return { id: base };

  const suffix = crypto.createHash("sha256").update(canonicalPath || `${name}:${nodes.length}`).digest("hex").slice(0, 8);
  let id = `${base}-${suffix}`;
  let attempt = 1;
  while (nodes.some((node) => node.id === id)) {
    id = `${base}-${suffix}-${attempt++}`;
  }
  return { id };
}

function canonicalRepoPath(repoPath: string): string {
  const resolved = path.resolve(repoPath);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}
