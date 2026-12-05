"use client";
import { useAuth } from "@/hooks/useAuth";
import { useStockOptions } from "@/hooks/useStock";
export function usePlantAccess(purpose: "inventory" | "reports" = "inventory") {
  const { user } = useAuth();
  const { data: options, ...query } = useStockOptions(purpose);
  const defaultPlantCode = user?.role !== "admin" && user?.accessPlants.length === 1 ? user.accessPlants[0] : options?.plants.length === 1 ? options.plants[0].plantCode : "";
  return { ...query, user, options, plants: options?.plants || [], defaultPlantCode };
}
