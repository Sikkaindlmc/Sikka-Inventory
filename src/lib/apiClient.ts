import { translateForCurrentLanguage } from "@/i18n";

type ApiEnvelope<T> = { success: boolean; message: string; data: T | null; code?: string };

function friendlyFailure(status: number) {
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission to do that.";
  if (status === 503) return "Server not reachable. Please try again later.";
  if (status >= 500) return "Server error. Please try again.";
  return "Please check your information and try again.";
}

export async function apiRequest<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error(translateForCurrentLanguage("Server not reachable. Please check your connection and try again."));
  }

  let payload: unknown;
  try {
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    const message = friendlyFailure(response.status);
    throw new Error(translateForCurrentLanguage(message));
  }

  const envelope = payload && typeof payload === "object" && "success" in payload
    ? payload as ApiEnvelope<T>
    : null;
  if (envelope) {
    if (!response.ok || !envelope.success) {
      const translatedMessage = translateForCurrentLanguage(envelope.message);
      if (translatedMessage !== envelope.message) throw new Error(translatedMessage);
      const translated = envelope.code ? translateForCurrentLanguage(envelope.code) : "";
      throw new Error(translated && translated !== envelope.code
        ? translated
        : envelope.message || friendlyFailure(response.status));
    }
    return envelope.data as T;
  }

  if (!response.ok) {
    const legacy = payload && typeof payload === "object" && "error" in payload
      ? String(payload.error)
      : friendlyFailure(response.status);
    throw new Error(translateForCurrentLanguage(legacy));
  }
  return payload as T;
}
