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

function friendlyFailure(status: number, statusText = "") {
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission to do that.";
  if (status === 503) {
    const detail = statusText ? ` (${statusText})` : "";
    return `Server returned HTTP 503${detail} without a readable error message.`;
  }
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
    const message = friendlyFailure(response.status, response.statusText);
    throw new ApiRequestError(translateForCurrentLanguage(message), response.status);
  }

  const envelope = payload && typeof payload === "object" && "success" in payload
    ? payload as ApiEnvelope<T>
    : null;
  if (envelope) {
    if (!response.ok || !envelope.success) {
      const message = envelope.message ||
        (envelope.code ? translateForCurrentLanguage(envelope.code) : friendlyFailure(response.status));
      throw new ApiRequestError(translateForCurrentLanguage(message), response.status);
    }
    return envelope.data as T;
  }

  if (!response.ok) {
    const object = payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
    const legacy = typeof object?.message === "string" ? object.message
      : typeof object?.error === "string" ? object.error
      : friendlyFailure(response.status);
    throw new ApiRequestError(translateForCurrentLanguage(legacy), response.status);
  }
  return payload as T;
}
