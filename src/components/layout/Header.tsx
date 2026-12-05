"use client";
import { useState } from "react";
import { Menu, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { User } from "@/types";
import { useI18n } from "@/i18n";
import UserAvatar from "@/components/layout/UserAvatar";
import ProfileDialog from "@/components/layout/ProfileDialog";
const names: Record<string, string> = { "/dashboard": "Dashboard", "/data-master": "Data Master", "/inventory": "Inventory", "/report": "Reports", "/user-management": "User Management" };
export default function Header({ user, onMenu, onLogout }: { user: User; onMenu: () => void; onLogout: () => void }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  return <header className="no-print sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-line bg-white/95 px-4 backdrop-blur sm:px-7">
    <div className="flex items-center gap-3"><button onClick={onMenu} aria-label={t("Open menu")} className="grid h-11 w-11 place-items-center rounded-xl text-slate-600 hover:bg-canvas lg:hidden"><Menu size={21}/></button><div className="lg:hidden"><p className="text-sm font-bold tracking-wide">SIKKA INVENTORY</p><p className="text-[11px] text-slate-400">{t("Management System")}</p></div><div className="hidden text-sm font-medium text-slate-500 lg:block">{t("Operations")} <span className="px-1 text-slate-300">/</span> <span className="text-ink">{t(names[pathname] || "Workspace")}</span></div></div>
    <div className="relative flex items-center gap-3">
      <button type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen(open => !open)} className="flex items-center gap-3 rounded-xl p-1.5 text-left hover:bg-canvas">
        <span className="hidden text-xs text-slate-500 sm:block">{t("Good day, {name}", { name: user.fullName.split(" ")[0] })}</span>
        <UserAvatar user={user} className="h-9 w-9"/>
      </button>
      {menuOpen && <div className="absolute right-0 top-full z-40 mt-2 w-48 rounded-xl border border-line bg-white p-1.5 shadow-xl">
        <button type="button" onClick={() => { setMenuOpen(false); setProfileOpen(true); }} className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-canvas"><UserRound size={16}/>{t("My Profile")}</button>
        <button type="button" onClick={() => { setMenuOpen(false); onLogout(); }} className="flex h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm text-slate-600 hover:bg-canvas">{t("Sign out")}</button>
      </div>}
    </div>
    {profileOpen && <ProfileDialog user={user} onClose={() => setProfileOpen(false)}/>}
  </header>;
}
