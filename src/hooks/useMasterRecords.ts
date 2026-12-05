"use client";
import { useState } from "react";
import useSWR from "swr";
import { fetcher } from "@/lib/client";
import { MasterKind, MasterItem } from "@/types";
export function useMasterRecords(kind: MasterKind) {
  const [page, setPage] = useState(1);
  const endpoint = kind === "plants" ? "/api/plants" : kind === "materials" ? "/api/materials" : kind === "bin-ranges" ? "/api/bins" : kind === "qty-types" ? "/api/qty-types" : "/api/category-master";
  const result = useSWR<{ items: MasterItem[]; pages: number; total: number }>(`${endpoint}?limit=50&page=${page}`, fetcher);
  return { ...result, items: result.data?.items || [], page, pages: result.data?.pages || 1, total: result.data?.total || 0, setPage };
}
