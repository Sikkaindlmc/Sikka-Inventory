"use client";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight, Building2, ClipboardList, LayoutDashboard, LogOut, Users } from "lucide-react";
import { api } from "@/lib/client";
import { User } from "@/types";
import Brand from "@/components/layout/Brand";
import { toast } from "sonner";
import { useI18n } from "@/i18n";
import UserAvatar from "@/components/layout/UserAvatar";
const links = [
  { path: "/dashboard", title: "Dashboard", key: "dashboard", icon: LayoutDashboard },
  { path: "/data-master", title: "Data Master", key: "masters", icon: Building2 },
  { path: "/inventory", title: "Inventory", key: "inventory", icon: ArrowLeftRight },
  { path: "/report", title: "Reports", key: "reports", icon: ClipboardList },
  { path: "/user-management", title: "User Management", key: "users", icon: Users }
];
export function allowedLinks(user: User) {
  return links.filter(item => item.key === "users"
    ? user.role === "admin"
    : item.key === "masters"
      ? user.role === "admin" || user.accessPages.includes("masters") || Boolean(user.categoryPermissions?.length)
      : user.role === "admin" || user.accessPages.includes(item.key));
}
export default function Sidebar({ user }: { user: User }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useI18n();
  async function logout() {
    try { await api("/api/auth/logout", "POST"); router.replace("/login"); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Unable to sign out."); }
  }
  return <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-line bg-white lg:flex">
    <Brand/><nav className="flex-1 space-y-1 px-3 py-5"><p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">{t("Workspace")}</p>{allowedLinks(user).map(item => {
      const Icon = item.icon; const active = pathname.startsWith(item.path);
      return <button key={item.path} onClick={() => router.push(item.path)} className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium ${active ? "bg-mint text-forest" : "text-slate-500 hover:bg-slate-50 hover:text-ink"}`}><Icon size={18}/>{t(item.title)}{active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-forest"/>}</button>;
    })}</nav>
    <div className="border-t border-line p-4"><div className="mb-3 flex items-center gap-3 rounded-xl bg-canvas p-3"><UserAvatar user={user} className="h-9 w-9"/><div className="min-w-0"><p className="truncate text-sm font-semibold">{user.fullName}</p><p className="text-xs text-slate-500">{t(user.role === "admin" ? "Admin" : "Sub-user")}</p></div></div><button onClick={logout} className="flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm text-slate-500 hover:bg-slate-50"><LogOut size={17}/>{t("Sign out")}</button></div>
  </aside>;
}
