"use client";
import useSWR from "swr";
import { FormEvent, useState } from "react";
import { toast } from "sonner";
import { api, fetcher } from "@/lib/client";
import { categories as defaults, Material, Plant, qtyTypes as defaultTypes } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass } from "@/components/common/Field";
import AddMoreSelect from "@/components/common/AddMoreSelect";
import { MasterItem } from "@/types";
import { useI18n } from "@/i18n";
export default function MaterialForm({ item, plants, onClose, onSaved }: { item: Partial<Material>; plants: Plant[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { data: typeData, mutate: mutateTypes } = useSWR<{ items: { name: string }[] }>("/api/qty-types?limit=100", fetcher);
  const { data: catData, mutate: mutateCats } = useSWR<{ items: { name: string }[] }>("/api/categories?limit=100", fetcher);
  const [form, setForm] = useState({ plantCodes: item.plantCodes?.length ? item.plantCodes : item.plantCode ? [item.plantCode] : [], materialCode: item.materialCode || "", materialName: item.materialName || "", qtyType: item.qtyType || "MT", packWeight: item.packWeight ?? "", loose: item.loose || false, category: item.category || [...defaults] });
  const [busy, setBusy] = useState(false);
  const types = Array.from(new Set([...defaultTypes, ...(typeData?.items.map(row => row.name) || [])]));
  const cats = Array.from(new Set([...defaults, ...(catData?.items.map(row => row.name) || [])]));
  async function addType(name: string) { try { await api("/api/qty-types", "POST", { data: { name } }); await mutateTypes(); } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not save quantity type.")); throw error; } }
  async function addCategory(name: string) { try { await api("/api/categories", "POST", { data: { name } }); await mutateCats(); setForm(value => ({ ...value, category: Array.from(new Set([...value.category, name])) })); } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not save category.")); throw error; } }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.plantCodes.length) { toast.error(t("Select at least one plant.")); return; }
    if (!form.category.length) { toast.error(t("Choose at least one category.")); return; }
    setBusy(true);
    try {
      const packWeight = Number(form.packWeight);
      if (!Number.isFinite(packWeight) || packWeight <= 0) { toast.error(t("Pack Weight (KG) must be greater than zero.")); return; }
      const data = { ...form, plantCode: form.plantCodes[0], qtyType: form.loose ? "MT" : form.qtyType, packWeight };
      await api(item._id ? `/api/materials/${item._id}` : "/api/materials", item._id ? "PATCH" : "POST", { data });
      toast.success(t(item._id ? "Material updated." : "Material created.")); onSaved();
    } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not save material.")); }
    finally { setBusy(false); }
  }
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="material-form" disabled={busy} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save material")}</button></div>;
  return <Modal title={t(item._id ? "Edit material" : "Add material")} onClose={onClose} footer={footer}>
    <form id="material-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <fieldset className="sm:col-span-2"><legend className="text-xs font-semibold text-slate-600">{t("Plants")} <span className="text-red-500">*</span></legend><div className="mt-1.5 grid gap-2 sm:grid-cols-2">{plants.map(plant => <label key={plant._id} className={`flex min-h-11 items-center gap-3 rounded-xl border px-3 text-xs font-medium ${form.plantCodes.includes(plant.plantCode) ? "border-forest bg-mint text-forest" : "border-line text-slate-600"}`}><input type="checkbox" checked={form.plantCodes.includes(plant.plantCode)} onChange={event => setForm(current => ({ ...current, plantCodes: event.target.checked ? [...current.plantCodes, plant.plantCode] : current.plantCodes.filter(code => code !== plant.plantCode) }))} className="h-4 w-4 accent-forest"/><span>{plant.plantCode} · {plant.companyName}</span></label>)}</div>{!plants.length && <p role="alert" className="mt-1 text-xs text-red-600">{t("No plants are available to assign.")}</p>}</fieldset>
      <Field label="Material Code" required><input required value={form.materialCode} onChange={e => setForm({ ...form, materialCode: e.target.value })} className={inputClass}/></Field>
      <Field label="Material Name" required><input required value={form.materialName} onChange={e => setForm({ ...form, materialName: e.target.value })} className={inputClass}/></Field>
      <Field label="Qty Type" required><AddMoreSelect options={types} value={form.loose ? "MT" : form.qtyType} onChange={qtyType => setForm({ ...form, qtyType })} onAdd={addType} label="quantity type"/></Field>
      <Field label="Pack Weight (KG)" required><input type="number" required min="0.000001" step="any" value={form.packWeight} onChange={e => setForm({ ...form, packWeight: e.target.value })} className={inputClass} placeholder={t("Weight in kg")}/></Field>
      <label className="flex min-h-11 items-center gap-3 self-end pb-2 text-sm font-medium"><input type="checkbox" checked={form.loose} onChange={e => setForm({ ...form, loose: e.target.checked, qtyType: e.target.checked ? "MT" : form.qtyType })} className="h-5 w-5 accent-forest"/>{t("Loose (quantity in MT)")}</label>
      <div className="sm:col-span-2"><p className="mb-2 text-xs font-semibold text-slate-600">{t("Categories")} <span className="text-red-500">*</span></p><div className="flex flex-wrap gap-2">{cats.map(category => <label key={category} className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-medium ${form.category.includes(category) ? "border-forest bg-mint text-forest" : "border-line text-slate-600"}`}><input type="checkbox" className="accent-forest" checked={form.category.includes(category)} onChange={e => setForm({ ...form, category: e.target.checked ? [...form.category, category] : form.category.filter(value => value !== category) })}/>{category}</label>)}</div><div className="mt-2 max-w-xs"><AddMoreSelect options={cats} value="" onChange={() => {}} onAdd={addCategory} label={t("category")}/></div></div>
    </form>
  </Modal>;
}
