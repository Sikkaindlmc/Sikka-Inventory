import type { Metadata } from "next";
import "./globals.css";
import Toast from "@/components/common/Toast";
import "@fontsource/noto-sans-devanagari/400.css";
import "@fontsource/noto-sans-devanagari/600.css";
import "@fontsource/noto-sans-devanagari/700.css";
import { I18nProvider } from "@/i18n";

export const metadata: Metadata = {
  title: "Sikka Inventory Management System",
  description: "Mobile-first inventory and warehouse management.",
  icons: { icon: "/logo.jpg", shortcut: "/logo.jpg", apple: "/logo.jpg" }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><I18nProvider>{children}<Toast/></I18nProvider></body></html>;
}
