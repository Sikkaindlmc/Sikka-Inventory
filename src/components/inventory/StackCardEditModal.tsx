"use client";
import { FormEvent, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { Material, StackCard } from "@/types";
import { STACK_CARD_DUPLICATE_MESSAGE } from "@/lib/duplicateValidation";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";

function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function getMaterial(card: StackCard) {
  return typeof card.materialId === "object" ? card.materialId as Material : null;
}

export default function StackCardEditModal({ card, onClose, onSaved }: { card: StackCard; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const material = getMaterial(card);
  const [values, setValues] = useState({
    binNo: card.binNo, category: card.category, openingQty: String(card.openingQty),
    openingDateTime: localDateTime(card.openingDateTime)
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const materialId = typeof card.materialId === "string" ? card.materialId : card.materialId._id;
      const checkUrl = `/api/stack-cards?checkDuplicate=true&plantCode=${encodeURIComponent(card.plantCode)}&binNo=${encodeURIComponent(values.binNo)}&materialId=${encodeURIComponent(materialId)}&category=${encodeURIComponent(values.category)}&excludeId=${encodeURIComponent(card._id)}`;
      const check = await api(checkUrl, "GET");
      if (check.exists) { setError(STACK_CARD_DUPLICATE_MESSAGE); return; }
      await api(`/api/stack-cards/${encodeURIComponent(card._id)}`, "PATCH", {
        binNo: values.binNo, category: values.category, openingQty: Number(values.openingQty),
        openingDateTime: new Date(values.openingDateTime).toISOString()
      });
      toast.success(t("Stack Card updated."));
      onSaved();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : t("Could not update Stack Card.");
      if (message === STACK_CARD_DUPLICATE_MESSAGE) setError(message);
      else toast.error(message);
    } finally { setBusy(false); }
  }
  return <Modal title="Edit Stack Card" subtitle={`${card.plantCode} · ${material?.materialName || t("Material")}`} onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="stack-card-edit" disabled={busy} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save changes")}</button></div>}>
    <form id="stack-card-edit" onSubmit={save} className="space-y-4">
      <Field label="BIN Number" required><input required maxLength={24} pattern="[A-Za-z]*[0-9]+" value={values.binNo} onChange={event => { setValues({ ...values, binNo: event.target.value.toUpperCase() }); setError(""); }} className={inputClass}/></Field>
      <Field label="Category" required><select required value={values.category} onChange={event => { setValues({ ...values, category: event.target.value }); setError(""); }} className={selectClass}><option value="">{t("Select category")}</option>{(material?.category || []).map(category => <option key={category} value={category}>{category}</option>)}</select></Field>
      <Field label={`Opening Qty (${card.qtyType})`} required><input required min="0.001" step="any" type="number" value={values.openingQty} onChange={event => setValues({ ...values, openingQty: event.target.value })} className={inputClass}/></Field>
      <Field label="Opening Date and Time" required><input required type="datetime-local" value={values.openingDateTime} onChange={event => setValues({ ...values, openingDateTime: event.target.value })} className={inputClass}/></Field>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
    </form>
  </Modal>;
}
