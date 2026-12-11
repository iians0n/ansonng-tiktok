/**
 * ============================================================================
 * FILE: src/app/dashboard/page.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Interactive workspace route (`/dashboard`) for the Baton Orchestrator Hub.
 *   Mounts the full client-side `BatonApp` (Spaces chat, live Agent Topology
 *   graph, PM Rules manager, Context & Handoff inspector) inside a React
 *   `ErrorBoundary` so unexpected client runtime errors degrade gracefully
 *   instead of blanking the entire Next.js app.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - Route: `GET /dashboard` (optionally `GET /dashboard?node=<podId>`, read
 *     client-side by `BatonApp` to deep-link into a pod's Context tab).
 *   - `default export DashboardPage()`: Server Component wrapper returning
 *     `<ErrorBoundary><BatonApp /></ErrorBoundary>`.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding dashboard-route-only metadata, Suspense fallbacks, or server-side
 *     data prefetching for `/dashboard`.
 *   - Wrapping `/dashboard` with additional route-scoped providers.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Workspace UI layout, polling, modals, or API mutations — edit
 *     `src/components/BatonApp.tsx` and its child components.
 *   - Error fallback UI styling or recovery actions — edit
 *     `src/components/ErrorBoundary.tsx`.
 *   - Do NOT remove `<ErrorBoundary>` — React Flow and live state hydration
 *     rely on it as the last-resort crash catcher.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Linked from `src/components/LandingPage.tsx`, redirected from
 *     `src/app/page.tsx` (`/?node=...`), and printed as a clickable dashboard
 *     URL by `cli/baton.mjs` (`init`, `status`) and `cli/baton-mcp.mjs`
 *     (`baton_publish_update`).
 *   - Renders `src/components/ErrorBoundary.tsx` and
 *     `src/components/BatonApp.tsx`.
 * ============================================================================
 */

import { BatonApp } from "@/components/BatonApp";
import { ErrorBoundary } from "@/components/ErrorBoundary";

/**
 * `/dashboard` route entry point.
 * Keeps the route file thin and server-rendered while isolating all interactive
 * client state inside `BatonApp` behind a top-level React `ErrorBoundary`.
 */
export default function DashboardPage() {
  return (
    <ErrorBoundary>
      <BatonApp />
    </ErrorBoundary>
  );
}
