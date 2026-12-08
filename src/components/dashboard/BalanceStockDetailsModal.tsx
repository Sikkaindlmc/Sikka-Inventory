"use client";
import { useEffect } from "react";
import useSWR from "swr";
import { X } from "lucide-react";
import { fetcher, fmt } from "@/lib/client";
import EmptyState from "@/components/common/EmptyState";
import Loader from "@/components/common/Loader";
import { useI18n } from "@/i18n";

type StockDetail = {
  plant: { plantCode: string; companyName: string } | null;
  rows: { plantCode: string; binNo: string; materialName: string; categoryId: string | null; category: string; balanceQty: number; qtyType: string; weightMT: number }[];
  totals: { balanceQty: number; weightMT: number };
};

function categoryBadgeClass(category: string) {
  const key = category.trim().toLocaleLowerCase("en-US").replace(/\s+stock$/, "");
  if (key === "good") return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (key === "damage") return "bg-amber-50 text-amber-700 ring-amber-200";
  if (key === "rejection") return "bg-red-50 text-red-700 ring-red-200";
  return "bg-slate-100 text-slate-600 ring-slate-200";
}

export default function BalanceStockDetailsModal({ plantCode, date, onClose }: { plantCode: string; date: string; onClose: () => void }) {
  const { t } = useI18n();
  const key = plantCode
    ? `/api/dashboard/stock-detail?plantCode=${encodeURIComponent(plantCode)}&date=${encodeURIComponent(date)}&timezoneOffset=${new Date().getTimezoneOffset()}`
    : null;
  const { data, error, isLoading } = useSWR<StockDetail>(key, fetcher);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const dateLabel = date.split("-").reverse().join("/");
  return <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-[#10231b]/50 p-0 sm:p-5" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="balance-stock-title" className="flex h-[100dvh] w-full flex-col overflow-hidden bg-white sm:h-auto sm:max-h-[90vh] sm:max-w-5xl sm:rounded-2xl sm:shadow-2xl">
      <header className="flex shrink-0 items-start justify-between border-b border-line px-4 py-4 sm:px-6">
        <div>
          <h2 id="balance-stock-title" className="text-base font-semibold">{t("Stock Details – {plant}", { plant: plantCode })}</h2>
          <p className="mt-1 text-xs text-slate-500">{data?.plant ? `${data.plant.companyName} · ${data.plant.plantCode}` : plantCode || t("Select a plant")} · {dateLabel}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={t("Close")} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"><X size={19}/></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {error ? <div role="alert" className="text-sm text-red-600">{error.message}</div>
          : isLoading ? <div className="space-y-3"><div className="h-10 animate-pulse rounded-xl bg-slate-100"/><div className="h-48 animate-pulse rounded-xl bg-slate-100"/></div>
            : !plantCode ? <EmptyState title="Please select a plant" note="Choose a plant to view its balance details."/>
              : !data?.rows.length ? <EmptyState title="No stock available" note="There are no positive balances for this plant on the selected date."/>
                : <>
                  <div className="hidden overflow-x-auto rounded-xl border border-line md:block">
                    <table className="w-full min-w-[980px] table-fixed text-left text-xs">
                      <thead className="sticky top-0 z-[2] bg-[#f7f9f7] text-[10px] uppercase tracking-wide text-slate-500"><tr>
                        <th className="w-[11%] px-3 py-3">{t("Plant Code")}</th><th className="w-[12%] px-3 py-3">{t("BIN No.")}</th><th className="w-[27%] px-3 py-3">{t("Material Name")}</th>
                        <th className="w-[18%] px-3 py-3">{t("Category")}</th><th className="w-[16%] px-3 py-3 text-right">{t("Balance Qty")}</th><th className="w-[16%] px-3 py-3 text-right">{t("Weight MT")}</th>
                      </tr></thead>
                      <tbody className="divide-y divide-line">{data.rows.map((row, index) => <tr key={`${row.binNo}-${row.materialName}-${row.categoryId || row.category}-${index}`} className="h-14 hover:bg-slate-50/70">
                        <td className="px-3 py-3 font-semibold">{row.plantCode}</td><td className="px-3 py-3">{row.binNo}</td><td className="truncate px-3 py-3" title={row.materialName}>{row.materialName}</td>
                        <td className="px-3 py-3"><span className={`inline-flex max-w-full truncate rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${categoryBadgeClass(row.category)}`} title={row.category}>{row.category}</span></td>
                        <td className="px-3 py-3 text-right font-semibold">{fmt(row.balanceQty)} <span className="text-[10px] font-normal text-slate-400">{row.qtyType}</span></td><td className="px-3 py-3 text-right">{row.weightMT.toFixed(3)}</td>
                      </tr>)}</tbody>
                      <tfoot className="sticky bottom-0 z-[1] bg-[#f7f9f7] font-bold"><tr>
                        <td className="px-3 py-3" colSpan={4}>{t("TOTAL")}</td><td className="px-3 py-3 text-right">{fmt(data.totals.balanceQty)}</td><td className="px-3 py-3 text-right">{data.totals.weightMT.toFixed(3)} MT</td>
                      </tr></tfoot>
                    </table>
                  </div>
                  <div className="space-y-3 md:hidden">
                    {data.rows.map((row, index) => <article key={`${row.binNo}-${row.materialName}-${row.categoryId || row.category}-${index}`} className="rounded-xl border border-line p-3">
                      <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase text-forest">{row.plantCode} · BIN {row.binNo}</p><p className="mt-1 text-sm font-semibold">{row.materialName}</p></div></div>
                      <div className="mt-3"><p className="text-[10px] text-slate-500">{t("Category")}</p><span className={`mt-1 inline-flex max-w-full truncate rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${categoryBadgeClass(row.category)}`}>{row.category}</span></div>
                      <div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-[10px] text-slate-500">{t("Balance Qty")}</p><p className="mt-1 text-xs font-semibold">{fmt(row.balanceQty)} {row.qtyType}</p></div><div><p className="text-[10px] text-slate-500">{t("Weight MT")}</p><p className="mt-1 text-xs font-semibold">{row.weightMT.toFixed(3)} MT</p></div></div>
                    </article>)}
                    <div className="grid grid-cols-2 gap-3 rounded-xl bg-canvas p-3 text-xs font-bold"><span>{t("Total Balance")}</span><span className="text-right">{fmt(data.totals.balanceQty)}</span><span>{t("Total Weight")}</span><span className="text-right">{data.totals.weightMT.toFixed(3)} MT</span></div>
                  </div>
                </>}
      </div>
    </section>
  </div>;
}
