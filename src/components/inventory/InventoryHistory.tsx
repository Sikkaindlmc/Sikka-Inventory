"use client";
import useSWR from "swr";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { fetcher, fmt, dateTime } from "@/lib/client";
import { Material, StockOptions, Tx, User } from "@/types";
import Panel from "@/components/common/Panel";
import EmptyState from "@/components/common/EmptyState";
import Loader from "@/components/common/Loader";
import TransactionEditModal from "@/components/inventory/TransactionEditModal";
import DeleteTransactionDialog from "@/components/inventory/DeleteTransactionDialog";
import { useI18n } from "@/i18n";
import { isBinTransferDestination, isConversionDestination } from "@/lib/transactionDeletion";
import { isConversionTransitType } from "@/lib/transitType";
import { formatRecentTransactionActors } from "@/lib/transactionActor";

type Result = { items: Tx[]; pages: number; total: number };
function getMaterial(tx: Tx): Material | null { return typeof tx.materialId === "object" ? tx.materialId : null; }
function getConversionMaterial(tx: Tx): Material | null {
  return typeof tx.conversionMaterialId === "object" ? tx.conversionMaterialId : null;
}
function badge(type: string) { return type === "INWARD" ? "bg-mint text-forest" : type === "OUTWARD" ? "bg-amber-50 text-amber-700" : "bg-indigo-50 text-indigo-700"; }

