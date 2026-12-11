/**
 * ============================================================================
 * FILE: src/app/api/auth/logout/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Clears the `baton_session` authentication cookie (`POST /api/auth/logout`).
 * ============================================================================
 */

import { NextResponse } from "next/server";
import { AUTH_COOKIE_NAME } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
