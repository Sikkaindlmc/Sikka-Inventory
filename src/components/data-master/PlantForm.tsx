"use client";
import { FormEvent, useState } from "react";
import { Factory } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client";
import { Plant } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass } from "@/components/common/Field";
import { normalizePlantCode } from "@/lib/duplicateValidation";
import { useI18n } from "@/i18n";
export default function PlantForm({ item, onClose, onSaved }: { item: Partial<Plant>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [values, setValues] = useState({ plantCode: item.plantCode || "", companyName: item.companyName || "", plantAddress: item.plantAddress || "", careOf: item.careOf || "Sikka Industries & Logistics", companyLogo: item.companyLogo || "" });
  const [busy, setBusy] = useState(false);
  const [duplicateError, setDuplicateError] = useState("");
  async function upload(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error(t("Choose an image file.")); return; }
    if (file.size > 1024 * 1024) { toast.error(t("Company logo must be no larger than 1 MB.")); return; }
    try {
      const source = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error(t("Could not read the selected image.")));
        image.src = URL.createObjectURL(file);
      });
      const scale = Math.min(1, 1200 / Math.max(source.width, source.height));
      const canvas = document.createElement("canvas"); canvas.width = Math.round(source.width * scale); canvas.height = Math.round(source.height * scale);
      canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
      const companyLogo = canvas.toDataURL("image/jpeg", .82);
      if (companyLogo.length > 1_400_000) throw new Error(t("Compressed logo is too large. Choose a smaller image."));
      setValues(previous => ({ ...previous, companyLogo })); toast.success(t("Logo ready to save."));
    } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not process logo.")); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true);
    setDuplicateError("");
    try {
      const plantCode = normalizePlantCode(values.plantCode);
      const check = await api(`/api/plants?checkPlantCode=${encodeURIComponent(plantCode)}${item._id ? `&excludeId=${encodeURIComponent(item._id)}` : ""}`, "GET");
      if (check.exists) { setDuplicateError(t("Plant Code already exists. Please enter a different Plant Code.")); return; }
      await api(item._id ? `/api/plants/${item._id}` : "/api/plants", item._id ? "PATCH" : "POST", { data: { ...values, plantCode } });
      toast.success(t(item._id ? "Plant updated." : "Plant created.")); onSaved();
    } catch (error) {
      const message = error instanceof Error ? error.message : t("Could not save plant.");
      if (message === t("Plant Code already exists. Please enter a different Plant Code.")) setDuplicateError(message);
      else toast.error(message);
    }
    finally { setBusy(false); }
  }
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="plant-form" disabled={busy} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save plant")}</button></div>;
  return <Modal title={t(item._id ? "Edit plant" : "Add plant")} onClose={onClose} footer={footer}>
    <form id="plant-form" onSubmit={save} className="space-y-4">
      <Field label="Plant Code" required><input required value={values.plantCode} onChange={e => { setValues({ ...values, plantCode: e.target.value.toUpperCase() }); setDuplicateError(""); }} className={inputClass} placeholder={t("e.g. PLANT-01")}/>{duplicateError && <p className="mt-1 text-xs text-red-600" role="alert">{duplicateError}</p>}</Field>
      <Field label="Company Name" required><input required value={values.companyName} onChange={e => setValues({ ...values, companyName: e.target.value })} className={inputClass} placeholder={t("Company name")}/></Field>
      <Field label="Plant Address" required><textarea required value={values.plantAddress} onChange={e => setValues({ ...values, plantAddress: e.target.value })} className="min-h-20 w-full rounded-xl border border-line p-3 text-sm outline-none focus:border-forest" placeholder={t("Full plant address")}/></Field>
      <Field label="Care Of / Warehouse Firm" required><input required value={values.careOf} onChange={e => setValues({ ...values, careOf: e.target.value })} className={inputClass} placeholder={t("Sikka Industries & Logistics")}/></Field>
      <Field label="Company Logo · image, max 1 MB"><div className="flex items-center gap-3">{values.companyLogo ? <img src={values.companyLogo} alt={t("Logo preview")} className="h-14 w-14 rounded-lg border border-line object-contain"/> : <span className="grid h-14 w-14 place-items-center rounded-lg bg-canvas text-slate-400"><Factory size={21}/></span>}<label className="flex min-h-11 cursor-pointer items-center rounded-xl border border-line px-4 text-xs font-semibold">{t("Choose image")}<input type="file" accept="image/*" className="hidden" onChange={e => upload(e.target.files?.[0])}/></label>{values.companyLogo && <button type="button" onClick={() => setValues({ ...values, companyLogo: "" })} className="min-h-11 px-2 text-xs text-red-600">{t("Remove")}</button>}</div></Field>
    </form>
  </Modal>;
}
