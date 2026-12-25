"use client";
import useSWR from "swr";
import { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { fetcher, fmt, today } from "@/lib/client";
import { usePlantAccess } from "@/hooks/usePlantAccess";
import { StockReportData } from "@/types";
import PageTitle from "@/components/common/PageTitle";
import Panel from "@/components/common/Panel";
import Field, { selectClass, inputClass } from "@/components/common/Field";
import PlantSelect from "@/components/common/PlantSelect";
import Loader from "@/components/common/Loader";
import EmptyState from "@/components/common/EmptyState";
import { isMaterialAssignedToPlant } from "@/lib/materialPlants";
import { useI18n } from "@/i18n";
import { notifyDownload, printCurrentPage, saveDownload } from "@/lib/webDownloads";
import { toast } from "sonner";
import { useFinancialYear } from "@/components/common/FinancialYearProvider";
import { createExcelWorkbook } from "@/lib/excel";
async function exportExcel(data: StockReportData, filters: { financialYear: string; plantCode: string; material: string; fromDate: string; toDate: string }) {
  const columns = ["Sr. No.", "Plant", "BIN Number", "Material Code", "Material Name", "Category", "Date", "Transit Type", "Opening Qty", "Inward Qty", "Outward Qty", "Truck No.", "Document No", "Balance Qty", "Weight MT", "Supervisor"];
  const rows: (string | number)[][] = [
    ["Sikka Inventory - Stock Report"],
    [`Financial Year: ${filters.financialYear}`],
    [`Plant: ${filters.plantCode}`, `Material: ${filters.material}`, `From Date: ${filters.fromDate}`, `To Date: ${filters.toDate}`],
    [],
    columns,
    ...data.rows.map(row => [row.srNo, row.plantCode, row.binNo, row.materialCode, row.materialName, row.category, new Date(row.date).toLocaleDateString("en-GB"), row.transitType, row.openingQty, row.inwardQty, row.outwardQty, row.truckNo, row.documentNo, row.balanceQty, row.weightMT.toFixed(3), row.supervisor])
  ];
  try {
    const saved = await saveDownload(createExcelWorkbook(rows), `sikka-stock-report-${filters.fromDate}-to-${filters.toDate}.xls`, "application/vnd.ms-excel");
    notifyDownload(saved, "Stock report");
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
  const { selected: financialYear } = useFinancialYear();
  const [plantCode, setPlantCode] = useState(""); const [materialId, setMaterialId] = useState(""); const [fromDate, setFromDate] = useState(today()); const [toDate, setToDate] = useState(today());
  useEffect(() => {
    const now = new Date();
    const year = Number(financialYear.slice(0, 4));
    const start = new Date(year, 3, 1);
    const end = new Date(year + 1, 3, 1);
    const target = now < start || now >= end ? start : now;
    const local = new Date(target.getTime() - target.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    setFromDate(local);
    setToDate(local);
  }, [financialYear]);
  const { options } = usePlantAccess("reports");
  useEffect(() => { if (!plantCode && options?.plants.length === 1) setPlantCode(options.plants[0].plantCode); }, [options, plantCode]);
  const materials = (options?.materials || []).filter(material => isMaterialAssignedToPlant(material, plantCode) && material.active !== false);
  const key = plantCode && materialId
    ? `/api/reports/stock-report?financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(plantCode)}&materialId=${encodeURIComponent(materialId)}&fromDate=${encodeURIComponent(fromDate)}&toDate=${encodeURIComponent(toDate)}&timezoneOffset=${new Date().getTimezoneOffset()}`
    : null;
  const { data, error, isLoading } = useSWR<StockReportData>(key, fetcher);
  const selectedMaterial = materials.find(material => material._id === materialId);
  const invalidRange = Boolean(fromDate && toDate && fromDate > toDate);
  return <>
    <PageTitle eyebrow="Reports and exports" title="Reports" description="Plant-wise and BIN-wise stock as of the selected date."/>
    <Panel className="mb-5"><div className="border-b border-line px-4 py-4 sm:px-5"><h2 className="text-sm font-semibold">{t("Stock Report")}</h2><p className="mt-1 text-xs text-slate-500">{t("Filter by plant, material and date range.")}</p></div><div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
      <Field label="Plant" required><PlantSelect plants={options?.plants || []} value={plantCode} onChange={value => setPlantCode(value)}/></Field>
      <Field label="Material" required><select required value={materialId} onChange={e => setMaterialId(e.target.value)} className={selectClass}><option value="">{t("Select material")}</option>{materials.map(material => <option key={material._id} value={material._id}>{material.materialCode} · {material.materialName}</option>)}</select></Field>
      <Field label="From Date" required><input type="date" required value={fromDate} onChange={e => setFromDate(e.target.value)} className={inputClass}/></Field>
      <Field label="To Date" required><input type="date" required value={toDate} onChange={e => setToDate(e.target.value)} className={inputClass}/></Field>
      {invalidRange && <p role="alert" className="text-xs text-red-600 sm:col-span-2 lg:col-span-4">From Date must be on or before To Date.</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">{data && <><button onClick={() => void exportExcel(data, { financialYear, plantCode, material: selectedMaterial ? `${selectedMaterial.materialCode} · ${selectedMaterial.materialName}` : materialId, fromDate, toDate })} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-line px-4 text-xs font-semibold sm:flex-none"><Download size={16}/>Download .xls</button><button onClick={printStockReport} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-line px-4 text-xs font-semibold sm:flex-none"><Printer size={16}/>{t("Download PDF")}</button></>}</div>
    </div></Panel>
    {plantCode && materialId && <Panel className="print-area overflow-hidden">{error ? <div className="p-5 text-sm text-red-600">{error.message}</div> : isLoading ? <Loader/> : data ? <StockTable data={data} fromDate={fromDate} toDate={toDate} onExport={() => void exportExcel(data, { financialYear, plantCode, material: selectedMaterial ? `${selectedMaterial.materialCode} · ${selectedMaterial.materialName}` : materialId, fromDate, toDate })}/> : <EmptyState title="No stock report" note="There are no transactions matching these filters in the selected date range."/>}</Panel>}
  </>;
}
function StockTable({ data, fromDate, toDate, onExport }: { data: StockReportData; fromDate: string; toDate: string; onExport: () => void }) {
  const { t } = useI18n();
  const widget = data.widgets;
  const widgets = [
    ["Opening", widget.openingQty, widget.openingWeightMT],
    ["Total Inward", widget.totalInward, widget.totalInwardWeightMT],
    ["Total Outward", widget.totalOutward, widget.totalOutwardWeightMT],
    ["Available Balance", widget.availableQty, widget.availableWeightMT]
  ] as const;
  const columns = ["Sr. No.", "Plant", "BIN Number", "Material Code", "Material Name", "Category", "Date", "Transit Type", "Opening Qty", "Inward Qty", "Outward Qty", "Truck No.", "Document No", "Balance Qty", "Weight MT", "Supervisor"];
  return <div className="p-4 sm:p-7">
    <div className="mb-5 flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[.15em] text-forest">{t("Sikka Inventory Management")}</p><h2 className="mt-1 text-lg font-semibold">{t("Stock Report")}</h2><p className="mt-1 text-xs text-slate-500">{fromDate} to {toDate}</p></div><span className="rounded-full bg-mint px-3 py-1 text-xs font-semibold text-forest">{data.rows.length} {t("stock lines")}</span></div>
    <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{widgets.map(([label, qty, weight]) => <article key={label} className="rounded-xl border border-line bg-canvas p-4"><p className="text-[10px] font-bold uppercase text-slate-500">{t(label)}</p><p className="mt-2 text-xl font-bold text-ink">{fmt(qty)}</p><p className="mt-1 text-xs font-semibold text-forest">{weight.toFixed(3)} MT</p></article>)}</div>
    <div className="mb-3 flex justify-end"><button type="button" onClick={onExport} aria-label="Download Stock Report .xls" className="grid h-11 w-11 place-items-center rounded-xl border border-line text-forest hover:bg-canvas"><Download size={18}/></button></div>
    {!data.rows.length ? <EmptyState title="No stock found" note="No transactions matched the selected filters."/> : <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-[1500px] text-left text-xs"><thead className="bg-canvas text-[9px] uppercase text-slate-500"><tr>{columns.map(label => <th key={label} className="whitespace-nowrap px-3 py-3">{t(label)}</th>)}</tr></thead><tbody className="divide-y divide-line">{data.rows.map(row => <tr key={`${row.srNo}-${row.plantCode}-${row.binNo}-${row.materialCode}-${row.date}`}><td className="px-3 py-3">{row.srNo}</td><td className="px-3 py-3 font-semibold">{row.plantCode}</td><td className="px-3 py-3">{row.binNo}</td><td className="px-3 py-3">{row.materialCode}</td><td className="px-3 py-3">{row.materialName}</td><td className="px-3 py-3">{row.category}</td><td className="whitespace-nowrap px-3 py-3">{new Date(row.date).toLocaleDateString("en-GB")}</td><td className="px-3 py-3">{row.transitType}</td><td className="px-3 py-3">{fmt(row.openingQty)}</td><td className="px-3 py-3">{fmt(row.inwardQty)}</td><td className="px-3 py-3">{fmt(row.outwardQty)}</td><td className="px-3 py-3">{row.truckNo || "—"}</td><td className="px-3 py-3">{row.documentNo || "—"}</td><td className="px-3 py-3 font-semibold">{fmt(row.balanceQty)}</td><td className="px-3 py-3">{row.weightMT.toFixed(3)}</td><td className="px-3 py-3">{row.supervisor || "—"}</td></tr>)}</tbody></table></div>}
    <div className="no-print mt-4 flex justify-end"><button onClick={printStockReport} className="flex min-h-11 items-center gap-2 rounded-xl bg-forest px-4 text-xs font-semibold text-white"><Printer size={16}/>{t("Print / Download PDF")}</button></div>
  </div>;
}
