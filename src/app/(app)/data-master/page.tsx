import { Suspense } from "react";
import MasterTabs from "@/components/data-master/MasterTabs";
import { ensurePageAccess } from "@/lib/pageAccess";

export default async function DataMasterPage() {
  if (!await ensurePageAccess("masters")) return null;
  return <Suspense fallback={<div className="h-56 animate-pulse rounded-2xl bg-white"/>}><MasterTabs/></Suspense>;
}
