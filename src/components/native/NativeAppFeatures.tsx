"use client";

import { useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import { toast } from "sonner";
import { installNativeDownloadHandling } from "@/lib/nativeDownloads";

type AppVersionEnvelope = {
  success: boolean;
  data: {
    version: string;
    minimumRequiredVersionCode: number;
    downloadUrl: string;
  } | null;
  code?: string;
  message?: string;
};

const VERSION_CHECK_INTERVAL = 30 * 60 * 1000;

export default function NativeAppFeatures() {
  const [requiredUpdate, setRequiredUpdate] = useState("");
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    let updatePrompted = false;
    let lastBackPress = 0;
    let lastVersionCheck = 0;
    let controllerChanged = false;
    let hadController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
    let registration: ServiceWorkerRegistration | null = null;
    let updateTimer: number | undefined;
    const removeDownloadListeners = installNativeDownloadHandling();
    const isNative = Capacitor.isNativePlatform();

    function offerRefresh(onRefresh: () => void) {
      if (updatePrompted) return;
      updatePrompted = true;
      toast.message("New version available - Refresh", {
        action: { label: "Refresh", onClick: onRefresh }
      });
    }

    function onControllerChange() {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (controllerChanged) return;
      controllerChanged = true;
      window.location.reload();
    }

    async function checkAppVersion() {
      lastVersionCheck = Date.now();
      const response = await fetch("/api/app-version", { cache: "no-store" });
      const payload = await response.json() as AppVersionEnvelope;
      if (!response.ok || !payload.success || !payload.data) {
        if (payload.code === "OFFLINE") setOffline(true);
        throw new Error(payload.message || "App version information could not be loaded.");
      }
      setOffline(!navigator.onLine);

      const version = payload.data.version;
      let previousVersion = "";
      try {
        previousVersion = window.localStorage.getItem("sikka-app-version") || "";
      } catch (error) {
        console.warn("Could not read the app version preference:", error);
      }
      if (previousVersion && previousVersion !== version) {
        offerRefresh(() => window.location.reload());
      }
      try {
        window.localStorage.setItem("sikka-app-version", version);
      } catch (error) {
        console.warn("Could not save the app version preference:", error);
      }

      if (active && isNative) {
        const appInfo = await App.getInfo();
        const currentVersionCode = Number(appInfo.build);
        if (Number.isSafeInteger(currentVersionCode) && currentVersionCode < payload.data.minimumRequiredVersionCode) {
          setRequiredUpdate(payload.data.downloadUrl);
        }
      }
    }

    function checkVersionSafely() {
      void checkAppVersion().catch(error => {
        if (!active) return;
        if (error instanceof TypeError) setOffline(true);
        console.warn("App version check failed:", error);
      });
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible" && Date.now() - lastVersionCheck >= VERSION_CHECK_INTERVAL) {
        checkVersionSafely();
        void registration?.update().catch(error => console.warn("Service worker update check failed:", error));
      }
    }

    function onOnline() {
      setOffline(false);
      checkVersionSafely();
    }
    function onOffline() { setOffline(true); }

    setOffline(!navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    checkVersionSafely();
    const versionTimer = window.setInterval(checkVersionSafely, VERSION_CHECK_INTERVAL);

    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      void navigator.serviceWorker.register("/sw.js")
        .then(nextRegistration => {
          if (!active) return;
          registration = nextRegistration;
          if (registration.waiting && navigator.serviceWorker.controller) {
            offerRefresh(() => registration?.waiting?.postMessage("SKIP_WAITING"));
          }
          registration.addEventListener("updatefound", () => {
            const installing = registration?.installing;
            installing?.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                offerRefresh(() => registration?.waiting?.postMessage("SKIP_WAITING"));
              }
            });
          });
          void registration.update().catch(error => console.warn("Service worker update check failed:", error));
          updateTimer = window.setInterval(() => {
            void registration?.update().catch(error => console.warn("Service worker update check failed:", error));
          }, VERSION_CHECK_INTERVAL);
        })
        .catch(error => console.error("Service worker registration failed:", error));
    }

    if (isNative) {
      void StatusBar.setBackgroundColor({ color: "#174c3c" })
        .then(() => StatusBar.setStyle({ style: Style.Light }))
        .catch(error => console.error("Android status bar setup failed:", error));

      void App.addListener("backButton", ({ canGoBack }) => {
        const onDashboard = window.location.pathname === "/" || window.location.pathname.startsWith("/dashboard");
        if (onDashboard) {
          const now = Date.now();
          if (now - lastBackPress < 2000) {
            App.exitApp();
          } else {
            lastBackPress = now;
            toast.message("Press back again to exit");
          }
        } else if (canGoBack && window.history.length > 1) {
          window.history.back();
        } else {
          window.location.assign("/dashboard");
        }
      }).then(listener => {
        if (!active) void listener.remove();
      }).catch(error => console.error("Android back-button handler failed:", error));
    }

    return () => {
      active = false;
      removeDownloadListeners();
      window.clearInterval(versionTimer);
      if (updateTimer) window.clearInterval(updateTimer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      }
    };
  }, []);

  return <>
    {offline && <div role="status" className="fixed inset-x-0 top-0 z-[90] bg-amber-100 px-4 pb-2 pt-[max(.5rem,env(safe-area-inset-top))] text-center text-sm font-semibold text-amber-950 shadow-sm">
      Offline — some data may be unavailable. Reconnect and retry.
    </div>}
    {requiredUpdate && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/60 p-5" role="alertdialog" aria-modal="true" aria-labelledby="required-app-update">
      <section className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <h2 id="required-app-update" className="text-lg font-bold text-ink">Update required</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">Install the latest Sikka Inventory app to continue.</p>
        <a href={requiredUpdate} target="_blank" rel="noopener noreferrer" onClick={event => {
          if (Capacitor.isNativePlatform()) {
            event.preventDefault();
            void Browser.open({ url: requiredUpdate }).catch(error => console.error("Could not open the app update link:", error));
          }
        }} className="mt-5 flex min-h-11 items-center justify-center rounded-xl bg-forest px-4 text-sm font-semibold text-white">Download update</a>
      </section>
    </div>}
  </>;
}
