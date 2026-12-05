"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { DashboardRow } from "@/types";
import { fetcher, fmt } from "@/lib/client";
import { createExcelWorkbook } from "@/lib/excel";
import { notifyNativeDownload, saveDownload } from "@/lib/nativeDownloads";
import Panel from "@/components/common/Panel";
import EmptyState from "@/components/common/EmptyState";
import Loader from "@/components/common/Loader";
import BinDetailPopup from "@/components/dashboard/BinDetailPopup";
import ResponsiveCard from "@/components/common/ResponsiveCard";
import { useI18n } from "@/i18n";

type DashboardPage = {
  rows: DashboardRow[];
  pages: number;
};

export default function StockTable({
  rows, date, plantCode, loading, error, page, pages, totalRows, onPage
}: {
  rows: DashboardRow[];
  date: string;
  plantCode: string;
  loading: boolean;
  error?: Error;
  page: number;
  pages: number;
  totalRows: number;
  onPage: (page: number) => void;
}) {
  const [detail, setDetail] = useState<{ row: DashboardRow; category: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const { t } = useI18n();
  const cell = (row: DashboardRow, name: string, value: number) => <button onClick={() => setDetail({ row, category: name })} className="min-h-10 rounded-lg px-2 text-right font-semibold text-forest underline decoration-forest/20 underline-offset-4 hover:bg-mint" aria-label={t("View {category} stock details", { category: t(name) })}>{fmt(value)} <span className="text-[10px] font-normal text-slate-400">{row.qtyType}</span></button>;

  async function exportReport() {
    if (exporting || totalRows === 0) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({
        date,
        timezoneOffset: String(new Date().getTimezoneOffset()),
        page: "1",
        limit: "100"
      });
      if (plantCode) params.set("plantCode", plantCode);
      const firstPage = await fetcher<DashboardPage>(`/api/dashboard?${params.toString()}`);
      const allRows = [...firstPage.rows];
      for (let currentPage = 2; currentPage <= firstPage.pages; currentPage += 1) {
        params.set("page", String(currentPage));
        const nextPage = await fetcher<DashboardPage>(`/api/dashboard?${params.toString()}`);
        allRows.push(...nextPage.rows);
      }

      const spreadsheetRows: (string | number)[][] = [
        ["PLANT", "Product Code", "Product Name", "Good Stock", "Damage", "Total Stock", "Weight MT"],
        ...allRows.map(row => [
          row.plantCode,
          row.materialCode,
          row.materialName,
          row.good,
          row.damage,
          row.good + row.damage,
          Number(row.weightMT.toFixed(3))
        ])
      ];
      const file = await saveDownload(
        createExcelWorkbook(spreadsheetRows),
        `sikka-stock-report-${date}.xls`,
        "application/vnd.ms-excel"
      );
      notifyNativeDownload(file, t("Stock Report"));
    } catch (exportError) {
      toast.error(exportError instanceof Error ? exportError.message : t("Could not export the Stock Report."));
    } finally {
      setExporting(false);
    }
  }

  return <Panel>
    <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div><h2 className="text-sm font-semibold">{t("Stock Report")}</h2><p className="mt-1 text-xs text-slate-500">{totalRows} {t("products")}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void exportReport()} disabled={loading || exporting || totalRows === 0}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-line bg-white px-3 text-[10px] font-semibold text-forest hover:bg-mint disabled:cursor-not-allowed disabled:opacity-50">
          <FileSpreadsheet size={14} aria-hidden="true"/>{exporting ? t("Exporting…") : t("Export to Excel")}
        </button>
        <span className="rounded-full bg-mint px-2.5 py-1 text-[10px] font-semibold text-forest">{t("AS OF")} {date.split("-").reverse().join("/")}</span>
      </div>
    </div>
    {error ? <div className="p-5 text-sm text-red-600">{t("Could not load stock:")} {error.message}</div> : loading ? <Loader/> : rows.length === 0 ? <EmptyState title="No stock available for the selected plant and date" note="No materials have a positive balance on this date."/> : <>
      <div className="hidden max-h-[65vh] overflow-auto md:block">
        <table className="w-full min-w-[980px] table-fixed border-separate border-spacing-0 text-left text-xs">
          <colgroup><col className="w-[8%]"/><col className="w-[13%]"/><col className="w-[23%]"/><col className="w-[13%]"/><col className="w-[12%]"/><col className="w-[16%]"/><col className="w-[15%]"/></colgroup>
          <thead className="sticky top-0 z-[2] bg-[#f7f9f7] text-[10px] uppercase tracking-wide text-slate-500"><tr>
            <th className="border-b border-line bg-[#f7f9f7] px-4 py-3">{t("Plant")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3">{t("Product Code")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3">{t("Product Name")}</th>
            <th className="border-b border-line bg-[#f7f9f7] px-3 py-3 text-right">{t("Good Stock")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3 text-right">{t("Damage")}</th><th className="border-b border-line bg-[#f7f9f7] px-3 py-3 text-right">{t("Total Stock")}</th><th className="border-b border-line bg-[#f7f9f7] px-4 py-3 text-right">{t("Weight MT")}</th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={`${row.plantCode}-${row.materialCode}`} className="h-14 hover:bg-slate-50/70">
            <td className="border-b border-line px-4 py-2 font-semibold">{row.plantCode}</td><td className="border-b border-line px-3 py-2 font-mono text-slate-600">{row.materialCode}</td><td className="truncate border-b border-line px-3 py-2 font-medium" title={row.materialName}>{row.materialName}</td>
            <td className="border-b border-line px-2 py-2 text-right">{cell(row, "Good", row.good)}</td><td className="border-b border-line px-2 py-2 text-right">{cell(row, "Damage", row.damage)}</td>
            <td className="border-b border-line px-4 py-2 text-right font-bold">{fmt(row.good + row.damage)} <span className="text-[10px] font-normal text-slate-400">{row.qtyType}</span></td>
            <td className="border-b border-line px-4 py-2 text-right font-semibold tabular-nums">{row.weightMT.toFixed(3)} MT</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="divide-y divide-line md:hidden">{rows.map(row => <ResponsiveCard key={`${row.plantCode}-${row.materialCode}`}>
        <div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wide text-forest">{row.plantCode} · {row.materialCode}</p><h3 className="mt-1 font-semibold">{row.materialName}</h3></div><span className="rounded-lg bg-canvas px-2 py-1 text-right text-xs font-bold">{fmt(row.good + row.damage)}<small className="ml-1 font-normal text-slate-400">{row.qtyType}</small></span></div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {(["Good", "Damage"] as const).map((label, index) => <div key={label} className="rounded-xl bg-canvas/80 p-2"><p className="text-[10px] text-slate-500">{t(label === "Good" ? "Good Stock" : "Damage")}</p><div className="mt-0.5">{cell(row, label, index === 0 ? row.good : row.damage)}</div></div>)}
          <div className="rounded-xl bg-canvas/80 p-2"><p className="text-[10px] text-slate-500">{t("Total Stock")}</p><p className="mt-1 text-xs font-semibold">{fmt(row.good + row.damage)} {row.qtyType}</p></div>
          <div className="rounded-xl bg-canvas/80 p-2"><p className="text-[10px] text-slate-500">{t("Weight MT")}</p><p className="mt-1 text-xs font-semibold tabular-nums">{row.weightMT.toFixed(3)} MT</p></div>
        </div>
      </ResponsiveCard>)}</div>
    </>}
    {pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => onPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= pages} onClick={() => onPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
    {detail && <BinDetailPopup row={detail.row} category={detail.category} date={date} onClose={() => setDetail(null)}/>}
  </Panel>;
}
