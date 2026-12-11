/**
 * ============================================================================
 * FILE: src/middleware.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Edge middleware enforcing optional workspace passcode protection whenever
 *   `BATON_ACCESS_TOKEN` is set in the environment:
 *     - `/` (public Landing Page) stays openly viewable.
 *     - `/api/health` and `/api/auth/*` remain open for healthchecks and login.
 *     - `/dashboard` (and nested routes) redirect unauthenticated browsers to
 *       `/unlock?next=...`.
 *     - All other `/api/*` endpoints return `401 Unauthorized` unless a valid
 *       session cookie or `Authorization: Bearer <passcode>` header is present.
 *     - When `BATON_ACCESS_TOKEN` is unset, all requests pass straight through.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  getConfiguredAccessToken,
  isAuthorizedRequest,
  sanitizeNextPath,
} from "@/lib/auth";

/**
 * Builds an absolute redirect URL required by Next.js 15 Edge Middleware while
 * honoring real reverse-proxy headers (Railway/Cloudflare `x-forwarded-host` &
 * `x-forwarded-proto`) and ignoring Next.js's synthetic `localhost` fallback.
 */
function buildRedirectUrl(req: NextRequest, pathAndQuery: string): URL {
  const rawHost = req.headers.get("host")?.trim();
  const rawFwdHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host =
    rawFwdHost && !rawFwdHost.startsWith("localhost")
      ? rawFwdHost
      : rawHost || rawFwdHost;
  if (host) {
    const rawProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const proto =
      rawProto || req.nextUrl.protocol.replace(/:$/, "") || "http";
    return new URL(pathAndQuery, `${proto}://${host}`);
  }
  return new URL(pathAndQuery, req.url);
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const configuredToken = getConfiguredAccessToken();

  // Local dev / unconfigured mode: bypass auth completely.
  if (!configuredToken) {
    if (pathname === "/unlock") {
      return NextResponse.redirect(buildRedirectUrl(req, "/dashboard"));
    }
    return NextResponse.next();
  }

  // Always allow healthcheck and auth endpoints.
  if (
    pathname === "/api/health" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/auth/logout"
  ) {
    return NextResponse.next();
  }

  const authorized = await isAuthorizedRequest({
    cookieValue: req.cookies.get(AUTH_COOKIE_NAME)?.value,
    authHeader: req.headers.get("authorization"),
    tokenHeader: req.headers.get("x-baton-token"),
  });

  // Unlock screen: bounce already-authenticated users straight to their destination.
  if (pathname === "/unlock") {
    if (authorized) {
      const target = sanitizeNextPath(req.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(buildRedirectUrl(req, target));
    }
    return NextResponse.next();
  }

  if (authorized) {
    return NextResponse.next();
  }

  // Reject unauthenticated API requests with JSON 401.
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      {
        error:
          "Authentication required. Unlock in the browser or pass Authorization: Bearer <passcode>.",
      },
      { status: 401 }
    );
  }

  // Redirect unauthenticated dashboard page requests to `/unlock`.
  const nextPath = sanitizeNextPath(`${pathname}${search}`);
  return NextResponse.redirect(
    buildRedirectUrl(req, `/unlock?next=${encodeURIComponent(nextPath)}`)
  );
}

export const config = {
  matcher: ["/dashboard/:path*", "/api/:path*", "/unlock"],
};
