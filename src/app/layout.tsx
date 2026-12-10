import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Baton — Human + Agent Collaboration Hub",
  description:
    "Shared Spaces where humans and local coding agents (Claude Code, Cursor, Codex, Antigravity) collaborate live over autonomous MCP, sync PM rules, and compile lossless handoffs.",
};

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
