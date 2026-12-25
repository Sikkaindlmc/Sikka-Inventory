"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import StackCardReport from "@/components/report/StackCardReport";
import StockReport from "@/components/report/StockReport";
import Panel from "@/components/common/Panel";
import { useI18n } from "@/i18n";
import { FinancialYearSelector } from "@/components/common/FinancialYearProvider";
export default function ReportTabs() {
  const search = useSearchParams(); const pathname = usePathname(); const router = useRouter();
  const { t } = useI18n();
  const tab = search.get("tab") === "stock-report" ? "stock-report" : "stack-card";
  useEffect(() => { if (!search.has("tab")) router.replace(`${pathname}?tab=stack-card`, { scroll: false }); }, [pathname, router, search]);
  function choose(value: string) { router.replace(`${pathname}?tab=${value}`, { scroll: false }); }
  return <div><div className="flex justify-end"><FinancialYearSelector/></div><Panel className="mb-5"><div className="scrollbar-hide flex gap-1 overflow-x-auto px-3 pt-3 sm:px-5"><button onClick={() => choose("stack-card")} className={`min-h-11 shrink-0 border-b-2 px-4 text-xs font-semibold ${tab === "stack-card" ? "border-forest text-forest" : "border-transparent text-slate-500"}`}>{t("Stack Card")}</button><button onClick={() => choose("stock-report")} className={`min-h-11 shrink-0 border-b-2 px-4 text-xs font-semibold ${tab === "stock-report" ? "border-forest text-forest" : "border-transparent text-slate-500"}`}>{t("Stock Report")}</button></div></Panel>
    {tab === "stack-card" ? <StackCardReport/> : <StockReport/>}
  </div>;
}
