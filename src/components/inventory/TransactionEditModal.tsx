"use client";
import useSWR from "swr";
import { FormEvent, useMemo, useState } from "react";
import { toast } from "sonner";
import { api, fetcher } from "@/lib/client";
import { convertQuantity } from "@/lib/weightCalc";
import { Material, Plant, StockOptions, TransitTypeRecord, Tx } from "@/types";
import { isInternalTransfer } from "@/lib/transitType";
import { isMaterialAssignedToPlant } from "@/lib/materialPlants";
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

function getPlantList(plantCode: string, plants: Plant[]) {
  return plants.some(plant => plant.plantCode === plantCode)
    ? plants
    : [...plants, { _id: plantCode, plantCode, companyName: plantCode, companyLogo: "", plantAddress: "" }];
}

export default function TransactionEditModal({ transaction, options, onClose, onSaved }: { transaction: Tx; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const currentMaterial = getMaterial(transaction);
  const currentMaterialId = currentMaterial?._id || (typeof transaction.materialId === "string" ? transaction.materialId : "");
  const [values, setValues] = useState({
    plantCode: transaction.plantCode,
    materialId: currentMaterialId,
    category: transaction.category,
    dateTime: localDateTime(transaction.dateTime),
    qty: String(transaction.qty),
    transitType: transaction.transitType || "",
    truckNo: transaction.truckNo || "",
    documentNo: transaction.documentNo || "",
    shortageKg: String(transaction.shortageKg || 0)
  });
  const isTransfer = Boolean(transaction.transferOutwardId);
  const isTransferOutward = isTransfer && transaction.type === "OUTWARD" && transaction.transferOutwardId === transaction._id;
  const [quantityChanged, setQuantityChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const plants = useMemo(() => getPlantList(values.plantCode, options?.plants || []), [options?.plants, values.plantCode]);
  const materials = useMemo(() => {
    const available = (options?.materials || []).filter(material => isMaterialAssignedToPlant(material, values.plantCode));
    if (currentMaterial && isMaterialAssignedToPlant(currentMaterial, values.plantCode) && !available.some(material => material._id === currentMaterial._id)) available.push(currentMaterial);
    return available;
  }, [currentMaterial, options?.materials, values.plantCode]);
  const selectedMaterial = materials.find(material => material._id === values.materialId);
  const transitTypesKey = transaction.type !== "OPENING" && values.plantCode && selectedMaterial
    ? `/api/transit-types?for=inventory&plantCode=${encodeURIComponent(values.plantCode)}&materialId=${encodeURIComponent(selectedMaterial._id)}&inventoryType=${transaction.type}`
    : null;
  const { data: transitTypeData, error: transitTypeError, isLoading: transitTypesLoading } = useSWR<{ items: TransitTypeRecord[] }>(transitTypesKey, fetcher);
  const configuredTransitTypes = transitTypeData?.items || [];
  const transitTypes = [
    ...configuredTransitTypes.map(item => ({ _id: item._id, transitType: item.transitType })),
    ...(transaction.transitType && !configuredTransitTypes.some(item => item.transitType === transaction.transitType)
      ? [{ _id: `legacy-${transaction._id}`, transitType: transaction.transitType }]
      : [])
  ];
  const internalTransfer = Boolean(values.transitType && isInternalTransfer(values.transitType));
  const materialChanged = values.materialId !== currentMaterialId;
  const conversion = useMemo(() => {
    if (!materialChanged || !currentMaterial || !selectedMaterial) return { quantity: transaction.qty, error: "" };
    try { return { quantity: convertQuantity(transaction.qty, currentMaterial, selectedMaterial), error: "" }; }
    catch (error) { return { quantity: transaction.qty, error: error instanceof Error ? error.message : "Cannot convert this material quantity." }; }
  }, [currentMaterial, materialChanged, selectedMaterial, transaction.qty]);

  function choosePlant(plantCode: string) {
    setQuantityChanged(false);
    setValues(current => ({ ...current, plantCode, materialId: "", category: "" }));
  }

  function chooseMaterial(materialId: string) {
    const material = materials.find(item => item._id === materialId);
    setQuantityChanged(false);
    setValues(current => ({
      ...current,
      materialId,
      category: material?.category.includes(current.category) ? current.category : material?.category[0] || ""
    }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedMaterial) {
      toast.error(t("Choose an active material."));
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      if (values.plantCode !== transaction.plantCode) payload.plantCode = values.plantCode;
      if (values.materialId !== currentMaterialId) payload.materialId = values.materialId;
      if (values.category !== transaction.category) payload.category = values.category;
      const dateTime = new Date(values.dateTime);
      if (dateTime.getTime() !== new Date(transaction.dateTime).getTime()) payload.dateTime = dateTime.toISOString();
      if (quantityChanged) payload.qty = Number(values.qty);
      if (isTransferOutward && Number(values.shortageKg) !== Number(transaction.shortageKg || 0)) payload.shortageKg = Number(values.shortageKg);
      if (values.transitType && values.transitType !== transaction.transitType) payload.transitType = values.transitType;
      if (values.truckNo !== (transaction.truckNo || "")) payload.truckNo = values.truckNo;
      if (values.documentNo !== (transaction.documentNo || "")) payload.documentNo = values.documentNo;
      if (!Object.keys(payload).length) {
        toast.error(t("No entry changes were provided."));
        return;
      }
      await api(`/api/transactions/${encodeURIComponent(transaction._id)}`, "PATCH", payload);
      toast.success(t("Entry updated."));
      onSaved();
    } catch (error) { toast.error(error instanceof Error ? error.message : t("Could not update entry.")); }
    finally { setBusy(false); }
  }

  return <Modal title={t("Edit {type} entry", { type: t(transaction.type) })} subtitle={`${transaction.plantCode} · ${transaction.binNo} · ${transaction.category}`} onClose={onClose} wide footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="transaction-edit" disabled={busy || !selectedMaterial || !values.category || Boolean(conversion.error)} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save changes")}</button></div>}>
    <form id="transaction-edit" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      {!isTransfer && <>
        <Field label="Plant" required><select required value={values.plantCode} onChange={event => choosePlant(event.target.value)} className={selectClass}>{plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}</select></Field>
        <Field label="Category" required><select required value={values.category} onChange={event => setValues({ ...values, category: event.target.value })} className={selectClass}><option value="">{t("Select category")}</option>{(selectedMaterial?.category || []).map(category => <option key={category} value={category}>{category}</option>)}</select></Field>
        <Field label="Material Code" required><select required value={values.materialId} onChange={event => chooseMaterial(event.target.value)} className={selectClass}><option value="">{t("Select material code")}</option>{materials.map(material => <option key={material._id} value={material._id}>{material.materialCode}</option>)}</select></Field>
        <Field label="Material Name" required><select required value={values.materialId} onChange={event => chooseMaterial(event.target.value)} className={selectClass}><option value="">{t("Select material name")}</option>{materials.map(material => <option key={material._id} value={material._id}>{material.materialName}</option>)}</select></Field>
      </>}
      <Field label="Date and time" required><input required type="datetime-local" value={values.dateTime} onChange={event => setValues({ ...values, dateTime: event.target.value })} className={inputClass}/></Field>
      <Field label={`${t(transaction.type === "OPENING" ? "Opening" : transaction.type)} ${t("Qty")}${selectedMaterial ? ` (${selectedMaterial.qtyType})` : ""}`} required><input required min="0.001" step="any" type="number" value={quantityChanged ? values.qty : String(conversion.quantity)} onChange={event => { setQuantityChanged(true); setValues({ ...values, qty: event.target.value }); }} className={inputClass}/></Field>
      {isTransferOutward && <Field label="Shortage KG"><input type="number" min="0" step="any" value={values.shortageKg} onChange={event => setValues({ ...values, shortageKg: event.target.value })} className={inputClass}/><p className="mt-1 text-[10px] text-slate-500">{t("This transfer cannot be edited after destination Inward entries have been assigned.")}</p></Field>}
      {transaction.type !== "OPENING" && <Field label="Transit Type" required><select required disabled={isTransfer} value={values.transitType} onChange={event => {
        const transitType = event.target.value;
        const clearVehicle = transitType && isInternalTransfer(transitType);
        setValues({ ...values, transitType, ...(clearVehicle ? { truckNo: "", documentNo: "" } : {}) });
      }} className={selectClass}><option value="">{transitTypesLoading ? t("Loading…") : t("Select transit type")}</option>{transitTypes.map(option => <option key={option._id} value={option.transitType}>{option.transitType}</option>)}</select>
        {transitTypeError && <p role="alert" className="mt-1 text-xs text-red-600">{transitTypeError.message}</p>}
        {!transitTypesLoading && !transitTypeError && !configuredTransitTypes.length && <p role="status" className="mt-1 text-xs text-amber-700">{t("No Transit Type found. Add it in Data Master")}</p>}
      </Field>}
      {transaction.type !== "OPENING" && !isTransfer && <Field label="Truck No."><input disabled={internalTransfer} value={values.truckNo} onChange={event => setValues({ ...values, truckNo: event.target.value })} className={`${inputClass} disabled:bg-slate-100 disabled:text-slate-400`}/></Field>}
      {transaction.type !== "OPENING" && isTransfer && <Field label={isTransferOutward ? "TO BIN" : "From BIN"}><div aria-readonly="true" className="flex min-h-11 items-center rounded-xl border border-line bg-slate-50 px-3 text-sm font-semibold">{values.documentNo || "—"}</div></Field>}
      {materialChanged && <p role={conversion.error ? "alert" : undefined} className={`rounded-xl px-3 py-2 text-xs sm:col-span-2 ${conversion.error ? "bg-red-50 text-red-700" : "bg-blue-50 text-blue-800"}`}>{conversion.error || t("Existing ledger quantities will be converted to preserve physical weight using each material's pack weight.")}</p>}
    </form>
  </Modal>;
}
