import { translateForCurrentLanguage } from "@/i18n";

type ApiEnvelope<T> = { success: boolean; message: string; data: T | null; code?: string };

export class ApiRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function isUnauthorizedError(error: unknown): error is ApiRequestError {
  return error instanceof ApiRequestError && error.status === 401;
}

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
    response = await fetch(url, { ...init, credentials: init?.credentials ?? "include" });
  } catch {
    throw new ApiRequestError(translateForCurrentLanguage("Server not reachable. Please check your connection and try again."));
  }

  let payload: unknown;
  try {
    const text = await response.text();
    payload = text ? JSON.parse(text) : null;
  } catch {
    const message = friendlyFailure(response.status);
    throw new ApiRequestError(translateForCurrentLanguage(message), response.status);
  }

  const envelope = payload && typeof payload === "object" && "success" in payload
    ? payload as ApiEnvelope<T>
    : null;
  if (envelope) {
    if (!response.ok || !envelope.success) {
      const translatedMessage = translateForCurrentLanguage(envelope.message);
      if (translatedMessage !== envelope.message) throw new ApiRequestError(translatedMessage, response.status);
      const translated = envelope.code ? translateForCurrentLanguage(envelope.code) : "";
      throw new ApiRequestError(translated && translated !== envelope.code
        ? translated
        : envelope.message || friendlyFailure(response.status), response.status);
    }
    return envelope.data as T;
  }

  if (!response.ok) {
    const legacy = payload && typeof payload === "object" && "error" in payload
      ? String(payload.error)
      : friendlyFailure(response.status);
    throw new ApiRequestError(translateForCurrentLanguage(legacy), response.status);
  }
  return payload as T;
}
