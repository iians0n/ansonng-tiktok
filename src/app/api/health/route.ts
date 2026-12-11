/**
 * ============================================================================
 * FILE: src/app/api/health/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Lightweight unauthenticated liveness probe (`GET /api/health`) used by
 *   Railway / container healthchecks even when `BATON_ACCESS_TOKEN` is enabled.
 * ============================================================================
 */

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "baton",
    timestamp: new Date().toISOString(),
  });
}
