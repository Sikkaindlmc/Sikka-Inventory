"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

type AppVersionEnvelope = {
  success: boolean;
  data: { version: string } | null;
  code?: string;
  message?: string;
};

const VERSION_CHECK_INTERVAL = 30 * 60 * 1000;

export default function PwaRuntimeFeatures() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    let updatePrompted = false;
    let lastVersionCheck = 0;
    let controllerChanged = false;
    let hadController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
    let registration: ServiceWorkerRegistration | null = null;
    let updateTimer: number | undefined;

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

    return () => {
      active = false;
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

  return offline && <div role="status" className="fixed inset-x-0 top-0 z-[90] bg-amber-100 px-4 pb-2 pt-[max(.5rem,env(safe-area-inset-top))] text-center text-sm font-semibold text-amber-950 shadow-sm">
    Offline — some data may be unavailable. Reconnect and retry.
  </div>;
}