export default function InventoryHistory({ refreshKey = 0, user, plantCode, financialYear, options, onChanged }: { refreshKey?: number; user: User | null; plantCode: string; financialYear: string; options?: StockOptions; onChanged?: () => void }) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"latest" | "oldest">("latest");
  const [editing, setEditing] = useState<Tx | null>(null);
  const [deleting, setDeleting] = useState<Tx | null>(null);
  const { t } = useI18n();
  const query = new URLSearchParams({ page: String(page), limit: "20", sort });
  if (plantCode) query.set("plantCode", plantCode);
  query.set("financialYear", financialYear);
  const { data, error, isLoading, mutate } = useSWR<Result>(`/api/inventory/history?${query}`, fetcher);
  useEffect(() => { if (refreshKey) void mutate(); }, [refreshKey, mutate]);
  useEffect(() => { setPage(1); }, [plantCode, sort]);
  function changed() { setEditing(null); setDeleting(null); onChanged?.(); void mutate(); }
  function actions(tx: Tx) {
    if (user?.role !== "admin" || tx.isDeleted) return null;
    const conversionDestination = isConversionDestination(tx);
    return <div className="flex items-center justify-end gap-1">
      <button type="button" onClick={() => setEditing(tx)} aria-label={t("Edit {type} entry", { type: t(tx.type) })} className="grid h-10 w-10 place-items-center rounded-lg border border-line transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/40"><Pencil size={15}/></button>
      {!isBinTransferDestination(tx) && !conversionDestination && <button type="button" onClick={() => setDeleting(tx)} aria-label={t("Delete {type} entry", { type: t(tx.type) })} className="grid h-10 w-10 place-items-center rounded-lg border border-line text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"><Trash2 size={15}/></button>}
    </div>;
  }
  return <>
    <Panel><div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="text-sm font-semibold">{t("Recent transactions")}</h2><p className="mt-1 text-xs text-slate-500">{data?.total || 0} {t("records")}</p></div><label className="flex items-center gap-2 text-xs font-semibold text-slate-600"><span>{t("Sort by")}</span><select value={sort} onChange={event => setSort(event.target.value as "latest" | "oldest")} className="min-h-10 rounded-lg border border-line bg-white px-3 text-xs font-medium outline-none focus:border-forest"><option value="latest">{t("Latest first")}</option><option value="oldest">{t("Oldest first")}</option></select></label></div>
      {error ? <div role="alert" className="p-5 text-sm text-red-600">{error.message}</div> : isLoading ? <Loader/> : !data?.items.length ? <EmptyState title="No transactions yet" note="Start by entering opening stock or recording an inward movement."/> : <>
        <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[1040px] text-left text-xs"><thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">{t("Type / Date")}</th><th className="px-4 py-3">{t("Transit Type")}</th><th className="px-4 py-3">{t("Plant / BIN")}</th><th className="px-4 py-3">{t("Material")}</th><th className="px-4 py-3">{t("Category")}</th><th className="px-4 py-3 text-right">{t("Quantity")}</th><th className="px-5 py-3">{t("Entered by")}</th>{user?.role === "admin" && <th className="px-4 py-3 text-right">{t("Actions")}</th>}</tr></thead><tbody className="divide-y divide-line">{data.items.map(tx => { const material = getMaterial(tx); const conversionMaterial = getConversionMaterial(tx); const conversionDetails = tx.type === "OUTWARD" && isConversionTransitType(tx.transitType || "") && conversionMaterial ? t("Converted to {material} · BIN {bin} · {qty} {unit}", { material: conversionMaterial.materialCode, bin: tx.conversionBinNo || "", qty: fmt(tx.conversionQty || 0), unit: conversionMaterial.qtyType }) : ""; const strike = tx.isDeleted ? "line-through" : ""; return <tr key={tx._id} className={tx.isDeleted ? "bg-slate-50 opacity-70" : ""}><td className="px-5 py-3.5"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${badge(tx.type)}`}>{t(tx.type)}</span>{tx.isDeleted && <span className="ml-2 rounded-full bg-slate-200 px-2 py-1 text-[9px] font-semibold text-slate-600">{t("Deleted")}</span>}<p className={`mt-1.5 text-[10px] text-slate-500 ${strike}`}>{dateTime(tx.dateTime)}</p></td><td className={`px-4 py-3.5 ${strike}`}>{tx.transitType || (tx.type === "OPENING" ? t("Opening stock") : "—")}{conversionDetails && <span className="mt-1 block text-[10px] text-slate-500">{conversionDetails}</span>}</td><td className={`px-4 py-3.5 font-medium ${strike}`}>{tx.plantCode} / {tx.binNo}</td><td className={`px-4 py-3.5 ${strike}`}>{material?.materialName || "—"}<span className="mt-1 block text-[10px] text-slate-500">{material?.materialCode || ""}</span></td><td className={`px-4 py-3.5 ${strike}`}>{tx.category}</td><td className={`px-4 py-3.5 text-right font-semibold ${strike}`}>{tx.type === "OUTWARD" ? "−" : "+"}{fmt(tx.qty)} <span className="text-[10px] font-normal text-slate-400">{material?.qtyType}</span></td>                <td className={`px-5 py-3.5 text-slate-500 ${strike}`}>{formatRecentTransactionActors(tx)}</td>{user?.role === "admin" && <td className="px-4 py-2">{actions(tx)}</td>}</tr>; })}</tbody></table></div>
        <div className="divide-y divide-line md:hidden">{data.items.map(tx => { const material = getMaterial(tx); const conversionMaterial = getConversionMaterial(tx); const conversionDetails = tx.type === "OUTWARD" && isConversionTransitType(tx.transitType || "") && conversionMaterial ? t("Converted to {material} · BIN {bin} · {qty} {unit}", { material: conversionMaterial.materialCode, bin: tx.conversionBinNo || "", qty: fmt(tx.conversionQty || 0), unit: conversionMaterial.qtyType }) : ""; const strike = tx.isDeleted ? "line-through" : ""; return <article key={tx._id} className={`p-4 ${tx.isDeleted ? "bg-slate-50 opacity-70" : ""}`}><div className="flex items-center justify-between"><div><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${badge(tx.type)}`}>{t(tx.type)}</span>{tx.isDeleted && <span className="ml-2 rounded-full bg-slate-200 px-2 py-1 text-[9px] font-semibold text-slate-600">{t("Deleted")}</span>}</div><span className={`text-[10px] text-slate-500 ${strike}`}>{dateTime(tx.dateTime)}</span></div><div className="mt-3 flex items-start justify-between gap-3"><div className="min-w-0"><p className={`truncate font-semibold ${strike}`}>{material?.materialName || t("Material")}</p><p className={`mt-1 text-xs text-slate-500 ${strike}`}>{tx.plantCode} · BIN {tx.binNo} · {tx.category}</p><p className={`mt-1 text-[10px] font-medium text-forest ${strike}`}>{t("Transit")}: {tx.transitType || (tx.type === "OPENING" ? t("Opening stock") : "—")}</p>{conversionDetails && <p className={`mt-1 text-[10px] text-slate-500 ${strike}`}>{conversionDetails}</p>}</div><p className={`shrink-0 text-right font-bold ${strike}`}>{tx.type === "OUTWARD" ? "−" : "+"}{fmt(tx.qty)}<span className="ml-1 text-[10px] font-normal text-slate-400">{material?.qtyType}</span></p></div>                <div className="mt-3 flex items-center justify-between"><p className={`text-[10px] text-slate-400 ${strike}`}>{t("Entered by")} {formatRecentTransactionActors(tx)}</p>{user?.role === "admin" && actions(tx)}</div></article>; })}</div>
        {data.pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages: data.pages })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => setPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
      </>}
    </Panel>
    {editing && user?.role === "admin" && <TransactionEditModal transaction={editing} options={options} onClose={() => setEditing(null)} onSaved={changed}/>}
    {deleting && <DeleteTransactionDialog transaction={deleting} onClose={() => setDeleting(null)} onDeleted={changed}/>}
  </>;
}
