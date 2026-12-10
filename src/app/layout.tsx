import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Baton — Autonomous MCP Hub for Parallel Human + Agent Teams",
  description:
    "Connect coding agents once via MCP so parallel human-agent pods stay autonomously synced with the Orchestrator Brain, talk to peer agents live across users, follow PM global rules, and hand off losslessly.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="bg-[#010101] text-white antialiased selection:bg-[#25F4EE]/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
