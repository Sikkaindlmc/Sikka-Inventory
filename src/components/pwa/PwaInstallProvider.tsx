"use client";

import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/i18n";
import {
  isNativePlatform,
  isStandaloneMode,
  persistInstallBannerDismissed,
  readInstallBannerDismissed,
  shouldShowInstallBanner,
  type NativeCheckWindow
} from "@/lib/pwaInstall";

type InstallChoice = { outcome: "accepted" | "dismissed"; platform: string };
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};
type InstallWindow = Window & NativeCheckWindow & { __sikkaDeferredInstallPrompt?: InstallPromptEvent | null };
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

function getSafeLocalStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function usePwaInstall() {
  return useContext(PwaInstallContext);
}

export default function PwaInstallProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isNative, setIsNative] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const installWindow = window as InstallWindow;
    setInstalled(isStandaloneMode(installWindow, navigator as Navigator & { standalone?: boolean }));
    setIsNative(isNativePlatform(installWindow));
    setDismissed(readInstallBannerDismissed(getSafeLocalStorage()));

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const prompt = event as InstallPromptEvent;
      installWindow.__sikkaDeferredInstallPrompt = prompt;
      setPromptEvent(prompt);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      installWindow.__sikkaDeferredInstallPrompt = null;
    };
    if (installWindow.__sikkaDeferredInstallPrompt) {
      setPromptEvent(installWindow.__sikkaDeferredInstallPrompt);
      installWindow.__sikkaDeferredInstallPrompt = null;
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");
    const onDisplayModeChange = () => {
      if (isStandaloneMode(installWindow, navigator as Navigator & { standalone?: boolean })) {
        setInstalled(true);
      }
    };
    standaloneQuery.addEventListener("change", onDisplayModeChange);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      standaloneQuery.removeEventListener("change", onDisplayModeChange);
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

  function dismissInstallBanner() {
    setDismissed(true);
    persistInstallBannerDismissed(getSafeLocalStorage());
  }

  const canInstall = Boolean(promptEvent) && !installed && !isNative;
  const showBanner = shouldShowInstallBanner({
    hasPrompt: Boolean(promptEvent),
    isInstalled: installed,
    isNative,
    isDismissed: dismissed
  });

  return <PwaInstallContext.Provider value={{ canInstall, isInstalled: installed, install }}>
    {children}
    {showBanner && <aside className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-3 z-40 flex items-center gap-1 rounded-2xl border border-line bg-white p-1.5 shadow-lg sm:bottom-4 sm:right-4">
      <button type="button" onClick={() => void install()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-forest px-3.5 text-xs font-semibold text-white hover:bg-forest/95">
        <Download size={15}/>
        {t("Install App")}
      </button>
      <button type="button" aria-label={t("Dismiss install prompt")} onClick={dismissInstallBanner} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-canvas">
        <X size={16}/>
      </button>
    </aside>}
  </PwaInstallContext.Provider>;
}
