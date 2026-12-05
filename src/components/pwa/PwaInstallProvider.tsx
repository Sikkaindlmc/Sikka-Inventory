"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Check, Download, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/i18n";

type InstallChoice = { outcome: "accepted" | "dismissed"; platform: string };
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};
type InstallWindow = Window & { __sikkaDeferredInstallPrompt?: InstallPromptEvent | null };
type PwaInstallContextValue = {
  canInstall: boolean;
  isInstalled: boolean;
  install: () => Promise<boolean>;
};

const PwaInstallContext = createContext<PwaInstallContextValue>({
  canInstall: false,
  isInstalled: false,
  install: async () => false
});

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

export function usePwaInstall() {
  return useContext(PwaInstallContext);
}

export default function PwaInstallProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);
  const [showAndroidHint, setShowAndroidHint] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setInstalled(isStandalone() || Capacitor.isNativePlatform());

    const userAgent = navigator.userAgent;
    const isAndroidChrome = /android/i.test(userAgent) && /chrome/i.test(userAgent) && !/(edg|opr|brave)/i.test(userAgent);
    const isIos = /iphone|ipad|ipod/i.test(userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isSafari = /safari/i.test(userAgent) && !/(crios|fxios|edgios|opios)/i.test(userAgent);
    let hintDismissed = false;
    let androidHintDismissed = false;
    try {
      hintDismissed = window.localStorage.getItem("sikka-ios-install-hint-dismissed") === "1";
      androidHintDismissed = window.localStorage.getItem("sikka-android-install-hint-dismissed") === "1";
    } catch (error) {
      console.warn("Could not read the install-instruction preference:", error);
    }
    if (isIos && isSafari && !isStandalone() && !hintDismissed) setShowIosHint(true);
    if (isAndroidChrome && !isStandalone() && !androidHintDismissed) setShowAndroidHint(true);

    const installWindow = window as InstallWindow;
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const prompt = event as InstallPromptEvent;
      installWindow.__sikkaDeferredInstallPrompt = prompt;
      setPromptEvent(prompt);
      setShowAndroidHint(false);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      setShowIosHint(false);
      setShowAndroidHint(false);
      installWindow.__sikkaDeferredInstallPrompt = null;
    };
    if (installWindow.__sikkaDeferredInstallPrompt) {
      setPromptEvent(installWindow.__sikkaDeferredInstallPrompt);
      setShowAndroidHint(false);
      installWindow.__sikkaDeferredInstallPrompt = null;
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!promptEvent) return false;
    const prompt = promptEvent;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
      return choice.outcome === "accepted";
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to install Sikka Inventory.");
      return false;
    } finally {
      setPromptEvent(current => current === prompt ? null : current);
      const installWindow = window as InstallWindow;
      if (installWindow.__sikkaDeferredInstallPrompt === prompt) {
        installWindow.__sikkaDeferredInstallPrompt = null;
      }
    }
  }

  function dismissIosHint() {
    try {
      window.localStorage.setItem("sikka-ios-install-hint-dismissed", "1");
    } catch (error) {
      console.warn("Could not save the install-instruction preference:", error);
    }
    setShowIosHint(false);
  }

  function dismissAndroidHint() {
    try {
      window.localStorage.setItem("sikka-android-install-hint-dismissed", "1");
    } catch (error) {
      console.warn("Could not save the install-instruction preference:", error);
    }
    setShowAndroidHint(false);
  }

  const canInstall = Boolean(promptEvent) && !installed;
  return <PwaInstallContext.Provider value={{ canInstall, isInstalled: installed, install }}>
    {children}
    {canInstall && !dismissed && <aside className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-xl sm:bottom-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-mint text-forest"><Download size={19}/></span>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink">{t("Install Sikka Inventory")}</p><p className="text-xs text-slate-500">{t("Add the app to your home screen or desktop.")}</p></div>
      <button type="button" onClick={() => void install()} className="min-h-11 rounded-xl bg-forest px-3 text-xs font-semibold text-white">{t("Install")}</button>
      <button type="button" aria-label={t("Dismiss install prompt")} onClick={() => setDismissed(true)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500"><X size={17}/></button>
    </aside>}
    {showIosHint && !installed && <aside role="status" className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-line bg-white p-4 shadow-xl sm:bottom-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-mint text-forest"><Share2 size={19}/></span>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink">{t("Add Sikka Inventory to Home Screen")}</p><p className="mt-1 text-xs leading-5 text-slate-600">{t("In Safari, tap Share, then Add to Home Screen.")}</p><div className="mt-2 flex items-center gap-1 text-[11px] font-medium text-forest"><Share2 size={13}/><span>{t("Share")}</span><span>→</span><Check size={13}/><span>{t("Add to Home Screen")}</span></div></div>
      <button type="button" aria-label={t("Dismiss install instructions")} onClick={dismissIosHint} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500"><X size={17}/></button>
    </aside>}
    {showAndroidHint && !canInstall && !installed && <aside role="status" className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-line bg-white p-4 shadow-xl sm:bottom-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-mint text-forest"><Download size={19}/></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">{t("Install Sikka Inventory")}</p>
        <p className="mt-1 text-xs leading-5 text-slate-600">{window.isSecureContext
          ? t("In Chrome, open the menu and choose Install app or Add to Home screen.")
          : t("PWA installation requires a secure HTTPS connection.")}</p>
      </div>
      <button type="button" aria-label={t("Dismiss install instructions")} onClick={dismissAndroidHint} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500"><X size={17}/></button>
    </aside>}
  </PwaInstallContext.Provider>;
}
