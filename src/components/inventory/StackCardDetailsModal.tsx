"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import useSWR from "swr";
import { fetcher, fmt, dateTime } from "@/lib/client";
import { EditHistory, StackCardData, Tx } from "@/types";
import EmptyState from "@/components/common/EmptyState";
import Loader from "@/components/common/Loader";
import Modal from "@/components/common/Modal";
import { useI18n } from "@/i18n";

function previousBalance(tx: Tx) {
  if (tx.isDeleted) return tx.balance;
  const movementQty = tx.balanceQtyDelta ?? tx.qty;
  return tx.balance - (tx.type === "OUTWARD" ? -movementQty : movementQty);
}

function reference(tx: Tx, t: (key: string) => string) {
  return [tx.documentNo && `${t("Document")} ${tx.documentNo}`, tx.truckNo && `${t("Truck")} ${tx.truckNo}`, tx.isDeleted && tx.deleteReason && `${t("Reason")}: ${tx.deleteReason}`]
    .filter(Boolean).join(" · ") || "—";
}

export default function StackCardDetailsModal({ stackCardId, onClose }: { stackCardId: string; onClose: () => void }) {
  const { t } = useI18n();
  const [showAllEdits, setShowAllEdits] = useState(false);
  const [page, setPage] = useState(1);
  const isNative = Capacitor.isNativePlatform();
  const { data, error, isLoading } = useSWR<StackCardData & { rowCount?: number; page?: number; pages?: number }>(
    `/api/stack-cards/${encodeURIComponent(stackCardId)}${isNative ? `?page=${page}&limit=20` : ""}`,
    fetcher
  );
  useEffect(() => {
    if (isNative && data?.pages && page > data.pages) setPage(data.pages);
  }, [data, isNative, page]);
  const unit = data?.material.qtyType || data?.stackCard.qtyType || "";
  const editHistory = [...(data?.stackCard.editHistory || [])].reverse();
  const visibleEdits = showAllEdits ? editHistory : editHistory.slice(0, 5);
  return <Modal title="Stack Card Transaction History" subtitle={data ? `${data.plant.plantCode} · BIN ${data.stackCard.binNo} · ${data.material.materialCode} · ${data.stackCard.category}` : undefined} onClose={onClose} wide>
    {error ? <div role="alert" className="p-3 text-sm text-red-600">{error.message}</div>
      : isLoading || !data ? <Loader/>
        : <>
          <div className="mb-4 grid gap-3 rounded-xl bg-canvas p-4 sm:grid-cols-3">
            <Info label="Stack Card ID" value={data.stackCard._id}/>
            <Info label="Material" value={`${data.material.materialCode} · ${data.material.materialName}`}/>
            <Info label="Available Balance" value={`${fmt(data.balance)} ${unit}`}/>
          </div>
          <section aria-labelledby="stack-card-edit-history" className="mb-5 rounded-xl border border-line p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 id="stack-card-edit-history" className="text-sm font-semibold">{t("Edit History")}</h3>
              {editHistory.length > 5 && <button type="button" onClick={() => setShowAllEdits(value => !value)} className="text-xs font-semibold text-forest underline underline-offset-2">
                {showAllEdits ? t("Show less") : t("Show all")}
              </button>}
            </div>
            {!visibleEdits.length ? <p className="text-xs text-slate-500">{t("No edit history available.")}</p>
              : <ol className="space-y-3">{visibleEdits.map((entry, index) => <EditHistoryItem key={`${entry.editedAt || "legacy"}-${index}`} entry={entry}/>)}</ol>}
          </section>
          {!(data.rowCount ?? data.rows.length) ? <EmptyState title="No transaction history" note="This Stack Card has no recorded movements."/> : <>
            <div className="hidden overflow-x-auto rounded-xl border border-line md:block">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500"><tr>
                  <th className="px-3 py-3">{t("Date and Time")}</th><th className="px-3 py-3">{t("Transaction")}</th><th className="px-3 py-3">{t("Transit Type")}</th>
                  <th className="px-3 py-3 text-right">{t("Inward Qty")}</th><th className="px-3 py-3 text-right">{t("Outward Qty")}</th>
                  <th className="px-3 py-3 text-right">{t("Previous Balance")}</th><th className="px-3 py-3 text-right">{t("Updated Balance")}</th>
                  <th className="px-3 py-3">{t("Reference / Details")}</th><th className="px-3 py-3">{t("Entered By")}</th>
                </tr></thead>
                <tbody className="divide-y divide-line">{data.rows.map(tx => <HistoryRow key={tx._id} tx={tx} unit={unit}/>)}</tbody>
              </table>
            </div>
            <div className="space-y-3 md:hidden">{data.rows.map(tx => <article key={tx._id} className={`rounded-xl border border-line p-3 ${tx.isDeleted ? "bg-slate-50 opacity-70" : "bg-white"}`}>
              <div className="flex items-start justify-between gap-3"><div><p className={`font-semibold ${tx.isDeleted ? "line-through" : ""}`}>{t(tx.type)}</p>{tx.isDeleted && <span className="mt-1 inline-block rounded-full bg-slate-200 px-2 py-0.5 text-[9px] font-semibold text-slate-600">{t("Deleted")}</span>}<p className={`mt-1 text-[10px] text-slate-500 ${tx.isDeleted ? "line-through" : ""}`}>{dateTime(tx.dateTime)}</p></div><span className={`rounded-full bg-canvas px-2 py-1 text-[10px] font-semibold ${tx.isDeleted ? "line-through" : ""}`}>{tx.transitType || (tx.type === "OPENING" ? t("Opening stock") : "—")}</span></div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Info label="Inward Qty" value={tx.type === "INWARD" ? `${fmt(tx.qty)} ${unit}` : "—"} deleted={tx.isDeleted}/>
                <Info label="Outward Qty" value={tx.type === "OUTWARD" ? `${fmt(tx.qty)} ${unit}` : "—"} deleted={tx.isDeleted}/>
                <Info label="Previous Balance" value={`${fmt(previousBalance(tx))} ${unit}`} deleted={tx.isDeleted}/>
                <Info label="Updated Balance" value={`${fmt(tx.balance)} ${unit}`} deleted={tx.isDeleted}/>
                <Info label="Reference / Details" value={reference(tx, t)} deleted={tx.isDeleted}/>
                <Info label="Entered By" value={tx.createdBy.fullName} deleted={tx.isDeleted}/>
              </div>
            </article>)}</div>
            {isNative && data.pages && data.pages > 1 && <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
              <span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page: data.page ?? page, pages: data.pages })}</span>
              <div className="flex gap-2">
                <button type="button" aria-label={t("Previous page")} disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button>
                <button type="button" aria-label={t("Next page")} disabled={page >= data.pages} onClick={() => setPage(value => value + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button>
              </div>
            </div>}
          </>}
        </>}
  </Modal>;
}

