/**
 * ============================================================================
 * FILE: src/lib/auth.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Edge- and Node-compatible workspace passcode authentication helpers for
 *   Baton. When `BATON_ACCESS_TOKEN` is set in the environment, protects
 *   `/dashboard` and `/api/*` (except `/api/health` and `/api/auth/*`) via
 *   either an `HttpOnly` SHA-256 session cookie (`baton_session`) or an
 *   `Authorization: Bearer <passcode>` / `X-Baton-Token` header for CLI & MCP.
 *   When `BATON_ACCESS_TOKEN` is unset (e.g., local dev and automated tests),
 *   authentication is bypassed cleanly.
 *
 * KEY EXPORTS:
 *   - `AUTH_COOKIE_NAME`: Cookie key (`"baton_session"`).
 *   - `getConfiguredAccessToken()`: Trimmed `process.env.BATON_ACCESS_TOKEN`.
 *   - `computeSessionCookieValue(token)`: SHA-256 hex digest via Web Crypto.
 *   - `constantTimeEqual(a, b)`: Timing-safe UTF-8 string comparison.
 *   - `isAuthorizedRequest(params)`: Verifies cookie or Bearer/X-Baton-Token.
 *   - `sanitizeNextPath(raw)`: Prevents open redirects on `/unlock?next=...`.
 * ============================================================================
 */

export const AUTH_COOKIE_NAME = "baton_session";

/** Returns the configured passcode string, or `""` when auth is disabled. */
export function getConfiguredAccessToken(): string {
  return (process.env.BATON_ACCESS_TOKEN || "").trim();
}

/** Timing-safe equality check compatible with both Edge Middleware and Node.js. */
export function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (bufA[i] ?? 0) ^ (bufB[i] ?? 0);
  }
  return diff === 0;
}

/** Derives a deterministic non-plaintext session cookie digest using Web Crypto SHA-256. */
export async function computeSessionCookieValue(token: string): Promise<string> {
  const data = new TextEncoder().encode(`baton-session-v1:${token}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Verifies whether an incoming request satisfies `BATON_ACCESS_TOKEN` (if configured). */
export async function isAuthorizedRequest(params: {
  cookieValue?: string | null;
  authHeader?: string | null;
  tokenHeader?: string | null;
}): Promise<boolean> {
  const expected = getConfiguredAccessToken();
  if (!expected) return true;

  const authHeader = (params.authHeader || "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const supplied = authHeader.slice(7).trim();
    if (supplied && constantTimeEqual(supplied, expected)) {
      return true;
    }
  }

  const tokenHeader = (params.tokenHeader || "").trim();
  if (tokenHeader && constantTimeEqual(tokenHeader, expected)) {
    return true;
  }

  const cookieValue = (params.cookieValue || "").trim();
  if (cookieValue) {
    const expectedCookie = await computeSessionCookieValue(expected);
    if (constantTimeEqual(cookieValue, expectedCookie)) {
      return true;
    }
  }

  return false;
}

/** Ensures post-unlock redirect targets stay strictly on this origin (no open redirects). */
export function sanitizeNextPath(raw: string | null | undefined): string {
  const candidate = (raw || "").trim();
  if (
    !candidate ||
    !candidate.startsWith("/") ||
    candidate.startsWith("//") ||
    candidate.startsWith("/\\") ||
    candidate.startsWith("/unlock")
  ) {
    return "/dashboard";
  }
  return candidate;
}
