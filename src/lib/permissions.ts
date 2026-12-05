import type { SessionUser } from "@/lib/auth";
export type CategoryMasterPermission = "view" | "add" | "edit" | "delete";

export function hasPageAccess(user: SessionUser, page: string) {
  return user.role === "admin" || user.accessPages.includes(page);
}

export function hasCategoryMasterPermission(user: SessionUser, permission: CategoryMasterPermission) {
  return user.role === "admin" || Boolean(user.categoryPermissions?.includes(permission));
}

export function hasAnyCategoryMasterPermission(user: SessionUser) {
  return user.role === "admin" || Boolean(user.categoryPermissions?.length);
}

export function hasPlantAccess(user: SessionUser, plantCode: string) {
  return user.role === "admin" || user.accessPlants.includes(plantCode);
}
export function plantFilter(user: SessionUser, plantCode?: string) {
  if (plantCode && !hasPlantAccess(user, plantCode)) throw new Error("FORBIDDEN");
  if (user.role === "admin") return plantCode ? { plantCode } : {};
  return { plantCode: plantCode || { $in: user.accessPlants } };
}
