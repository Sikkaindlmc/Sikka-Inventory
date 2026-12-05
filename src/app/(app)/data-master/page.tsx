import { Suspense } from "react";
import MasterTabs from "@/components/data-master/MasterTabs";
export default function DataMasterPage() {
  return <Suspense fallback={<div className="h-56 animate-pulse rounded-2xl bg-white"/>}><MasterTabs/></Suspense>;
}
