"use client";
import useSWR from "swr";
import { fetcher } from "@/lib/client";
import { User } from "@/types";
export function useAuth() {
  const { data, error, isLoading, mutate } = useSWR<{ user: User }>("/api/auth/me", fetcher);
  return { user: data?.user, error, isLoading, mutate };
}
