import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Atom Demo — 你想创造什么？",
  description: "通过对话直接生成 Web 应用",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
