/**
 * ============================================================================
 * FILE: src/app/api/repos/files/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Read-only live source file browser endpoint for connected local pods.
 *   Given a `nodeId`, lists up to 80 source/config files inside that pod's
 *   `repoPath` (or falls back to `node.ownedFiles` with `connectedOnDisk: false`
 *   for pods without a local folder). When `&path=<relPath>` is supplied, reads
 *   that file safely through `readSafeRepoFile` with strict symlink-aware
 *   path-traversal containment.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `GET /api/repos/files?nodeId=<id>[&path=<relPath>]`:
 *     - Response `200` (unconnected pod): `{ nodeId, connectedOnDisk: false, repoPath: null, files: string[] }`
 *     - Response `200` (list mode): `{ nodeId, connectedOnDisk: true, repoPath, files: string[] }`
 *     - Response `200` (read mode): `{ nodeId, connectedOnDisk: true, repoPath, file: { path, content, bytes, truncated } }`
 *     - Response `400`: missing `nodeId` query param.
 *     - Response `404`: pod not found, or requested `path` missing / outside
 *       `repoPath` containment root (traversal blocked and returned as 404).
 *     - Response `500`: unexpected filesystem or DB error.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adjusting the directory listing cap (`80`) or adding metadata fields to
 *     the file-inspector JSON response.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing ignored directories, allowed source extensions, byte truncation
 *     limit (24KB), or `realpathSync` traversal checks — edit
 *     `resolveContainedFile`, `listSafeRepoFiles`, and `readSafeRepoFile` in
 *     `src/lib/repo-reader.ts`.
 *   - Security invariant: NEVER bypass `readSafeRepoFile` with raw `fs.readFileSync`
 *     or accept arbitrary `repoPath` from query params — files may ONLY be read
 *     from a registered pod's stored `node.repoPath` inside its realpath root.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Called by `src/components/chat/ContextHandoffTab.tsx` (Live Repo Files
 *     inspector) and `tests/baton.test.mjs` (including `../../etc/passwd`
 *     traversal security tests).
 *   - Depends on `getDomainNode` (`src/lib/db.ts`) and `listSafeRepoFiles` /
 *     `readSafeRepoFile` (`src/lib/repo-reader.ts`).
 * ============================================================================
 */

import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { getDomainNode } from "@/lib/db";
import { listSafeRepoFiles, readSafeRepoFile } from "@/lib/repo-reader";

// Never cache live disk inspection responses.
export const dynamic = "force-dynamic";

/** In hosted cloud mode (`BATON_CLOUD_MODE=1`), restrict disk reads strictly to sandboxed `/tmp/baton-demo`. */
function isAllowedDiskPathInCloud(repoPath: string): boolean {
  const cloudMode =
    process.env.BATON_CLOUD_MODE === "1" ||
    process.env.BATON_CLOUD_MODE === "true";
  if (!cloudMode) return true;
  try {
    const demoRoot = fs.realpathSync("/tmp/baton-demo");
    const target = fs.realpathSync(repoPath);
    return target === demoRoot || target.startsWith(`${demoRoot}${path.sep}`);
  } catch {
    return false;
  }
}

/**
 * GET /api/repos/files?nodeId=<id>[&path=<relPath>]
 * Lists or reads live source files directly from a connected pod's local repoPath
 * with strict path-traversal containment.
 */
export async function GET(req: NextRequest) {
  try {
    // 1. Extract query parameters and validate mandatory `nodeId`.
    const nodeId = req.nextUrl.searchParams.get("nodeId")?.trim();
    const relPath = req.nextUrl.searchParams.get("path")?.trim();

    if (!nodeId) {
      return NextResponse.json(
        { error: "nodeId query parameter is required." },
        { status: 400 }
      );
    }

    // 2. Look up pod in SQLite; 404 if unregistered.
    const node = getDomainNode(nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Pod '${nodeId}' not found.` },
        { status: 404 }
      );
    }

    // 3. Graceful fallback for remote/seeded pods without a bound local `repoPath`
    //    (or non-sandboxed paths when running in hosted cloud mode).
    if (!node.repoPath || !isAllowedDiskPathInCloud(node.repoPath)) {
      return NextResponse.json({
        nodeId: node.id,
        connectedOnDisk: false,
        repoPath: null,
        files: node.ownedFiles,
      });
    }

    // 4a. File-read mode: `readSafeRepoFile` enforces `realpathSync` containment inside `node.repoPath`
    //     and returns `null` for traversal attempts (e.g. `../../etc/passwd`), directories, or missing files.
    if (relPath) {
      const read = readSafeRepoFile(node.repoPath, relPath);
      if (!read) {
        return NextResponse.json(
          { error: `File '${relPath}' not found inside ${node.name}.` },
          { status: 404 }
        );
      }
      return NextResponse.json({
        nodeId: node.id,
        connectedOnDisk: true,
        repoPath: node.repoPath,
        file: read,
      });
    }

    // 4b. Directory-list mode: walks `node.repoPath` (max depth 5, max 80 source/config files).
    const files = listSafeRepoFiles(node.repoPath, 80);
    return NextResponse.json({
      nodeId: node.id,
      connectedOnDisk: true,
      repoPath: node.repoPath,
      files,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to inspect repo files";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
