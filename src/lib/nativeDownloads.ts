"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";
import { toast } from "sonner";

type NativeDownloadResult = { uri: string; fileName: string };
type SavedDownload = {
  native: boolean;
  uri?: string;
  openUrl?: string;
  shared?: boolean;
  fileName: string;
  mimeType: string;
};
type NativeDownloadBridge = {
  saveFile(options: { data: string; fileName: string; mimeType: string }): Promise<NativeDownloadResult>;
  downloadUrl(options: { url: string; fileName: string; mimeType: string }): Promise<NativeDownloadResult>;
  recordStackCardTap(options: { stackCardId: string; plantCode: string; binNo: string; materialCode: string }): Promise<void>;
  openAppSettings(): Promise<void>;
  openFile(options: { uri: string; mimeType: string; fileName?: string }): Promise<void>;
  shareFile(options: { uri: string; mimeType: string; title: string; fileName?: string }): Promise<void>;
  setZoomEnabled(options: { enabled: boolean }): Promise<void>;
  printCurrentPage(options: { title: string }): Promise<void>;
};

const NativeDownloads = registerPlugin<NativeDownloadBridge>("SikkaDownloads");
type WebViewDownload = { url: string; fileName: string; mimeType: string };

export function isAndroidWebView() {
  if (typeof navigator === "undefined") return false;
  const userAgent = navigator.userAgent;
  return /android/i.test(userAgent)
    && (/;\s*wv\)/i.test(userAgent)
      || /SikkaInventoryAndroidWebView/i.test(userAgent)
      || Capacitor.isNativePlatform());
}

export function recordNativeStackCardTap(card: { _id: string; plantCode: string; binNo: string; materialCode: string }) {
  if (Capacitor.getPlatform() !== "android") return;
  void NativeDownloads.recordStackCardTap({
    stackCardId: card._id,
    plantCode: card.plantCode,
    binNo: card.binNo,
    materialCode: card.materialCode
  }).catch(error => console.error("Could not record Stack Card tap diagnostics:", error));
}

export function setNativeZoomEnabled(enabled: boolean) {
  if (!Capacitor.isNativePlatform()) return;
  void NativeDownloads.setZoomEnabled({ enabled }).catch(error => console.error("Could not update WebView zoom:", error));
}

export function printCurrentPage(title: string) {
  if (Capacitor.isNativePlatform()) return NativeDownloads.printCurrentPage({ title });
  window.print();
  return Promise.resolve();
}

function isAppleMobileDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function usesWebShareForFiles() {
  return isAppleMobileDevice() && typeof navigator.share === "function";
}

async function blobToBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.length);
    const codeUnits: number[] = [];
    for (let index = offset; index < end; index += 1) codeUnits.push(bytes[index]);
    binary += String.fromCharCode.apply(null, codeUnits);
  }
  return btoa(binary);
}

export async function saveDownload(blob: Blob, fileName: string, mimeType: string): Promise<SavedDownload> {
  if (Capacitor.isNativePlatform()) {
    const result = await NativeDownloads.saveFile({ data: await blobToBase64(blob), fileName, mimeType });
    return { native: true, ...result, mimeType };
  }

  if (usesWebShareForFiles()) {
    const file = new File([blob], fileName, { type: mimeType });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return { native: false, shared: true, fileName, mimeType };
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return { native: false, shared: true, fileName, mimeType };
        }
        throw error;
      }
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.type = mimeType;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
  return { native: false, fileName, mimeType, openUrl: url };
}

function downloadTarget(url: string) {
  const target = new URL(url, window.location.href);
  if (target.origin !== window.location.origin) {
    throw new Error("Downloads must come from this site.");
  }
  return target;
}

async function fetchDownloadBlob(url: string, mimeType: string) {
  const response = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!response.ok) {
    let message = `The download failed with HTTP ${response.status}.`;
    try {
      const payload = await response.json() as { message?: string; error?: string };
      message = payload.message || payload.error || message;
    } catch {
      // Keep the HTTP status when the server does not return JSON.
    }
    throw new Error(message);
  }
  const responseType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (responseType !== mimeType.toLowerCase()) {
    throw new Error("The server did not return the requested file type.");
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error("The generated file is empty.");
  if (mimeType.toLowerCase() === "application/pdf" && !(await blob.slice(0, 5).text()).startsWith("%PDF-")) {
    throw new Error("The server response is not a valid PDF.");
  }
  return blob;
}

