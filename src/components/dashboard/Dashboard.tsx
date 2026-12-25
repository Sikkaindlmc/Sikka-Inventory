"use client";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { DashboardPlantTotal, DashboardRow, Plant } from "@/types";
import { fetcher, fmt, today } from "@/lib/client";
import { useAuth } from "@/hooks/useAuth";
import { Boxes } from "lucide-react";
import PageTitle from "@/components/common/PageTitle";
import DashboardFilters from "@/components/dashboard/DashboardFilters";
import StockTable from "@/components/dashboard/StockTable";
import BalanceStockDetailsModal from "@/components/dashboard/BalanceStockDetailsModal";
import { useI18n } from "@/i18n";
import { FinancialYearSelector, useFinancialYear } from "@/components/common/FinancialYearProvider";
type DashboardData = { rows: DashboardRow[]; plants: Plant[]; plantTotals: DashboardPlantTotal[]; page: number; pages: number; totalRows: number };
export default function Dashboard() {
  const { user } = useAuth();
  const { t } = useI18n();
  const { selected: financialYear } = useFinancialYear();
  useEffect(() => {
    const now = new Date();
    const year = Number(financialYear.slice(0, 4));
    const start = new Date(year, 3, 1);
    const end = new Date(year + 1, 3, 1);
    if (now < start || now >= end) {
      const local = new Date(start.getTime() - start.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      setDate(local);
    } else {
      setDate(today());
    }
  }, [financialYear]);
  const [plantCode, setPlantCode] = useState("");
  const [date, setDate] = useState(today());
  const [page, setPage] = useState(1);
  const [detailPlantCode, setDetailPlantCode] = useState("");
  const key = `/api/dashboard?financialYear=${encodeURIComponent(financialYear)}&date=${date}&timezoneOffset=${new Date().getTimezoneOffset()}&page=${page}&limit=30${plantCode ? `&plantCode=${encodeURIComponent(plantCode)}` : ""}`;
  const { data, error, isLoading } = useSWR<DashboardData>(key, fetcher);
  if (!user) return <div className="h-64 animate-pulse rounded-2xl bg-white"/>;
  const rows = data?.rows || [];
  const dateLabel = date.split("-").reverse().join("/");
  const widgetClass = "group flex h-full min-h-[270px] w-full flex-col rounded-2xl border border-line bg-white p-4 text-left shadow-card transition hover:-translate-y-0.5 hover:border-forest/30 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest sm:p-5";
  return <>
    <PageTitle eyebrow="Warehouse overview" title="Dashboard" description="Stock position as of the selected date." action={<FinancialYearSelector/>}/>
    <DashboardFilters plants={data?.plants || []} plantCode={plantCode} date={date} allPlants onPlantChange={value => { setPlantCode(value); setPage(1); }} onDateChange={value => { setDate(value); setPage(1); }}/>
    {error && <p role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">Could not load dashboard stock: {error.message}</p>}
    <div className="mb-5 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
      {isLoading && !data ? Array.from({ length: 2 }, (_, index) => <WidgetSkeleton key={index}/>) :
        (data?.plantTotals || []).map(plant => <button key={plant.plantCode} type="button" onClick={() => setDetailPlantCode(plant.plantCode)} className={widgetClass}>
          <span className="flex w-full items-start justify-between gap-3">
            <span><span className="block text-lg font-bold tracking-tight text-ink">{plant.plantCode}</span><span className="mt-0.5 block text-[11px] font-medium text-slate-500">{plant.plantName}</span></span>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-mint text-forest transition group-hover:bg-forest group-hover:text-white"><Boxes size={20} strokeWidth={1.8}/></span>
          </span>
          <span className="mt-5 grid w-full grid-cols-2 gap-3">
            <span><span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">{t("Balance Qty")}</span><span className="mt-1 block text-xl font-semibold tabular-nums text-ink">{fmt(plant.balanceQty)}</span></span>
            <span><span className="block text-[10px] font-medium uppercase tracking-wide text-slate-500">{t("Weight (MT)")}</span><span className="mt-1 block text-xl font-semibold tabular-nums text-forest">{plant.weightMT.toFixed(3)} MT</span></span>
          </span>
          <span className="mt-4 w-full border-t border-line pt-3">
            <span className="block text-[9px] font-semibold uppercase tracking-[.12em] text-slate-400">{t("Category wise")}</span>
            {plant.categoryCount === 0 && <span className="mt-2 block text-[10px] text-slate-400">{t("No category added")}</span>}
            <span className="mt-2 block w-full space-y-1">
              {plant.categories.map(category => <span key={category.categoryName} className={`flex items-center justify-between gap-3 text-[11px] ${category.quantity === 0 ? "text-slate-400" : "text-slate-600"}`}>
                <span className="flex min-w-0 items-center gap-2"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${categoryDot(category.categoryName)} ${category.quantity === 0 ? "opacity-50" : ""}`}/><span className="truncate">{category.categoryName}</span></span>
                <span className={`shrink-0 text-right tabular-nums ${category.quantity === 0 ? "text-slate-400" : "font-semibold text-ink"}`}>
                  <span className="block">{fmt(category.quantity)} <span className="text-[9px] font-normal text-slate-400">{category.unit}</span></span>
                  <span className="block text-[9px] font-normal text-slate-400">{category.weightMT.toFixed(3)} MT</span>
                </span>
              </span>)}
            </span>
          </span>
          <span className="mt-auto block pt-4 text-[10px] text-slate-400">As of {dateLabel}</span>
        </button>)}
      {!isLoading && !error && data && !data.plantTotals.length && <p className="text-sm text-slate-500">{t("No active plants available.")}</p>}
    </div>
    <StockTable rows={rows} date={date} plantCode={plantCode} loading={isLoading} error={error} page={page} pages={data?.pages || 1} totalRows={data?.totalRows || 0} onPage={setPage}/>
    {detailPlantCode && <BalanceStockDetailsModal plantCode={detailPlantCode} date={date} onClose={() => setDetailPlantCode("")}/>}
  </>;
}

function categoryDot(categoryName: string) {
  const key = categoryName.trim().toLocaleLowerCase("en-US").replace(/\s+stock$/, "");
  if (key === "good") return "bg-emerald-500";
  if (key === "damage") return "bg-amber-500";
  if (key === "rejection") return "bg-red-500";
  return "bg-slate-400";
}

function WidgetSkeleton() {
  return <div className="flex min-h-[270px] animate-pulse flex-col rounded-2xl border border-line bg-white p-4 shadow-card sm:p-5" aria-hidden="true">
    <div className="flex items-start justify-between"><div className="space-y-2"><div className="h-5 w-14 rounded bg-slate-100"/><div className="h-3 w-36 rounded bg-slate-100"/></div><div className="h-10 w-10 rounded-xl bg-slate-100"/></div>
    <div className="mt-5 grid grid-cols-2 gap-3"><div className="space-y-2"><div className="h-3 w-16 rounded bg-slate-100"/><div className="h-6 w-20 rounded bg-slate-100"/></div><div className="space-y-2"><div className="h-3 w-16 rounded bg-slate-100"/><div className="h-6 w-24 rounded bg-slate-100"/></div></div>
    <div className="mt-4 border-t border-line pt-3"><div className="h-3 w-20 rounded bg-slate-100"/><div className="mt-3 space-y-2">{[0, 1, 2].map(row => <div key={row} className="flex justify-between"><div className="h-3 w-20 rounded bg-slate-100"/><div className="h-3 w-12 rounded bg-slate-100"/></div>)}</div></div>
    <div className="mt-auto pt-4"><div className="h-3 w-24 rounded bg-slate-100"/></div>
  </div>;
}
