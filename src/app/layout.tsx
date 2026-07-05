import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "BizMind - دستیار هوشمند کشاورزی",
  description:
    "BizMind - سیستم هوش مصنوعی برای مدیریت فروشگاه لوازم کشاورزی. تحلیل فروش، مدیریت موجودی و سفارش‌دهی هوشمند.",
  icons: {
    icon: "/logo.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning className="dark">
      <body className="antialiased bg-background text-foreground font-sans">
        {children}
        <Toaster position="top-left" richColors />
      </body>
    </html>
  );
}
