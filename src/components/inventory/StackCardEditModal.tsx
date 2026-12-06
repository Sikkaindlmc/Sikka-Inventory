"use client";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { api, fetcher } from "@/lib/client";
import { normalizeDuplicateValue, STACK_CARD_DUPLICATE_MESSAGE } from "@/lib/duplicateValidation";
import { useStockOptions } from "@/hooks/useStock";
import { Material, StackCard } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
import { openingQuantitySchema } from "@/lib/openingQuantity";

type StackCardCategoryOption = { _id: string; name: string };
const MISSING_CATEGORY_VALUE = "__missing_category__";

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
  const { data: options } = useStockOptions("inventory");
  const plants = options?.plants || [];
  const [values, setValues] = useState({
    plantCode: card.plantCode,
    binNo: card.binNo,
    categoryId: card.categoryId || MISSING_CATEGORY_VALUE,
    openingQty: String(card.openingQty),
    openingDateTime: localDateTime(card.openingDateTime)
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const selectedPlant = plants.find(plant => plant.plantCode === values.plantCode);
  const categoryKey = selectedPlant
    ? `/api/category-master?plant=${encodeURIComponent(selectedPlant._id)}`
    : null;
  const {
    data: categoryData,
    error: categoryError,
    isLoading: categoriesLoading
  } = useSWR<StackCardCategoryOption[]>(categoryKey, fetcher, {
    revalidateOnMount: true,
    revalidateIfStale: true,
    revalidateOnFocus: true,
    focusThrottleInterval: 0,
    dedupingInterval: 0
  });
  const categories = categoryData || [];
  const categoriesLoaded = Boolean(selectedPlant && categoryData !== undefined && !categoriesLoading && !categoryError);
  const selectedCategory = categories.find(category => category._id === values.categoryId);
  const currentCategoryWasRemoved = categoriesLoaded &&
    values.plantCode === card.plantCode &&
    !selectedCategory &&
    (values.categoryId === MISSING_CATEGORY_VALUE || values.categoryId === card.categoryId);

  useEffect(() => {
    if (!categoriesLoaded || card.categoryId || values.categoryId !== MISSING_CATEGORY_VALUE || values.plantCode !== card.plantCode) return;
    const legacyMatch = categories.find(category =>
      normalizeDuplicateValue(category.name) === normalizeDuplicateValue(card.category)
    );
    if (legacyMatch) setValues(current => ({ ...current, categoryId: legacyMatch._id }));
  }, [card.category, card.categoryId, categories, categoriesLoaded, values.categoryId, values.plantCode, card.plantCode]);

  useEffect(() => {
    if (!categoryData || !values.categoryId || values.categoryId === MISSING_CATEGORY_VALUE) return;
    const isOriginalSelection = values.plantCode === card.plantCode && values.categoryId === card.categoryId;
    if (!isOriginalSelection && !categories.some(category => category._id === values.categoryId)) {
      setValues(current => ({ ...current, categoryId: "" }));
      setError("");
    }
  }, [card.categoryId, card.plantCode, categories, categoryData, values.categoryId, values.plantCode]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const openingQty = openingQuantitySchema.safeParse(values.openingQty);
    if (!openingQty.success) {
      setError(t("Enter a valid opening quantity of 0 or more."));
      return;
    }
    if (!selectedCategory) {
      setError(t("Category is required."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const materialId = typeof card.materialId === "string" ? card.materialId : card.materialId._id;
      const checkUrl = `/api/stack-cards?checkDuplicate=true&plantCode=${encodeURIComponent(values.plantCode)}&binNo=${encodeURIComponent(values.binNo)}&materialId=${encodeURIComponent(materialId)}&category=${encodeURIComponent(selectedCategory.name)}&excludeId=${encodeURIComponent(card._id)}`;
      const check = await api(checkUrl, "GET");
      if (check.exists) { setError(STACK_CARD_DUPLICATE_MESSAGE); return; }
      await api(`/api/stack-cards/${encodeURIComponent(card._id)}`, "PATCH", {
        plantCode: values.plantCode,
        binNo: values.binNo,
        categoryId: selectedCategory._id,
        openingQty: openingQty.data,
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

  const canSave = Boolean(
    selectedPlant &&
    values.binNo.trim() &&
    openingQuantitySchema.safeParse(values.openingQty).success &&
    selectedCategory &&
    categoriesLoaded &&
    !categoryError &&
    !busy
  );
  const noCategories = categoriesLoaded && categories.length === 0;
  const subtitlePlant = selectedPlant?.plantCode || values.plantCode;

  return <Modal title="Edit Stack Card" subtitle={`${subtitlePlant} · ${material?.materialName || t("Material")}`} onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="stack-card-edit" disabled={!canSave} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save changes")}</button></div>}>
    <form id="stack-card-edit" onSubmit={save} className="space-y-4">
      <Field label="Plant" required>
        <select required value={values.plantCode} onChange={event => {
          setValues(current => ({ ...current, plantCode: event.target.value, categoryId: "", binNo: "" }));
          setError("");
        }} className={selectClass}>
          {!plants.some(plant => plant.plantCode === card.plantCode) && <option value={card.plantCode}>{card.plantCode} · {t("Current plant unavailable")}</option>}
          {plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}
        </select>
      </Field>
      <Field label="BIN Number" required>
        <input required maxLength={24} pattern="[A-Za-z]*[0-9]+" value={values.binNo} onChange={event => {
          setValues(current => ({ ...current, binNo: event.target.value.toUpperCase() }));
          setError("");
        }} className={inputClass}/>
      </Field>
      <Field label="Category" required>
        <select
          required
          disabled={!selectedPlant || categoriesLoading || Boolean(categoryError) || !categories.length}
          value={values.categoryId}
          onChange={event => {
            setValues(current => ({ ...current, categoryId: event.target.value }));
            setError("");
          }}
          className={selectClass}
        >
          <option value="">
            {!selectedPlant ? t("Select Plant first")
              : categoriesLoading ? t("Loading categories…")
                : categoryError ? t("Unable to load categories")
                  : noCategories ? t("No categories available")
                    : t("Select category")}
          </option>
          {currentCategoryWasRemoved && <option value={values.categoryId} disabled>{card.category}</option>}
          {categories.map(category => <option key={category._id} value={category._id}>{category.name}</option>)}
        </select>
      </Field>
      {currentCategoryWasRemoved && <p role="alert" className="-mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("Category removed from Category Master")}. {t("Select a valid category before saving.")}</p>}
      {!categoriesLoading && !categoryError && values.plantCode && !selectedCategory && categories.length > 0 && !currentCategoryWasRemoved &&
        <p role="alert" className="-mt-3 text-xs text-red-600">{t("Category is required.")}</p>}
      {categoryError && <p role="alert" className="-mt-3 text-xs text-red-600">{categoryError.message}</p>}
      {noCategories && <p role="status" className="-mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
        {t("No category found for this plant. Please add it in Data Master > Category Master.")}{" "}
        <Link href="/data-master?tab=category" onClick={onClose} className="font-semibold underline">{t("Open Category Master")}</Link>
      </p>}
      <Field label={`Opening Qty (${card.qtyType})`} required><input required min="0" step="any" type="number" value={values.openingQty} onChange={event => { setValues({ ...values, openingQty: event.target.value }); setError(""); }} className={inputClass}/></Field>
      <Field label="Opening Date and Time" required><input required type="datetime-local" value={values.openingDateTime} onChange={event => setValues({ ...values, openingDateTime: event.target.value })} className={inputClass}/></Field>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
    </form>
  </Modal>;
}
