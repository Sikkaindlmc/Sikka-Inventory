import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDefaultRouteForUser, hasPageAccess } from "@/lib/permissions";
import type { SessionUser } from "@/lib/session";

export async function ensurePageAccess(page: string) {
  let user: SessionUser;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") redirect("/login");
    throw error;
  }

  if (hasPageAccess(user, page)) return true;
  const defaultRoute = getDefaultRouteForUser(user);
  if (defaultRoute) redirect(defaultRoute);
  return false;
}
