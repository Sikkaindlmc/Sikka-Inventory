"use client";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { api, fmt, dateTime } from "@/lib/client";
import { Material, Tx } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
import { normalizeDeleteConfirmation } from "@/lib/transactionDeletion";

function getMaterial(transaction: Tx): Material | null {
  return typeof transaction.materialId === "object" ? transaction.materialId : null;
}

export default function DeleteTransactionDialog({ transaction, onClose, onDeleted }: { transaction: Tx; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const material = getMaterial(transaction);
  const normalizedConfirmation = normalizeDeleteConfirmation(confirmation);
  async function remove() {
    if (normalizedConfirmation !== "delete" || busy) return;
    setBusy(true);
    try {
      const result = await api(`/api/transactions/${encodeURIComponent(transaction._id)}`, "DELETE", { confirmation: confirmation.trim() });
      const relatedTransactionCount = typeof result.relatedTransactionCount === "number"
        ? result.relatedTransactionCount
        : transaction.relatedTransactionCount || 0;
      toast.success(result.permanent === true
        ? t("Stack Card and {count} transactions deleted.", { count: relatedTransactionCount })
        : t("Entry marked as deleted."));
      onDeleted();
    } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not delete transaction.")); }
    finally { setBusy(false); }
  }
  return <Modal title={t(transaction.type === "OPENING" ? "Permanently delete transaction?" : "Delete entry?")} subtitle={`${t(transaction.type)} · ${transaction.plantCode} · BIN ${transaction.binNo}`} onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
    <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button>
    <button type="button" disabled={busy || normalizedConfirmation !== "delete"} onClick={remove} className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45">{busy ? t("Deleting…") : t("Delete permanently")}</button>
  </div>}>
    <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
      <div className="flex items-start gap-3"><AlertTriangle size={20} className="mt-0.5 shrink-0 text-red-600"/><p className="text-sm font-semibold leading-6">{transaction.type === "OPENING"
        ? t("This will delete the Stack Card and all its {count} transactions.", { count: transaction.relatedTransactionCount || 0 })
        : t("This entry will be marked as deleted and will not be counted in the Opening and Balance Qty.")}</p></div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-red-200 pt-4 text-xs">
        <Summary label="Plant / BIN" value={`${transaction.plantCode} / ${transaction.binNo}`}/>
        <Summary label="Material" value={material ? `${material.materialCode} · ${material.materialName}` : "—"}/>
        <Summary label="Quantity" value={`${transaction.type === "OUTWARD" ? "−" : "+"}${fmt(transaction.qty)} ${material?.qtyType || ""}`}/>
        <Summary label="Date and time" value={dateTime(transaction.dateTime)}/>
        <Summary label="Transit Type" value={transaction.transitType || "—"}/>
        <Summary label="Vehicle Number" value={transaction.truckNo || "—"}/>
        <Summary label="Document No." value={transaction.documentNo || "—"}/>
      </dl>
    </div>
    <Field label="Type Delete to confirm" required><input required value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" data-uppercase="off" className={inputClass}/></Field>
  </Modal>;
}

function Summary({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  return <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-red-700/70">{t(label)}</dt><dd className="mt-1 break-words font-medium">{value}</dd></div>;
}
