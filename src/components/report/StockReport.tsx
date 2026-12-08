"use client";
import useSWR from "swr";
import { useEffect, useState } from "react";
import { FileSpreadsheet, Printer, Search } from "lucide-react";
import { fetcher, fmt, today } from "@/lib/client";
import { enumerateBinRanges } from "@/lib/binCode";
import { usePlantAccess } from "@/hooks/usePlantAccess";
import { BinRange, Material, Plant, StockReportData } from "@/types";
import PageTitle from "@/components/common/PageTitle";
import Panel from "@/components/common/Panel";
import Field, { selectClass, inputClass } from "@/components/common/Field";
import PlantSelect from "@/components/common/PlantSelect";
import Loader from "@/components/common/Loader";
import EmptyState from "@/components/common/EmptyState";
import { isMaterialAssignedToPlant } from "@/lib/materialPlants";
import { useI18n } from "@/i18n";
import { notifyNativeDownload, printCurrentPage, saveDownload } from "@/lib/nativeDownloads";
import { toast } from "sonner";
type Options = { plants: Plant[]; bins: BinRange[]; materials: Material[] };
async function exportCSV(date: string, data: StockReportData) {
  const rows = [["Plant", "BIN", "Material Code", "Material Name", "Category", "Quantity", "Qty Type", "Weight MT"], ...data.rows.map(row => [row.plantCode, row.binNo, row.materialCode, row.materialName, row.category, row.quantity, row.qtyType, row.weightMT.toFixed(3)]), ["", "", "", "", "TOTAL", data.totalQty, "", data.totalWeightMT.toFixed(3)]];
  const content = rows.map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
  try {
    const saved = await saveDownload(new Blob(["\ufeff" + content], { type: "text/csv;charset=utf-8;" }), `sikka-stock-report-${date}.csv`, "text/csv");
    notifyNativeDownload(saved, "Stock report");
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Report download failed. Please try again.");
  }
}
function printStockReport() {
  void printCurrentPage("Sikka Inventory Stock Report").catch(error => {
    toast.error(error instanceof Error ? error.message : "Unable to open the print dialog.");
  });
}
export default function StockReport() {
  const { t } = useI18n();
  const [plantCode, setPlantCode] = useState(""); const [binNo, setBinNo] = useState(""); const [materialId, setMaterialId] = useState(""); const [date, setDate] = useState(today()); const [submitted, setSubmitted] = useState(false);
  const { options } = usePlantAccess("reports");
  useEffect(() => { if (!plantCode && options?.plants.length === 1) setPlantCode(options.plants[0].plantCode); }, [options, plantCode]);
  const ranges = (options?.bins || []).filter(range => range.plantCode === plantCode && range.active !== false);
  const bins = enumerateBinRanges(ranges);
  const materials = (options?.materials || []).filter(material => isMaterialAssignedToPlant(material, plantCode) && material.active !== false);
  const key = submitted ? `/api/reports/stock-report?plantCode=${encodeURIComponent(plantCode)}&date=${date}&timezoneOffset=${new Date().getTimezoneOffset()}${binNo ? `&binNo=${binNo}` : ""}${materialId ? `&materialId=${materialId}` : ""}` : null;
  const { data, error, isLoading } = useSWR<StockReportData>(key, fetcher);
  return <>
    <PageTitle eyebrow="Reports and exports" title="Reports" description="Plant-wise and BIN-wise stock as of the selected date."/>
    <Panel className="mb-5"><div className="border-b border-line px-4 py-4 sm:px-5"><h2 className="text-sm font-semibold">{t("Stock Report")}</h2><p className="mt-1 text-xs text-slate-500">{t("Filter by plant, date, material or BIN.")}</p></div><div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
      <Field label="Plant" required><PlantSelect plants={options?.plants || []} value={plantCode} onChange={value => { setPlantCode(value); setSubmitted(false); }}/></Field>
      <Field label="Stock date" required><input type="date" required value={date} onChange={e => { setDate(e.target.value); setSubmitted(false); }} className={inputClass}/></Field>
      <Field label="Material · optional"><select value={materialId} onChange={e => { setMaterialId(e.target.value); setSubmitted(false); }} className={selectClass}><option value="">{t("All materials")}</option>{materials.map(material => <option key={material._id} value={material._id}>{material.materialCode} · {material.materialName}</option>)}</select></Field>
      <Field label="BIN · optional">{bins ? <select value={binNo} onChange={e => { setBinNo(e.target.value); setSubmitted(false); }} className={selectClass}><option value="">{t("All BINs")}</option>{bins.map(bin => <option key={bin} value={bin}>{bin}</option>)}</select> : <input type="text" inputMode="text" autoCapitalize="characters" maxLength={24} pattern="[A-Za-z]*[0-9]+" value={binNo} onChange={e => { setBinNo(e.target.value); setSubmitted(false); }} className={inputClass} placeholder={t("All BINs or enter e.g. A01")}/>}</Field>
      <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4"><button onClick={() => setSubmitted(true)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-white sm:flex-none"><Search size={16}/>{t("Preview report")}</button>{data && <><button onClick={() => void exportCSV(date, data)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-line px-4 text-xs font-semibold sm:flex-none"><FileSpreadsheet size={16}/>{t("Excel (CSV)")}</button><button onClick={printStockReport} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-line px-4 text-xs font-semibold sm:flex-none"><Printer size={16}/>{t("Download PDF")}</button></>}</div>
    </div></Panel>
    {submitted && <Panel className="print-area overflow-hidden">{error ? <div className="p-5 text-sm text-red-600">{error.message}</div> : isLoading ? <Loader/> : data ? <StockTable data={data} date={date}/> : <EmptyState title="No stock report" note="There are no transactions matching these filters on the selected date."/>}</Panel>}
  </>;
}
function StockTable({ data, date }: { data: StockReportData; date: string }) {
  const { t } = useI18n();
  return <div className="p-4 sm:p-7"><div className="mb-5 flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-forest">{t("Sikka Inventory Management")}</p><h2 className="mt-1 text-lg font-semibold">{t("Stock Report")}</h2><p className="mt-1 text-xs text-slate-500">{t("As of")} {new Date(date + "T12:00:00").toLocaleDateString("en-IN")}</p></div><span className="rounded-full bg-mint px-3 py-1 text-xs font-semibold text-forest">{data.rows.length} {t("stock lines")}</span></div>
    {!data.rows.length ? <EmptyState title="No stock found" note="No transaction balances matched the selected filters."/> : <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-canvas text-[10px] uppercase text-slate-500"><tr>{["Plant", "BIN", "Material", "Category", "Quantity", "Weight MT"].map(label => <th key={label} className="px-3 py-3">{t(label)}</th>)}</tr></thead><tbody className="divide-y divide-line">{data.rows.map((row, index) => <tr key={`${row.plantCode}-${row.binNo}-${row.materialCode}-${row.category}-${index}`}><td className="px-3 py-3 font-semibold">{row.plantCode}</td><td className="px-3 py-3">{row.binNo}</td><td className="px-3 py-3">{row.materialCode} · {row.materialName}</td><td className="px-3 py-3">{row.category}</td><td className="px-3 py-3 font-semibold">{fmt(row.quantity)} {row.qtyType}</td><td className="px-3 py-3">{row.weightMT.toFixed(3)}</td></tr>)}</tbody><tfoot className="bg-canvas font-bold"><tr><td className="px-3 py-3" colSpan={4}>{t("TOTAL")}</td><td className="px-3 py-3">{fmt(data.totalQty)}</td><td className="px-3 py-3">{data.totalWeightMT.toFixed(3)} MT</td></tr></tfoot></table></div>}
    <div className="no-print mt-4 flex justify-end"><button onClick={printStockReport} className="flex min-h-11 items-center gap-2 rounded-xl bg-forest px-4 text-xs font-semibold text-white"><Printer size={16}/>{t("Print / Download PDF")}</button></div>
  </div>;
}
