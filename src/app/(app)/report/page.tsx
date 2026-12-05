import { Suspense } from "react";
import ReportTabs from "@/components/report/ReportTabs";
import { DashboardLoader } from "@/components/dashboard/DashboardLoader";
export default function ReportPage() {
  return <Suspense fallback={<DashboardLoader/>}><ReportTabs/></Suspense>;
}
