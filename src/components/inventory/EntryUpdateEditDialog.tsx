"use client";
import { FormEvent, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { api, fetcher } from "@/lib/client";
import { isInternalTransfer, normalizeTransitType } from "@/lib/transitType";
import { Material, TransitTypeRecord, Tx } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";

function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function getMaterial(transaction: Tx): Material | null {
  return typeof transaction.materialId === "object" ? transaction.materialId : null;
}

export default function EntryUpdateEditDialog({
  transaction,
  onClose,
  onSaved
}: {
  transaction: Tx;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const material = getMaterial(transaction);
  const [values, setValues] = useState({
    dateTime: localDateTime(transaction.dateTime),
    qty: String(transaction.qty),
    transitType: transaction.transitType || "",
    truckNo: transaction.truckNo || "",
    documentNo: transaction.documentNo || ""
  });
  const [busy, setBusy] = useState(false);
  const transitTypesKey = material
    ? `/api/transit-types?for=inventory&plantCode=${encodeURIComponent(transaction.plantCode)}&materialId=${encodeURIComponent(material._id)}&inventoryType=${transaction.type}`
    : null;
  const { data: transitTypeData, error: transitTypeError, isLoading: transitTypesLoading } =
    useSWR<{ items: TransitTypeRecord[] }>(transitTypesKey, fetcher);
  const configuredTransitTypes = transitTypeData?.items || [];
  const transitTypes = [
    ...configuredTransitTypes,
    ...(values.transitType && !configuredTransitTypes.some(item => normalizeTransitType(item.transitType) === normalizeTransitType(values.transitType))
      ? [{ _id: `legacy-${transaction._id}`, transitType: values.transitType }]
      : [])
  ];
  const internalTransfer = Boolean(values.transitType && isInternalTransfer(values.transitType));
  const quantity = Number(values.qty);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!values.transitType || !Number.isFinite(quantity) || quantity <= 0) return;
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      const dateTime = new Date(values.dateTime);
      if (dateTime.getTime() !== new Date(transaction.dateTime).getTime()) payload.dateTime = dateTime.toISOString();
      if (quantity !== transaction.qty) payload.qty = quantity;
      if (normalizeTransitType(values.transitType) !== normalizeTransitType(transaction.transitType || "")) payload.transitType = values.transitType;
      const truckNo = internalTransfer ? "" : values.truckNo;
      const documentNo = internalTransfer ? "" : values.documentNo;
      if (truckNo !== (transaction.truckNo || "")) payload.truckNo = truckNo;
      if (documentNo !== (transaction.documentNo || "")) payload.documentNo = documentNo;
      if (!Object.keys(payload).length) {
        toast.error(t("No entry changes were provided."));
        return;
      }
      await api(`/api/transactions/${encodeURIComponent(transaction._id)}`, "PATCH", payload);
      toast.success(t("Entry updated."));
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not update entry."));
    } finally {
      setBusy(false);
    }
  }

  return <Modal
    title={t("Edit {type} entry", { type: t(transaction.type) })}
    subtitle={t("Plant, BIN and Material are read-only")}
    onClose={onClose}
    wide
    footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button>
      <button form="entry-update-edit" disabled={busy || transitTypesLoading || !values.transitType || !Number.isFinite(quantity) || quantity <= 0} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? t("Saving…") : t("Save changes")}</button>
    </div>}
  >
    <form id="entry-update-edit" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="Plant"><input disabled value={transaction.plantCode} className={`${inputClass} bg-slate-100 text-slate-500`}/></Field>
      <Field label="BIN Number"><input disabled value={transaction.binNo} className={`${inputClass} bg-slate-100 text-slate-500`}/></Field>
      <Field label="Material Name"><input disabled value={material ? `${material.materialCode} · ${material.materialName}` : t("Material")} className={`${inputClass} bg-slate-100 text-slate-500`}/></Field>
      <Field label="Transit Type" required>
        <select required disabled={transitTypesLoading || Boolean(transitTypeError)} value={normalizeTransitType(values.transitType)} onChange={event => {
          const transitType = event.target.value;
          const clearVehicle = transitType && isInternalTransfer(transitType);
          setValues(current => ({ ...current, transitType, ...(clearVehicle ? { truckNo: "", documentNo: "" } : {}) }));
        }} className={selectClass}>
          <option value="">{transitTypesLoading ? t("Loading Transit Types…") : t("Select transit type")}</option>
          {transitTypes.map(option => <option key={option._id} value={normalizeTransitType(option.transitType)}>{option.transitType.toUpperCase()}</option>)}
        </select>
        {transitTypeError && <p role="alert" className="mt-1 text-[10px] text-red-600">{transitTypeError.message}</p>}
        {!transitTypesLoading && !transitTypeError && !configuredTransitTypes.length && <p role="status" className="mt-1 text-[10px] text-amber-700">{t("No Transit Type found. Add it in Data Master")}</p>}
      </Field>
      <Field label="Date and Time" required><input required type="datetime-local" value={values.dateTime} onChange={event => setValues(current => ({ ...current, dateTime: event.target.value }))} className={inputClass}/></Field>
      <Field label={`${transaction.type === "INWARD" ? "Inward" : "Outward"} Qty${material ? ` (${material.qtyType})` : ""}`} required>
        <input required min="0.001" step="any" type="number" value={values.qty} onChange={event => setValues(current => ({ ...current, qty: event.target.value }))} className={inputClass}/>
      </Field>
      <Field label="Vehicle Number"><input disabled={internalTransfer} value={values.truckNo} onChange={event => setValues(current => ({ ...current, truckNo: event.target.value }))} className={`${inputClass} disabled:bg-slate-100 disabled:text-slate-400`}/></Field>
      <Field label="Document No."><input disabled={internalTransfer} value={values.documentNo} onChange={event => setValues(current => ({ ...current, documentNo: event.target.value }))} className={`${inputClass} disabled:bg-slate-100 disabled:text-slate-400`}/></Field>
    </form>
  </Modal>;
}
