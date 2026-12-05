"use client";
import useSWR from "swr";
import { fetcher } from "@/lib/client";
import { isUnauthorizedError } from "@/lib/apiClient";
import { User } from "@/types";
export function useAuth() {
  const { data, error, isLoading, mutate } = useSWR<{ user: User }>("/api/auth/me", fetcher, {
    shouldRetryOnError: error => !isUnauthorizedError(error)
  });
  return { user: data?.user, error, isLoading, mutate, isUnauthorized: isUnauthorizedError(error) };
}
