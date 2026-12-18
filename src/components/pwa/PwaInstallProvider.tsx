"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/i18n";

type InstallChoice = { outcome: "accepted" | "dismissed"; platform: string };
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};
type InstallWindow = Window & { __sikkaDeferredInstallPrompt?: InstallPromptEvent | null };
const INSTALL_DISMISSED_UNTIL_KEY = "sikka-install-banner-dismissed-until";
const INSTALL_DISMISSAL_DURATION = 7 * 24 * 60 * 60 * 1000;
const INSTALL_PROMPT_FALLBACK_DELAY = 2500;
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
  const [showFallback, setShowFallback] = useState(false);
  const [installInstructions, setInstallInstructions] = useState("");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setInstalled(isStandalone());

    const userAgent = navigator.userAgent;
    const isAndroidChrome = /android/i.test(userAgent) && /chrome/i.test(userAgent) && !/(edg|opr|brave)/i.test(userAgent);
    const isIos = /iphone|ipad|ipod/i.test(userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isInAppBrowser = /whatsapp|fban|fbav|fb_iab|instagram/i.test(userAgent);
    setInstallInstructions(isInAppBrowser
      ? t("Open this link in Chrome to install.")
      : isIos
        ? t("On iPhone: tap Share, then Add to Home Screen.")
        : isAndroidChrome
          ? t("On Android Chrome: tap the three-dot menu, then Add to Home screen or Install app.")
          : t("Open your browser menu and choose Add to Home screen or Install app."));

    let dismissedUntil = 0;
    try {
      dismissedUntil = Number(window.localStorage.getItem(INSTALL_DISMISSED_UNTIL_KEY));
    } catch (error) {
      console.warn("Could not read the install-banner preference:", error);
    }
    if (dismissedUntil > Date.now()) {
      setDismissed(true);
    } else if (dismissedUntil) {
      try {
        window.localStorage.removeItem(INSTALL_DISMISSED_UNTIL_KEY);
      } catch (error) {
        console.warn("Could not clear the expired install-banner preference:", error);
      }
    }

    const installWindow = window as InstallWindow;
    let fallbackTimer: number | undefined;
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const prompt = event as InstallPromptEvent;
      installWindow.__sikkaDeferredInstallPrompt = prompt;
      setPromptEvent(prompt);
      setShowFallback(false);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      setShowFallback(false);
      installWindow.__sikkaDeferredInstallPrompt = null;
    };
    if (installWindow.__sikkaDeferredInstallPrompt) {
      setPromptEvent(installWindow.__sikkaDeferredInstallPrompt);
      setShowFallback(false);
      installWindow.__sikkaDeferredInstallPrompt = null;
    } else if (!isStandalone()) {
      fallbackTimer = window.setTimeout(() => setShowFallback(true), INSTALL_PROMPT_FALLBACK_DELAY);
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");
    const onDisplayModeChange = () => {
      if (isStandalone()) setInstalled(true);
    };
    standaloneQuery.addEventListener("change", onDisplayModeChange);
    return () => {
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      standaloneQuery.removeEventListener("change", onDisplayModeChange);
    };
  }, [t]);

  useEffect(() => {
    if (!dismissed) return;

    let dismissedUntil = 0;
    try {
      dismissedUntil = Number(window.localStorage.getItem(INSTALL_DISMISSED_UNTIL_KEY));
    } catch (error) {
      console.warn("Could not read the install-banner preference:", error);
    }
    if (dismissedUntil <= Date.now()) return;

    const timer = window.setTimeout(() => {
      setDismissed(false);
      try {
        window.localStorage.removeItem(INSTALL_DISMISSED_UNTIL_KEY);
      } catch (error) {
        console.warn("Could not clear the expired install-banner preference:", error);
      }
    }, dismissedUntil - Date.now());
    return () => window.clearTimeout(timer);
  }, [dismissed]);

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

  function dismissInstallBanner() {
    setDismissed(true);
    try {
      window.localStorage.setItem(
        INSTALL_DISMISSED_UNTIL_KEY,
        String(Date.now() + INSTALL_DISMISSAL_DURATION)
      );
    } catch (error) {
      console.warn("Could not save the install-banner preference:", error);
    }
  }

  const canInstall = Boolean(promptEvent) && !installed;
  return <PwaInstallContext.Provider value={{ canInstall, isInstalled: installed, install }}>
    {children}
    {canInstall && !dismissed && <aside className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-xl sm:bottom-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-mint text-forest"><Download size={19}/></span>
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-ink">{t("Install Sikka Inventory")}</p><p className="text-xs text-slate-500">{t("Add the app to your home screen or desktop.")}</p></div>
      <button type="button" onClick={() => void install()} className="min-h-11 rounded-xl bg-forest px-3 text-xs font-semibold text-white">{t("Install")}</button>
      <button type="button" aria-label={t("Dismiss install prompt")} onClick={dismissInstallBanner} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-500"><X size={17}/></button>
    </aside>}
    {showFallback && !canInstall && !installed && <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 text-center sm:bottom-4">
      <details className="inline-block max-w-md rounded-xl border border-line bg-white px-3 py-2 text-left text-sm shadow-lg">
        <summary className="cursor-pointer font-semibold text-forest underline">{t("How to install")}</summary>
        <p className="mt-2 text-xs leading-5 text-slate-600">{installInstructions}</p>
      </details>
    </div>}
  </PwaInstallContext.Provider>;
}
