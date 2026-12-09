import { Suspense } from "react";
import Dashboard from "@/components/dashboard/Dashboard";
import { DashboardLoader } from "@/components/dashboard/DashboardLoader";
import { ensurePageAccess } from "@/lib/pageAccess";

export default async function DashboardPage() {
  if (!await ensurePageAccess("dashboard")) return null;
  return <Suspense fallback={<DashboardLoader/>}><Dashboard/></Suspense>;
}
