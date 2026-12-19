export const INSTALL_BANNER_DISMISSED_KEY = "sikka-install-banner-dismissed";

export type NativeCheckWindow = {
  SikkaNative?: unknown;
  Capacitor?: { isNativePlatform?: () => boolean };
  matchMedia?: (query: string) => { matches: boolean };
};

export type StorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

export function isNativePlatform(win?: NativeCheckWindow | null): boolean {
  if (!win) return false;
  if (win.SikkaNative) return true;
  try {
    return Boolean(win.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function isStandaloneMode(
  win?: NativeCheckWindow | null,
  nav?: { standalone?: boolean } | null
): boolean {
  try {
    if (win?.matchMedia?.("(display-mode: standalone)").matches) return true;
  } catch {
    // Ignore matchMedia errors on older environments.
  }
  return Boolean(nav?.standalone);
}

export function readInstallBannerDismissed(storage?: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(INSTALL_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function persistInstallBannerDismissed(storage?: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(INSTALL_BANNER_DISMISSED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function shouldShowInstallBanner(state: {
  hasPrompt: boolean;
  isInstalled: boolean;
  isNative: boolean;
  isDismissed: boolean;
}): boolean {
  return Boolean(state.hasPrompt && !state.isInstalled && !state.isNative && !state.isDismissed);
}
