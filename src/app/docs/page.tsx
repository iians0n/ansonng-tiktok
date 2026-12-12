import type { Metadata } from "next";
import { DocsPage } from "@/components/DocsPage";

export const metadata: Metadata = {
  title: "From question to handoff · Baton guide",
  description: "Follow a sample question, inspect a handoff and connect a coding agent with MCP.",
};

export default function DocsRoute() {
  return <DocsPage />;
}
