import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Baton — Living Context & Architecture Hub",
  description:
    "Living Context & Architecture Hub for Human-Agent Engineering Teams. Track why architecture changed, who/which agent owns it, and what breaks when requirements shift.",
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
