import type { Metadata } from "next";
// Load global Tailwind layers, CSS custom properties, and React Flow overrides once at root.
import "./globals.css";

// Static HTML <head> metadata shared across all routes unless overridden by a child page.
export const metadata: Metadata = {
  title: "Baton — Human + Agent Collaboration Hub",
  description:
    "Track open questions, decisions and assigned work in one workspace. Export the next steps for a person or coding agent.",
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
