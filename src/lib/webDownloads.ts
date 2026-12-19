"use client";

import { toast } from "sonner";

type SavedDownload = {
  openUrl?: string;
  shared?: boolean;
  fileName: string;
  mimeType: string;
};

declare global {
  interface Window {
    SikkaNative?: {
      download: (payload: string) => void;
      notify: (payload: string) => void;
      onAuthenticated: () => void;
    };
  }
}

export function notifyNative(type: "downloads" | "transactions", title: string, body: string) {
  window.SikkaNative?.notify(JSON.stringify({ type, title, body }));
}

export function notifyNativeAuthenticated() {
  window.SikkaNative?.onAuthenticated();
}

export function printCurrentPage(_title: string) {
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

export async function saveDownload(blob: Blob, fileName: string, mimeType: string): Promise<SavedDownload> {
  if (usesWebShareForFiles()) {
    const file = new File([blob], fileName, { type: mimeType });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return { shared: true, fileName, mimeType };
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return { shared: true, fileName, mimeType };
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
  return { fileName, mimeType, openUrl: url };
}

function downloadTarget(url: string) {
  const target = new URL(url, window.location.href);
  if (target.origin !== window.location.origin) {
    throw new Error("Downloads must come from this site.");
  }
  return target;
}

export async function fetchDownloadBlob(url: string, mimeType: string) {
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

  if (window.SikkaNative) {
    const blob = await fetchDownloadBlob(target.href, mimeType);
    if (!blob.size) throw new Error("The generated file is empty.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.subarray(offset, offset + chunkSize);
      binary += String.fromCharCode.apply(null, Array.from(chunk));
    }
    window.SikkaNative.download(JSON.stringify({
      base64: btoa(binary),
      fileName,
      mimeType
    }));
    toast.message(`PDF download started: ${fileName}`);
    return {};
  }

  const blob = await fetchDownloadBlob(target.href, mimeType);
  await saveDownload(blob, fileName, mimeType);
  toast.message(`PDF download started: ${fileName}`);
  return {};
}

export function notifyDownload(file: SavedDownload, label: string) {
  if (file.shared) return;
  toast.success(`${label} saved in Downloads: ${file.fileName}`, {
    action: file.openUrl
      ? { label: "Open", onClick: () => window.open(file.openUrl, "_blank", "noopener,noreferrer") }
      : undefined
  });
}
