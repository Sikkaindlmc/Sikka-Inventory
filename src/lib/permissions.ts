import type { SessionUser } from "@/lib/session";
export type CategoryMasterPermission = "view" | "add" | "edit" | "delete";
type PageAccessUser = Pick<SessionUser, "role" | "accessPages" | "categoryPermissions">;

export function hasPageAccess(user: PageAccessUser, page: string) {
  if (user.role === "admin" || user.accessPages.includes(page)) return true;
  return page === "masters" && hasAnyCategoryMasterPermission(user);
}

const defaultPageRoutes = [
  { page: "dashboard", route: "/dashboard" },
  { page: "inventory", route: "/inventory" },
  { page: "reports", route: "/report" },
  { page: "masters", route: "/data-master" },
  { page: "users", route: "/user-management" }
] as const;

export function getDefaultRouteForUser(user: PageAccessUser) {
  return defaultPageRoutes.find(({ page }) => hasPageAccess(user, page))?.route ?? null;
}

export function hasCategoryMasterPermission(user: SessionUser, permission: CategoryMasterPermission) {
  return user.role === "admin" || Boolean(user.categoryPermissions?.includes(permission));
}

export function hasAnyCategoryMasterPermission(user: PageAccessUser) {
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
