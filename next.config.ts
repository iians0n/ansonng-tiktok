/**
 * ============================================================================
 * FILE: next.config.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Configures the Next.js App Router runtime and bundler for Baton. Specifically
 *   keeps native SQLite bindings external to the server bundle and disables the
 *   floating Next.js dev indicator overlay so it does not cover dashboard UI.
 *
 * KEY EXPORTS / SECTIONS:
 *   - default (nextConfig): Next.js configuration object loaded at dev/build/start.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding another native Node.js addon (`.node` binary) that Next.js must not
 *     bundle into server chunks (`serverExternalPackages`).
 *   - Configuring Next.js image domains, rewrites, headers, or experimental flags.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Never remove `"better-sqlite3"` from `serverExternalPackages`: bundling the
 *     native SQLite C++ addon breaks `src/lib/db.ts` at runtime in Next.js server routes.
 *   - Do not place application secrets or runtime feature flags here; use `.env.local`
 *     and server-side helpers in `src/lib/db.ts` / `src/lib/llm.ts`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Loaded automatically by Next.js (`next dev`, `next build`, `next start`).
 *   - Supports native module resolution for `src/lib/db.ts` (`better-sqlite3`).
 * ============================================================================
 */
import type { NextConfig } from "next";

/**
 * Core Next.js configuration for the Baton web application and API routes.
 */
const nextConfig: NextConfig = {
  // Keep `better-sqlite3` outside webpack/Turbopack server bundles so Node loads
  // its precompiled native `.node` addon directly from `node_modules` at runtime.
  serverExternalPackages: ["better-sqlite3", "@modelcontextprotocol/sdk"],

  // Hide the bottom-left Next.js dev badge so it never overlaps the Spaces sidebar
  // or graph controls during local development and live walkthroughs.
  devIndicators: false,
};

export default nextConfig;
