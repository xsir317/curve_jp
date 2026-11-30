import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/klee-one/400.css";
import "@fontsource/noto-sans-jp/400.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Curve · 日语学习",
  description: "从平假名开始学习日语。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF8F4" },
    { media: "(prefers-color-scheme: dark)", color: "#16171A" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
