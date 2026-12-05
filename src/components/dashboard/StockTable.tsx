"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DashboardRow } from "@/types";
import { fmt } from "@/lib/client";
import Panel from "@/components/common/Panel";
import EmptyState from "@/components/common/EmptyState";
import Loader from "@/components/common/Loader";
import BinDetailPopup from "@/components/dashboard/BinDetailPopup";
import ResponsiveCard from "@/components/common/ResponsiveCard";
import { useI18n } from "@/i18n";
export default function StockTable({ rows, date, loading, error, page, pages, totalRows, onPage }: { rows: DashboardRow[]; date: string; loading: boolean; error?: Error; page: number; pages: number; totalRows: number; onPage: (page: number) => void }) {
  const [detail, setDetail] = useState<{ row: DashboardRow; category: string } | null>(null);
  const { t } = useI18n();
  const cell = (row: DashboardRow, name: string, value: number) => <button onClick={() => setDetail({ row, category: name })} className="min-h-10 rounded-lg px-2 text-right font-semibold text-forest underline decoration-forest/20 underline-offset-4 hover:bg-mint" aria-label={t("View {category} stock details", { category: t(name) })}>{fmt(value)} <span className="text-[10px] font-normal text-slate-400">{row.qtyType}</span></button>;
  return <Panel>
    <div className="flex items-center justify-between border-b border-line px-4 py-4 sm:px-5"><div><h2 className="text-sm font-semibold">{t("Material stock")}</h2><p className="mt-1 text-xs text-slate-500">{totalRows} {t("materials")}</p></div><span className="rounded-full bg-mint px-2.5 py-1 text-[10px] font-semibold text-forest">{t("AS OF")} {date.split("-").reverse().join("/")}</span></div>
    {error ? <div className="p-5 text-sm text-red-600">{t("Could not load stock:")} {error.message}</div> : loading ? <Loader/> : rows.length === 0 ? <EmptyState title="No stock available for the selected plant and date" note="No materials have a positive balance on this date."/> : <>
      <div className="hidden max-h-[65vh] overflow-auto md:block">
        <table className="w-full min-w-[900px] table-fixed border-separate border-spacing-0 text-left text-xs">
          <colgroup><col className="w-[10%]"/><col className="w-[13%]"/><col className="w-[25%]"/><col className="w-[13%]"/><col className="w-[13%]"/><col className="w-[13%]"/><col className="w-[13%]"/></colgroup>
          <thead className="sticky top-0 z-[2] bg-[#f7f9f7] text-[10px] uppercase tracking-wide text-slate-500"><tr>
            <th className="border-b border-line bg-[#f7f9f7] px-4 py-3">{t("Plant")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3">{t("Material Code")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3">{t("Material Name")}</th>
            <th className="border-b border-line bg-[#f7f9f7] px-3 py-3 text-right">{t("Good Stock")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3 text-right">{t("Damage Stock")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3 text-right">{t("Rejection Stock")}</th><th className="border-b border-line bg-[#f7f9f7] px-4 py-3 text-right">{t("Total")}</th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={`${row.plantCode}-${row.materialId}`} className="h-14 hover:bg-slate-50/70">
            <td className="border-b border-line px-4 py-2 font-semibold">{row.plantCode}</td><td className="border-b border-line px-3 py-2 font-mono text-slate-600">{row.materialCode}</td><td className="truncate border-b border-line px-3 py-2 font-medium" title={row.materialName}>{row.materialName}</td>
            <td className="border-b border-line px-2 py-2 text-right">{cell(row, "Good", row.good)}</td><td className="border-b border-line px-2 py-2 text-right">{cell(row, "Damage", row.damage)}</td><td className="border-b border-line px-2 py-2 text-right">{cell(row, "Rejection", row.rejection)}</td>
            <td className="border-b border-line px-4 py-2 text-right font-bold">{fmt(row.total)} <span className="text-[10px] font-normal text-slate-400">{row.qtyType}</span></td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="divide-y divide-line md:hidden">{rows.map(row => <ResponsiveCard key={`${row.plantCode}-${row.materialId}`}><div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wide text-forest">{row.plantCode} · {row.materialCode}</p><h3 className="mt-1 font-semibold">{row.materialName}</h3></div><span className="rounded-lg bg-canvas px-2 py-1 text-right text-xs font-bold">{fmt(row.total)}<small className="ml-1 font-normal text-slate-400">{row.qtyType}</small></span></div><div className="mt-3 grid grid-cols-3 gap-2">{[["Good", row.good], ["Damage", row.damage], ["Rejection", row.rejection]].map(([label, amount]) => <div key={String(label)} className="rounded-xl bg-canvas/80 p-2"><p className="text-[10px] text-slate-500">{t(String(label))}</p><div className="mt-0.5">{cell(row, String(label), Number(amount))}</div></div>)}</div></ResponsiveCard>)}</div>
    </>}
    {pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => onPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= pages} onClick={() => onPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
    {detail && <BinDetailPopup row={detail.row} category={detail.category} date={date} onClose={() => setDetail(null)}/>}
  </Panel>;
}
