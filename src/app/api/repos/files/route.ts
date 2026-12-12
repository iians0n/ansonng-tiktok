import { NextRequest, NextResponse } from "next/server";
import { canReadRepo } from "@/lib/demo-root";
import { getDomainNode } from "@/lib/db";
import { listSafeRepoFiles, readSafeRepoFile } from "@/lib/repo-reader";

// Never cache live disk inspection responses.
export const dynamic = "force-dynamic";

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
    if (!node.repoPath || !canReadRepo(node.repoPath)) {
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
