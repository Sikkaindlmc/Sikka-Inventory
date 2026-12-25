"use client";
import { ReactNode, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import Sidebar, { allowedLinks } from "@/components/layout/Sidebar";
import MobileNav from "@/components/layout/MobileNav";
import Header from "@/components/layout/Header";
import Brand from "@/components/layout/Brand";
import { X, LogOut } from "lucide-react";
import { api } from "@/lib/client";
import { toast } from "sonner";
import { useI18n } from "@/i18n";
import UserAvatar from "@/components/layout/UserAvatar";
import { notifyNativeAuthenticated } from "@/lib/webDownloads";
import { FinancialYearProvider } from "@/components/common/FinancialYearProvider";

export default function AppLayout({ children }: { children: ReactNode }) {
  const { user, isUnauthorized, mutate } = useAuth();
  const { t, setLanguage } = useI18n();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    if (user?.language) setLanguage(user.language);
  }, [setLanguage, user?.language]);
  useEffect(() => {
    if (user) notifyNativeAuthenticated();
  }, [user]);
  useEffect(() => {
    if (isUnauthorized) {
      router.replace("/login");
    }
  }, [isUnauthorized, router]);
  if (!user) return <div className="min-h-[100dvh] animate-pulse bg-canvas p-6"><div className="h-14 rounded-xl bg-white"/><div className="mt-8 h-64 rounded-2xl bg-white"/></div>;
  async function logout() {
    try {
      await api("/api/auth/logout", "POST");
      await mutate(undefined, { revalidate: false });
      router.replace("/login");
    }
    catch (err) { toast.error(err instanceof Error ? err.message : t("Unable to sign out.")); }
  }
  if (allowedLinks(user).length === 0) return <main className="grid min-h-[100dvh] place-items-center bg-canvas p-6 text-center"><section className="max-w-md rounded-2xl bg-white p-8 shadow-sm"><h1 className="text-xl font-semibold text-ink">{t("No page access assigned. Please contact Admin.")}</h1><button onClick={logout} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-forest px-5 text-sm font-semibold text-white"><LogOut size={17}/>{t("Sign out")}</button></section></main>;
  return <div className="min-h-[100dvh] bg-[#174c3c] pt-[env(safe-area-inset-top)]"><Sidebar user={user} onLogout={() => { void logout(); }}/>
    {drawer && <div className="no-print fixed inset-0 z-50 bg-black/35 lg:hidden" onClick={() => setDrawer(false)}><div className="flex h-full w-[min(84vw,320px)] flex-col bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] shadow-2xl" onClick={event => event.stopPropagation()}>
      <div className="flex items-center justify-between border-b border-line"><Brand/><button className="mr-3 grid h-11 w-11 place-items-center rounded-xl" onClick={() => setDrawer(false)} aria-label={t("Close menu")}><X size={20}/></button></div>
      <nav className="flex-1 space-y-1 px-3 py-5">{allowedLinks(user).map(item => { const Icon = item.icon; return <button key={item.path} onClick={() => { setDrawer(false); router.push(item.path); }} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm text-slate-600"><Icon size={18}/>{t(item.title)}</button>; })}</nav>
      <div className="border-t border-line p-4"><div className="mb-2 flex items-center gap-2 text-sm font-semibold"><UserAvatar user={user} className="h-8 w-8"/>{user.fullName}</div><button onClick={logout} className="flex h-11 items-center gap-2 text-sm text-slate-500"><LogOut size={17}/>{t("Sign out")}</button></div>
    </div></div>}
    <FinancialYearProvider>
      <div className="min-h-[100dvh] bg-canvas lg:pl-[248px]"><Header user={user} onMenu={() => setDrawer(true)} onLogout={() => { void logout(); }}/><main className="mx-auto max-w-[1500px] px-4 pb-28 pt-6 sm:px-7 sm:pt-8 lg:pb-10">{children}</main></div>
    </FinancialYearProvider>
    <MobileNav user={user}/>
  </div>;
}
