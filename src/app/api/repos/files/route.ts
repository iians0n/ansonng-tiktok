import { NextRequest, NextResponse } from "next/server";
import { getDomainNode } from "@/lib/db";
import { listSafeRepoFiles, readSafeRepoFile } from "@/lib/repo-reader";

export const dynamic = "force-dynamic";

/**
 * GET /api/repos/files?nodeId=<id>[&path=<relPath>]
 * Lists or reads live source files directly from a connected pod's local repoPath
 * with strict path-traversal containment.
 */
export async function GET(req: NextRequest) {
  try {
    const nodeId = req.nextUrl.searchParams.get("nodeId")?.trim();
    const relPath = req.nextUrl.searchParams.get("path")?.trim();

    if (!nodeId) {
      return NextResponse.json(
        { error: "nodeId query parameter is required." },
        { status: 400 }
      );
    }

    const node = getDomainNode(nodeId);
    if (!node) {
      return NextResponse.json(
        { error: `Pod '${nodeId}' not found.` },
        { status: 404 }
      );
    }

    if (!node.repoPath) {
      return NextResponse.json({
        nodeId: node.id,
        connectedOnDisk: false,
        repoPath: null,
        files: node.ownedFiles,
      });
    }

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
