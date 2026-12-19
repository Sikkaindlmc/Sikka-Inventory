"use client";
import { useEffect, useState } from "react";
import { Download, Menu, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { User } from "@/types";
import { useI18n } from "@/i18n";
import { isNativePlatform, type NativeCheckWindow } from "@/lib/pwaInstall";
import UserAvatar from "@/components/layout/UserAvatar";
import ProfileDialog from "@/components/layout/ProfileDialog";

const names: Record<string, string> = { "/dashboard": "Dashboard", "/data-master": "Data Master", "/inventory": "Inventory", "/report": "Reports", "/user-management": "User Management" };
const FALLBACK_APK_URL = "/downloads/SikkaInventory-v1.0.1.apk";

function isSafeApkUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url.trim()) return false;
  const trimmed = url.trim();
  if (/^\/downloads\/[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/i.test(trimmed) && !trimmed.includes("..")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && /\.apk$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export default function Header({ user, onMenu, onLogout }: { user: User; onMenu: () => void; onLogout: () => void }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isNative, setIsNative] = useState(true);
  const [downloadingApp, setDownloadingApp] = useState(false);

  useEffect(() => {
    setIsNative(isNativePlatform(window as Window & NativeCheckWindow));
  }, []);

  async function downloadAppApk() {
    if (downloadingApp) return;
    setDownloadingApp(true);
    let apkUrl = FALLBACK_APK_URL;
    try {
      const response = await fetch("/app/version.json", { cache: "no-store" });
      if (response.ok) {
        const metadata = await response.json() as { apkUrl?: unknown };
        if (isSafeApkUrl(metadata.apkUrl)) {
          apkUrl = metadata.apkUrl.trim();
        }
      }
    } catch {
      apkUrl = FALLBACK_APK_URL;
    } finally {
      setDownloadingApp(false);
    }
    const anchor = document.createElement("a");
    anchor.href = apkUrl;
    anchor.setAttribute("download", "");
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  return <header className="no-print sticky top-0 z-20 flex h-[68px] items-center justify-between gap-2 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-7">
    <div className="flex min-w-0 items-center gap-3"><button onClick={onMenu} aria-label={t("Open menu")} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-canvas lg:hidden"><Menu size={21}/></button><div className="min-w-0 lg:hidden"><p className="truncate text-sm font-bold tracking-wide">SIKKA INVENTORY</p><p className="truncate text-[11px] text-slate-400">{t("Management System")}</p></div><div className="hidden text-sm font-medium text-slate-500 lg:block">{t("Operations")} <span className="px-1 text-slate-300">/</span> <span className="text-ink">{t(names[pathname] || "Workspace")}</span></div></div>
    <div className="relative flex shrink-0 items-center gap-2 sm:gap-3">
      {!isNative && (
        <button type="button" disabled={downloadingApp} onClick={() => void downloadAppApk()} aria-label={t("Download App")} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-white px-2.5 text-xs font-semibold text-ink hover:bg-canvas disabled:opacity-60 sm:px-3">
          <Download size={14}/>
          <span>{t("App")}</span>
        </button>
      )}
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
