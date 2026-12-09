import { Suspense } from "react";
import ReportTabs from "@/components/report/ReportTabs";
import { DashboardLoader } from "@/components/dashboard/DashboardLoader";
import { ensurePageAccess } from "@/lib/pageAccess";

export default async function ReportPage() {
  if (!await ensurePageAccess("reports")) return null;
  return <Suspense fallback={<DashboardLoader/>}><ReportTabs/></Suspense>;
}