function EditHistoryItem({ entry }: { entry: EditHistory }) {
  const { t } = useI18n();
  const previous = entry.previousValues;
  const next = entry.newValues;
  const name = entry.editedBy?.name || entry.editedBy?.fullName || entry.editedBy?.username || t("Unknown");
  const changedFields = entry.changedFields || (previous && next
    ? Array.from(new Set([...Object.keys(previous), ...Object.keys(next)])).filter(field =>
      JSON.stringify(previous[field]) !== JSON.stringify(next[field])
    )
    : []);
  const detailsAvailable = entry.detailsAvailable !== false &&
    Boolean(previous && next && Object.keys(previous).length && Object.keys(next).length);
  const displayFields = changedFields.includes("categoryId") && changedFields.includes("category")
    ? changedFields.filter(field => field !== "categoryId")
    : changedFields;
  return <li className="rounded-lg bg-canvas p-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <p className="text-xs font-semibold">{name}</p>
      <time className="text-[10px] text-slate-500">{dateTime(entry.editedAt)}</time>
    </div>
    {!detailsAvailable ? <p className="mt-2 text-xs italic text-slate-500">{t("Details not available.")}</p>
      : <ul className="mt-2 space-y-1 text-xs text-slate-700">
        {displayFields.length ? displayFields.map(field => <li key={field}>
          <span className="font-medium">{t(editHistoryFieldLabel(field))}:</span>{" "}
          {editHistoryValue(field, previous?.[field])} → {editHistoryValue(field, next?.[field])}
        </li>) : <li className="text-slate-500">{t("No changed fields recorded.")}</li>}
      </ul>}
  </li>;
}

function editHistoryFieldLabel(field: string) {
  const labels: Record<string, string> = {
    plantCode: "Plant",
    binNo: "BIN Number",
    category: "Category",
    categoryId: "Category Master ID",
    openingQty: "Opening Qty",
    openingDateTime: "Opening Date and Time"
  };
  return labels[field] || field;
}

function editHistoryValue(field: string, value: unknown) {
  if (value === undefined || value === null || value === "") return "—";
  if (field === "openingDateTime" && typeof value === "string") return dateTime(value);
  if (typeof value === "number") return fmt(value);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function HistoryRow({ tx, unit }: { tx: Tx; unit: string }) {
  const { t } = useI18n();
  const strike = tx.isDeleted ? "line-through" : "";
  return <tr className={tx.isDeleted ? "bg-slate-50 opacity-70" : ""}>
    <td className={`whitespace-nowrap px-3 py-3 ${strike}`}>{dateTime(tx.dateTime)}</td>
    <td className="px-3 py-3 font-semibold"><span className={strike}>{t(tx.type)}</span>{tx.isDeleted && <span className="ml-2 rounded-full bg-slate-200 px-2 py-1 text-[9px] font-semibold text-slate-600">{t("Deleted")}</span>}</td>
    <td className={`px-3 py-3 ${strike}`}>{tx.transitType || (tx.type === "OPENING" ? t("Opening stock") : "—")}</td>
    <td className={`px-3 py-3 text-right ${strike}`}>{tx.type === "INWARD" ? `${fmt(tx.qty)} ${unit}` : "—"}</td>
    <td className={`px-3 py-3 text-right ${strike}`}>{tx.type === "OUTWARD" ? `${fmt(tx.qty)} ${unit}` : "—"}</td>
    <td className={`px-3 py-3 text-right ${strike}`}>{fmt(previousBalance(tx))} {unit}</td>
    <td className={`px-3 py-3 text-right font-semibold ${strike}`}>{fmt(tx.balance)} {unit}</td>
    <td className={`max-w-56 px-3 py-3 ${strike}`}>{reference(tx, t)}</td>
    <td className={`px-3 py-3 ${strike}`}>{tx.createdBy.fullName}</td>
  </tr>;
}

function Info({ label, value, deleted = false }: { label: string; value: string; deleted?: boolean }) {
  const { t } = useI18n();
  return <div className="min-w-0"><p className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">{t(label)}</p><p className={`mt-1 break-words text-xs font-medium text-slate-700 ${deleted ? "line-through" : ""}`} title={value}>{value}</p></div>;
}
