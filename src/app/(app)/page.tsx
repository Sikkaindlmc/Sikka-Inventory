import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDefaultRouteForUser } from "@/lib/permissions";

export default async function AppIndex() {
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") redirect("/login");
    throw error;
  }
  const route = getDefaultRouteForUser(user);
  if (route) redirect(route);
  return null;
}
