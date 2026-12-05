"use client";
import { FormEvent, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { parseBinRange } from "@/lib/binCode";
import { BinRange, Plant } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
export default function BinForm({ item, plants, onClose, onSaved }: { item: Partial<BinRange>; plants: Plant[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ plantCode: item.plantCode || "", from: item.from ?? "", to: item.to ?? "" });
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let range: ReturnType<typeof parseBinRange>;
    try { range = parseBinRange(form.from, form.to); }
    catch (error) { toast.error(error instanceof Error ? error.message : t("Enter a valid BIN range.")); return; }
    setBusy(true);
    try {
      const data = { ...form, from: range.from, to: range.to };
      await api(item._id ? `/api/bins/${item._id}` : "/api/bins", item._id ? "PATCH" : "POST", { data });
      toast.success(t(item._id ? "BIN range updated." : "BIN range created.")); onSaved();
    } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not save BIN range.")); }
    finally { setBusy(false); }
  }
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="bin-form" disabled={busy} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save range")}</button></div>;
  return <Modal title={t(item._id ? "Edit BIN range" : "Add BIN range")} onClose={onClose} footer={footer}><form id="bin-form" onSubmit={save} className="space-y-4">
    <Field label="Plant Code" required><select required value={form.plantCode} onChange={e => setForm({ ...form, plantCode: e.target.value })} className={selectClass}><option value="">{t("Select plant")}</option>{plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}</select></Field>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="BIN Range From" required><input required type="text" inputMode="text" autoCapitalize="characters" maxLength={24} pattern="[A-Za-z]*[0-9]+" placeholder={t("e.g. A01")} value={form.from} onChange={e => setForm({ ...form, from: e.target.value })} className={inputClass}/></Field><Field label="BIN Range To" required><input required type="text" inputMode="text" autoCapitalize="characters" maxLength={24} pattern="[A-Za-z]*[0-9]+" placeholder={t("e.g. A20")} value={form.to} onChange={e => setForm({ ...form, to: e.target.value })} className={inputClass}/></Field></div>
    <p className="text-xs text-slate-500">{t("Ranges must not overlap any other active range in the same plant.")}</p>
  </form></Modal>;
}