export async function downloadFileFromUrl(url: string, fileName: string, mimeType: string) {
  const target = downloadTarget(url);

  if (Capacitor.isNativePlatform()) {
    if (target.protocol !== "https:") throw new Error("Secure downloads require HTTPS.");
    const saved = await NativeDownloads.downloadUrl({ url: target.href, fileName, mimeType });
    const result: SavedDownload = { native: true, ...saved, mimeType };
    notifyNativeDownload(result, "Stack Card");
    return {};
  }

  if (isAppleMobileDevice()) {
    if (typeof navigator.share === "function") {
      const blob = await fetchDownloadBlob(target.href, mimeType);
      const file = new File([blob], fileName, { type: mimeType });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: fileName });
          toast.success("Stack Card PDF shared. Choose Save to Files to keep a copy.");
          return {};
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            toast.message("PDF sharing was canceled; no file was saved.");
            return {};
          }
          throw error;
        }
      }
    }
    return { fallbackUrl: target.href };
  }

  const link = document.createElement("a");
  link.href = target.href;
  link.download = fileName;
  link.type = mimeType;
  document.body.appendChild(link);
  link.click();
  link.remove();
  toast.message(`PDF download started: ${fileName}`);
  return {};
}

export function notifyNativeDownload(file: SavedDownload, label: string) {
  if (file.shared) return;
  if (!file.native) {
    toast.success(`${label} saved in Downloads: ${file.fileName}`, {
      action: file.openUrl
        ? { label: "Open", onClick: () => window.open(file.openUrl, "_blank", "noopener,noreferrer") }
        : undefined
    });
    return;
  }
  if (!file.uri) return;
  const perform = (action: "openFile" | "shareFile") => {
    const request = action === "openFile"
      ? NativeDownloads.openFile({ uri: file.uri!, mimeType: file.mimeType, fileName: file.fileName })
      : NativeDownloads.shareFile({ uri: file.uri!, mimeType: file.mimeType, title: file.fileName, fileName: file.fileName });
    void request.catch(error => toast.error(error instanceof Error ? error.message : "The downloaded file could not be opened."));
  };
  toast.success(`${label} saved in Downloads: ${file.fileName}`, {
    action: { label: "Open", onClick: () => perform("openFile") },
    cancel: { label: "Share", onClick: () => perform("shareFile") }
  });
}

function filenameFromResponse(response: Response, fallback: string) {
  const disposition = response.headers.get("content-disposition");
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  const plain = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
  const candidate = encoded ? decodeURIComponent(encoded) : plain;
  return candidate?.replace(/[\\/:*?"<>|]/g, "_") || fallback;
}

function showDownloadError(error: unknown) {
  const message = error instanceof Error ? error.message : "The file could not be downloaded.";
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "STORAGE_PERMISSION_DENIED" || message.includes("STORAGE_PERMISSION_DENIED")) {
    toast.error(message, {
      action: {
        label: "Open Settings",
        onClick: () => {
          void NativeDownloads.openAppSettings().catch(settingsError => {
            toast.error(settingsError instanceof Error ? settingsError.message : "Unable to open app settings.");
          });
        }
      }
    });
    return;
  }
  toast.error(message);
}

async function handleWebViewDownload(download: WebViewDownload) {
  const url = new URL(download.url, window.location.href);
  if (!["https:", "blob:", "data:"].includes(url.protocol)) {
    throw new Error("Only HTTPS downloads are allowed.");
  }

  if (url.protocol === "blob:" || url.protocol === "data:") {
    const response = await fetch(url.href, { credentials: "include" });
    if (!response.ok) throw new Error(`The download failed with HTTP ${response.status}.`);
    const blob = await response.blob();
    if (blob.size > 8 * 1024 * 1024) {
      throw new Error("This in-app download is too large to safely pass to Android Downloads.");
    }
    const fileName = filenameFromResponse(response, download.fileName);
    const mimeType = response.headers.get("content-type")?.split(";")[0] || download.mimeType || blob.type || "application/octet-stream";
    const saved = await saveDownload(blob, fileName, mimeType);
    notifyNativeDownload(saved, fileName.toLowerCase().endsWith(".pdf") ? "Stack Card" : "Report");
    return;
  }

  const queued = await NativeDownloads.downloadUrl({
    url: url.href,
    fileName: download.fileName,
    mimeType: download.mimeType || "application/octet-stream"
  });
  notifyNativeDownload({ native: true, ...queued, mimeType: download.mimeType || "application/octet-stream" }, "Report");
}

export function installNativeDownloadHandling() {
  if (!Capacitor.isNativePlatform()) return () => undefined;

  const onNativeDownload = (event: Event) => {
    const download = (event as CustomEvent<WebViewDownload>).detail;
    if (!download?.url || !download.fileName) {
      toast.error("The download link is invalid.");
      return;
    }
    void handleWebViewDownload(download).catch(showDownloadError);
  };
  const onDownloadLinkClick = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest<HTMLAnchorElement>("a[download]");
    if (!anchor || !/^(?:blob:|data:)/i.test(anchor.href)) return;
    event.preventDefault();
    event.stopPropagation();
    void handleWebViewDownload({
      url: anchor.href,
      fileName: anchor.download || "Sikka-Inventory-Download",
      mimeType: anchor.type || "application/octet-stream"
    }).catch(showDownloadError);
  };

  window.addEventListener("sikka-native-download", onNativeDownload);
  document.addEventListener("click", onDownloadLinkClick, true);
  return () => {
    window.removeEventListener("sikka-native-download", onNativeDownload);
    document.removeEventListener("click", onDownloadLinkClick, true);
  };
}
