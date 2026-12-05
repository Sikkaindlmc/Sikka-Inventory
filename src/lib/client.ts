import { apiRequest } from "@/lib/apiClient";

export const fetcher = <T = unknown>(url: string): Promise<T> => apiRequest<T>(url);

type ApiResult = { message?: string; [key: string]: unknown };

export async function api(url: string, method: string, body?: unknown): Promise<ApiResult> {
  return apiRequest<ApiResult>(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
}

export const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
export const fmt = (value: number) => Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
export const dateTime = (value?: string) => value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
