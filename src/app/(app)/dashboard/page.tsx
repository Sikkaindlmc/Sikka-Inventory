import { Suspense } from "react";
import Dashboard from "@/components/dashboard/Dashboard";
import { DashboardLoader } from "@/components/dashboard/DashboardLoader";
export default function DashboardPage() {
  return <Suspense fallback={<DashboardLoader/>}><Dashboard/></Suspense>;
}
