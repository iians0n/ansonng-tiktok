/**
 * ============================================================================
 * FILE: src/app/layout.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Next.js App Router root layout wrapping every page in Baton (`/` landing
 *   page and `/dashboard` workspace). Declares site-wide SEO metadata, imports
 *   the global stylesheet (Tailwind v4 + React Flow chrome + design tokens),
 *   and sets baseline light-mode typography and text-selection styling on
 *   `<body>`.
 *
 * HTTP CONTRACT / EXPORTS:
 *   - `metadata` (`Metadata`): HTML `<title>` and `<meta name="description">`
 *     for the Baton web application.
 *   - `default export RootLayout({ children })`: Server Component rendering
 *     `<html lang="en">` and the styled `<body>` container.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Updating global page title/description, OpenGraph metadata, or HTML lang.
 *   - Adding truly global providers (e.g., fonts, analytics, theme wrappers)
 *     that must wrap both `/` and `/dashboard`.
 *   - Changing root `<body>` background, text color, or selection highlight.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Dashboard-specific client state, polling, or error boundaries — those
 *     belong in `src/app/dashboard/page.tsx` and `src/components/BatonApp.tsx`.
 *   - CSS variables, scrollbars, composer surfaces, or React Flow styles —
 *     edit `src/app/globals.css` instead.
 *   - Keep this a Server Component (no `"use client"`) so Next.js `metadata`
 *     export remains valid.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Rendered automatically by Next.js App Router as the root shell around
 *     `src/app/page.tsx` and `src/app/dashboard/page.tsx`.
 *   - Imports `src/app/globals.css` (which loads Tailwind CSS and React Flow).
 * ============================================================================
 */

import type { Metadata } from "next";
// Load global Tailwind layers, CSS custom properties, and React Flow overrides once at root.
import "./globals.css";

// Static HTML <head> metadata shared across all routes unless overridden by a child page.
export const metadata: Metadata = {
  title: "Baton — Human + Agent Collaboration Hub",
  description:
    "Shared Spaces where humans and local coding agents (Claude Code, Cursor, Codex, Antigravity) collaborate live over autonomous MCP, sync PM rules, and compile lossless handoffs.",
};

/**
 * Root App Router layout shell rendered on the server for every route.
 * Sets light-canvas defaults (`bg-white`, charcoal primary ink `#111114`,
 * smooth font antialiasing, and translucent brand-blue text selection).
 */
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-white text-[#111114] antialiased selection:bg-[#2563EB]/15 selection:text-[#111114]">
        {children}
      </body>
    </html>
  );
}
