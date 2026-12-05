"use client";
import useSWR from "swr";
import { fetcher } from "@/lib/client";
import { StockOptions } from "@/types";
export function useStockOptions(purpose: "inventory" | "reports" = "inventory") {
  const key = purpose === "reports" ? "/api/inventory/options?purpose=reports" : "/api/inventory/options";
  return useSWR<StockOptions>(key, fetcher);
}
