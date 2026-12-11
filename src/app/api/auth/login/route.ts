/**
 * ============================================================================
 * FILE: src/app/api/auth/login/route.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Validates the workspace passcode against `BATON_ACCESS_TOKEN` in constant
 *   time and issues an `HttpOnly`, `SameSite=Lax` SHA-256 session cookie
 *   (`baton_session`) valid for 30 days.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  computeSessionCookieValue,
  constantTimeEqual,
  getConfiguredAccessToken,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const configuredToken = getConfiguredAccessToken();
  if (!configuredToken) {
    return NextResponse.json({ ok: true, authEnabled: false });
  }

  let body: { password?: unknown };
  try {
    body = (await req.json()) as { password?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const supplied = typeof body?.password === "string" ? body.password.trim() : "";
  if (!supplied || !constantTimeEqual(supplied, configuredToken)) {
    return NextResponse.json(
      { error: "Incorrect passcode. Please try again." },
      { status: 401 }
    );
  }

  const cookieValue = await computeSessionCookieValue(configuredToken);
  const isHttps =
    req.nextUrl.protocol === "https:" ||
    req.headers.get("x-forwarded-proto") === "https";

  const res = NextResponse.json({ ok: true, authEnabled: true });
  res.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: cookieValue,
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
