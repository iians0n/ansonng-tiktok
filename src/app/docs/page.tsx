/**
 * ============================================================================
 * FILE: src/app/docs/page.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Public Next.js App Router route (`/docs`) serving the comprehensive Baton
 *   documentation, 8-tool MCP reference, CLI reference, REST API overview, and
 *   interactive 2-repo dogfooding playbook.
 * ============================================================================
 */

import type { Metadata } from "next";
import { DocsPage } from "@/components/DocsPage";

export const metadata: Metadata = {
  title: "Baton Docs — Features, MCP Reference & Real-Project Playbook",
  description:
    "Complete guide to Baton: Shared Spaces, 8 Autonomous MCP tools, CLI commands, PM Global Rules, Dual-Mode Handoff, and a hands-on 2-repo testing playbook.",
};

export default function DocsRoute() {
  return <DocsPage />;
}
