/**
 * ============================================================================
 * FILE: src/app/page.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Entry route (`/`) for the Baton web app. Renders the public marketing /
 *   product landing page (`LandingPage`) by default, while preserving backwards
 *   compatibility with legacy CLI deep-links of the form `/?node=<podId>` by
 *   immediately issuing a server-side redirect to `/dashboard?node=<podId>`.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - Route: `GET /` (optional query param `?node=<nodeId>`).
 *   - `default export async function HomePage({ searchParams })`:
 *     - When `?node=` is non-empty: HTTP 307 redirect via Next.js `redirect()`
 *       to `/dashboard?node=<encodedNodeId>`.
 *     - Otherwise: renders `<LandingPage />`.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Adding new root-level query-parameter redirect rules or deep-link shims.
 *   - Swapping the root landing component or adding root-specific metadata.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Landing page copy, sections, or CTA links — edit
 *     `src/components/LandingPage.tsx`.
 *   - Handling how `?node=` selects a pod and switches to the Context tab —
 *     that client-side logic lives in `src/components/BatonApp.tsx`.
 *   - Do NOT remove the `/?node=` redirect without checking older CLI outputs
 *     and bookmarks that still link to the root with `?node=`.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Next.js App Router (`/`).
 *   - Uses `redirect` from `next/navigation` and `LandingPage` from
 *     `src/components/LandingPage.tsx`.
 *   - Redirects into `src/app/dashboard/page.tsx`, where `BatonApp` parses
 *     `?node=` on initial mount.
 * ============================================================================
 */

import { redirect } from "next/navigation";
import { LandingPage } from "@/components/LandingPage";

// Next.js 15+ App Router passes `searchParams` as an async Promise.
interface HomePageProps {
  searchParams: Promise<{ node?: string | string[] }>;
}

/**
 * Root Server Component (`/`).
 * Inspects `?node=` before rendering so deep-linked pod URLs land straight in
 * the interactive dashboard without flashing the marketing landing page.
 */
export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  // Guard against repeated query keys (e.g. `/?node=a&node=b`) by taking the first value.
  const nodeParam = Array.isArray(params?.node) ? params.node[0] : params?.node;
  // Server-side redirect preserves pod deep-links and URL-encodes the trimmed pod ID.
  if (nodeParam && nodeParam.trim()) {
    redirect(`/dashboard?node=${encodeURIComponent(nodeParam.trim())}`);
  }
  return <LandingPage />;
}
