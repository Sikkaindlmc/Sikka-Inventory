"use client";
import { usePathname, useRouter } from "next/navigation";
import { User } from "@/types";
import { allowedLinks } from "@/components/layout/Sidebar";
import { useI18n } from "@/i18n";
export default function MobileNav({ user }: { user: User }) {
  const pathname = usePathname(); const router = useRouter(); const links = allowedLinks(user);
  const { t } = useI18n();
  return <nav className={`no-print safe-bottom fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-white/95 px-1 pt-2 backdrop-blur lg:hidden`} style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}>
    {links.map(item => { const Icon = item.icon; const active = pathname.startsWith(item.path); return <button key={item.path} onClick={() => router.push(item.path)} className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl text-[9px] font-semibold ${active ? "text-forest" : "text-slate-400"}`}><Icon size={19} strokeWidth={active ? 2.4 : 1.8}/>{t(item.title)}</button>; })}
  </nav>;
}
