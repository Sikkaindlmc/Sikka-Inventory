"use client";
import Link from "next/link";
import useSWR from "swr";
import { FormEvent, useEffect, useRef, useState } from "react";
import { ChevronDown, LockKeyhole, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { notifyNative } from "@/lib/webDownloads";
import { api, fetcher, fmt } from "@/lib/client";
import { enumerateBinRanges } from "@/lib/binCode";
import { useStockOptions } from "@/hooks/useStock";
import { Material, Plant, StackCard, StockOptions, TransitTypeRecord, User } from "@/types";
import { INVALID_INWARD_QUANTITY, INVALID_OUTWARD_QUANTITY, isBinToBinTransfer, isConversionMaterialAllowed, isConversionTransitType, isInternalTransfer, normalizeTransitType } from "@/lib/transitType";
import { calculateBinTransfer } from "@/lib/binTransfer";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { STACK_CARD_DUPLICATE_MESSAGE } from "@/lib/duplicateValidation";
import { isMaterialAssignedToPlant } from "@/lib/materialPlants";
import { openingQuantitySchema } from "@/lib/openingQuantity";
import { useI18n } from "@/i18n";
import TruckNumberField from "@/components/inventory/TruckNumberField";
import { isValidIndianTruckNumber, INDIAN_TRUCK_NUMBER_MESSAGE } from "@/lib/vehicleRegistration";
import { financialYearBounds } from "@/lib/financialYear";
import { standardCategoryBucket } from "@/lib/stackCardCategoryStock";

type StackCardCategoryOption = { _id: string; name: string };
type PendingBinTransfer = {
  _id: string;
  sourceStackCardId: string;
  sourceBinNo: string;
  qty: number;
  shortageKg: number;
  allocatedQty: number;
  pendingQty: number;
  dateTime: string;
};

function nowLocal() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function cardMaterial(card?: StackCard) {
  return card && typeof card.materialId === "object" ? card.materialId as Material : undefined;
}
function isDamageCategory(category: string) {
  return standardCategoryBucket(category) === "damage";
}
function createRequestId() { return crypto.randomUUID().replaceAll("-", "").slice(0, 24); }

export default function TransactionEntry({ type, user, options: suppliedOptions, financialYear, onClose, onSaved }: { type: "INWARD" | "OUTWARD" | "OPENING"; user: User; options?: StockOptions; financialYear: string; onClose: () => void; onSaved: (stackCardId?: string) => void }) {
  const { t } = useI18n();
  const { data: loadedOptions } = useStockOptions("inventory");
  const options = suppliedOptions || loadedOptions;
  const [values, setValues] = useState({
    plantCode: user.role !== "admin" && user.accessPlants.length === 1 ? user.accessPlants[0] : "",
    binNo: "", stackCardId: "", materialId: "", categoryId: "", transitType: "", dateTime: nowLocal(),
    qty: "", truckNo: "", documentNo: "", conversionMaterialId: "", conversionCategory: "", conversionBinNo: ""
  });
  const [busy, setBusy] = useState(false);
  const [duplicateError, setDuplicateError] = useState("");
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [shortageKg, setShortageKg] = useState("0");
  const [destinationAllocations, setDestinationAllocations] = useState<Array<{ destinationStackCardId: string; qty: string }>>([]);
  const [transferOutwardId, setTransferOutwardId] = useState("");
  const submitting = useRef(false);
  const requestId = useRef("");
  const set = (key: keyof typeof values, value: string) => {
    setValues(old => ({
      ...old, [key]: value,
      ...(key === "plantCode" ? {
        binNo: "", stackCardId: "", materialId: "", categoryId: "", transitType: "",
        conversionMaterialId: "", conversionCategory: "", conversionBinNo: ""
      } : {}),
      ...(key === "binNo" || key === "stackCardId" ? { transitType: "" } : {}),
      ...(key === "binNo" || key === "stackCardId"
        ? { conversionMaterialId: "", conversionCategory: "", conversionBinNo: "" }
        : {}),
      ...(key === "binNo" ? { stackCardId: "" } : {}),
      ...(key === "materialId" ? { categoryId: "" } : {}),
      ...(key === "conversionMaterialId" || key === "conversionCategory" ? { conversionBinNo: "" } : {}),
      ...(key === "transitType" && !isConversionTransitType(value)
        ? { conversionMaterialId: "", conversionCategory: "", conversionBinNo: "" }
        : {}),
      ...(key === "transitType" && (isConversionTransitType(value) || isInternalTransfer(value))
        ? { truckNo: "", documentNo: "" }
        : {})
    }));
    requestId.current = "";
    if (key === "plantCode" || key === "materialId") setCategoryTouched(false);
    if (key === "binNo" || key === "materialId" || key === "categoryId") setDuplicateError("");
    if (key === "plantCode" || key === "binNo" || key === "stackCardId" || key === "transitType") {
      setShortageKg("0");
      setDestinationAllocations([]);
      setTransferOutwardId("");
    }
  };
  const plants = options?.plants || [];
  const ranges = (options?.bins || []).filter(bin => bin.plantCode === values.plantCode && bin.active !== false);
  const materials = (options?.materials || []).filter(material => isMaterialAssignedToPlant(material, values.plantCode) && material.active !== false);
  const selectedMaterial = materials.find(material => material._id === values.materialId);
  const selectedPlant = plants.find(plant => plant.plantCode === values.plantCode);
  const categoryOptionsKey = type === "OPENING" && selectedPlant
    ? `/api/category-master?plant=${encodeURIComponent(selectedPlant._id)}`
    : null;
  const {
    data: categoryOptionsData,
    error: categoryOptionsError,
    isLoading: categoryOptionsLoading
  } = useSWR<StackCardCategoryOption[]>(categoryOptionsKey, fetcher, {
    revalidateOnMount: true,
    revalidateIfStale: true,
    revalidateOnFocus: true,
    focusThrottleInterval: 0,
    dedupingInterval: 0
  });
  const categoryOptions = categoryOptionsData || [];
  const selectedCategory = categoryOptions.find(category => category._id === values.categoryId);
  const rangeBins = enumerateBinRanges(ranges);
  const cardBinsKey = type !== "OPENING" && values.plantCode
    ? `/api/stack-cards?view=bins&financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(values.plantCode)}`
    : null;
  const { data: cardBinData, error: cardBinsError, isLoading: cardBinsLoading } = useSWR<{ bins: string[] }>(
    cardBinsKey, fetcher, { revalidateOnMount: true, dedupingInterval: 0 }
  );
  const cardBins = cardBinData?.bins || [];
  const cardListKey = type !== "OPENING" && values.plantCode && values.binNo
    ? `/api/stack-cards?financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(values.plantCode)}&binNo=${encodeURIComponent(values.binNo)}`
    : null;
  const { data: cardList, error: cardsError, isLoading: cardsLoading } = useSWR<{ items: StackCard[] }>(
    cardListKey, fetcher, { revalidateOnMount: true, dedupingInterval: 0 }
  );
  const stackCards = cardList?.items || [];
  const selectableStackCards = type === "OUTWARD"
    ? stackCards.filter(card => (card.balance ?? 0) > 0)
    : stackCards;
  const selectedCard = selectableStackCards.find(card => card._id === values.stackCardId);
  const transactionMaterial = cardMaterial(selectedCard);
  const selectedCardMaterialId = selectedCard
    ? String(typeof selectedCard.materialId === "object" ? selectedCard.materialId._id : selectedCard.materialId)
    : "";
  const isConversion = type === "OUTWARD" && isConversionTransitType(values.transitType);
  const conversionMaterials = materials.filter(material =>
    isConversionMaterialAllowed(selectedCardMaterialId, material._id)
  );
  const selectedConversionMaterial = conversionMaterials.find(material => material._id === values.conversionMaterialId);
  const conversionBinsKey = isConversion && values.plantCode && values.conversionMaterialId && values.conversionCategory
    ? `/api/stack-cards?view=bins&financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(values.plantCode)}&materialId=${encodeURIComponent(values.conversionMaterialId)}&category=${encodeURIComponent(values.conversionCategory)}`
    : null;
  const {
    data: conversionBinsData,
    error: conversionBinsError,
    isLoading: conversionBinsLoading
  } = useSWR<{ bins: string[] }>(conversionBinsKey, fetcher, { revalidateOnMount: true, dedupingInterval: 0 });
  const conversionBins = conversionBinsData?.bins || [];
  const transitTypesKey = type !== "OPENING" && selectedCard
    ? `/api/transit-types?for=inventory&plantCode=${encodeURIComponent(values.plantCode)}&materialId=${encodeURIComponent(selectedCardMaterialId)}&inventoryType=${type}`
    : null;
  const { data: transitTypeData, error: transitTypeError, isLoading: transitTypesLoading } = useSWR<{ items: TransitTypeRecord[] }>(
    transitTypesKey, fetcher, { revalidateOnMount: true, dedupingInterval: 0 }
  );
  const transitTypes = transitTypeData?.items || [];
  const isoDate = (() => { const time = new Date(values.dateTime); return Number.isNaN(time.getTime()) ? "" : time.toISOString(); })();
  const stockKey = type !== "OPENING" && selectedCard && isoDate
    ? `/api/inventory/available-qty?stackCardId=${encodeURIComponent(selectedCard._id)}&dateTime=${encodeURIComponent(isoDate)}`
    : null;
  const { data: stockData } = useSWR<{ available: number; availableWeightKg: number }>(stockKey, fetcher);
  const available = stockData?.available || 0;
  const availableWeightKg = stockData?.availableWeightKg || 0;
  const configuredTransitType = transitTypes.some(option => normalizeTransitType(option.transitType) === normalizeTransitType(values.transitType));
  const conversionSelectionComplete = !isConversion || Boolean(
    selectedConversionMaterial &&
    values.conversionCategory &&
    Number.isFinite(Number(values.qty)) &&
    Number(values.qty) > 0 &&
    values.conversionBinNo &&
    conversionBins.includes(values.conversionBinNo) &&
    !conversionBinsLoading &&
    !conversionBinsError
  );
  const binTransfer = type !== "OPENING" && isBinToBinTransfer(values.transitType);
  const destinationCardsKey = type === "OUTWARD" && binTransfer && selectedCard
    ? `/api/bin-transfers?view=destinations&plantCode=${encodeURIComponent(values.plantCode)}&sourceStackCardId=${encodeURIComponent(selectedCard._id)}`
    : null;
  const { data: destinationCardsData, error: destinationCardsError, isLoading: destinationCardsLoading } =
    useSWR<{ items: StackCard[] }>(destinationCardsKey, fetcher, { revalidateOnMount: true, dedupingInterval: 0 });
  const destinationCards = destinationCardsData?.items || [];
  const pendingTransfersKey = type === "INWARD" && binTransfer && selectedCard
    ? `/api/bin-transfers?view=pending&plantCode=${encodeURIComponent(values.plantCode)}&destinationStackCardId=${encodeURIComponent(selectedCard._id)}`
    : null;
  const { data: pendingTransfersData, error: pendingTransfersError, isLoading: pendingTransfersLoading } =
    useSWR<{ items: PendingBinTransfer[] }>(pendingTransfersKey, fetcher, { revalidateOnMount: true, dedupingInterval: 0 });
  const pendingTransfers = pendingTransfersData?.items || [];
  const selectedPendingTransfer = pendingTransfers.find(item => item._id === transferOutwardId);
  const allocationTotal = destinationAllocations.reduce((total, item) => total + (Number(item.qty) || 0), 0);
  const transferQty = Number(values.qty);
  const transferAccounting = (() => {
    if (type !== "OUTWARD" || !binTransfer || !selectedCard || !Number.isFinite(transferQty) || transferQty <= 0) return null;
    try {
      const material = cardMaterial(selectedCard);
      return material ? calculateBinTransfer(transferQty, Number(shortageKg), material.qtyType, material.packWeight) : null;
    } catch { return null; }
  })();
  const transferAccountingError = (() => {
    if (type !== "OUTWARD" || !binTransfer || !selectedCard || !values.qty || !Number.isFinite(transferQty) || transferQty <= 0) return "";
    try {
      const material = cardMaterial(selectedCard);
      if (!material) return "";
      calculateBinTransfer(transferQty, Number(shortageKg), material.qtyType, material.packWeight);
      return "";
    } catch (error) {
      return error instanceof Error ? error.message : t("Invalid shortage.");
    }
  })();
  const transferMoveQty = transferAccounting?.moveQty || 0;
  const transferWeightInsufficient = Boolean(
    transferAccounting && transferAccounting.grossWeightKg > availableWeightKg + 1e-8
  );
  const allocationComplete = destinationAllocations.length > 0 && (
    destinationAllocations.every(item => item.destinationStackCardId && Number.isFinite(Number(item.qty)) &&
      Number(item.qty) > 0 && Number(item.qty) <= transferMoveQty) &&
    Math.abs(allocationTotal - transferMoveQty) < 1e-8
  );
  const previousTransferMoveQty = useRef<number | null>(null);

  useEffect(() => {
    const bounds = financialYearBounds(financialYear);
    const now = new Date();
    const selectedCurrent = now >= bounds.start && now < bounds.end;
    const target = selectedCurrent ? now : bounds.start;
    const local = new Date(target.getTime() - target.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    setValues(current => ({ ...current, dateTime: local }));
  }, [financialYear]);

  useEffect(() => {
    if (!binTransfer || type !== "OUTWARD" || transferMoveQty <= 0) {
      previousTransferMoveQty.current = null;
      return;
    }
    const previousMoveQty = previousTransferMoveQty.current;
    if (previousMoveQty !== null && previousMoveQty !== transferMoveQty) {
      setDestinationAllocations(current => current.length === 1 && Number(current[0].qty) === previousMoveQty
        ? [{ ...current[0], qty: String(transferMoveQty) }]
        : current);
    }
    previousTransferMoveQty.current = transferMoveQty;
  }, [binTransfer, transferMoveQty, type]);

  useEffect(() => {
    if (plants.length === 1 && !values.plantCode) set("plantCode", plants[0].plantCode);
  }, [plants, values.plantCode]);
  useEffect(() => {
    if (
      type === "OPENING" &&
      values.categoryId &&
      categoryOptionsData &&
      !categoryOptionsData.some(category => category._id === values.categoryId)
    ) set("categoryId", "");
  }, [type, values.categoryId, categoryOptionsData, selectedPlant?._id]);
  useEffect(() => {
    if (selectableStackCards.length === 1 && values.stackCardId !== selectableStackCards[0]._id) set("stackCardId", selectableStackCards[0]._id);
    else if (values.stackCardId && !selectableStackCards.some(card => card._id === values.stackCardId)) set("stackCardId", "");
  }, [selectableStackCards, values.stackCardId]);
  useEffect(() => {
    if (
      type !== "OPENING" &&
      transitTypes.length === 1 &&
      !values.transitType
    ) {
      set("transitType", transitTypes[0].transitType);
    } else if (
      type !== "OPENING" &&
      values.transitType &&
      !transitTypes.some(option =>
        normalizeTransitType(option.transitType) === normalizeTransitType(values.transitType)
      )
    ) {
      set("transitType", "");
    }
  }, [transitTypes, type, values.transitType]);
  useEffect(() => {
    setDestinationAllocations([]);
    setTransferOutwardId("");
  }, [values.stackCardId]);

  function updateDestinationAllocation(index: number, patch: Partial<{ destinationStackCardId: string; qty: string }>) {
    requestId.current = "";
    setDestinationAllocations(current => current.map((allocation, row) =>
      row === index ? { ...allocation, ...patch } : allocation
    ));
  }

  function addDestinationAllocation() {
    requestId.current = "";
    setDestinationAllocations(current => [
      ...current,
      { destinationStackCardId: "", qty: current.length === 0 && transferMoveQty > 0 ? String(transferMoveQty) : "" }
    ]);
  }

  function removeDestinationAllocation(index: number) {
    requestId.current = "";
    setDestinationAllocations(current => current.filter((_, row) => row !== index));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    if (type !== "OPENING" && values.truckNo &&
        !isInternalTransfer(values.transitType) &&
        !isConversion &&
        !isValidIndianTruckNumber(values.truckNo)) {
      toast.error(t(INDIAN_TRUCK_NUMBER_MESSAGE));
      return;
    }
    if (type === "OPENING" && !openingQuantitySchema.safeParse(values.qty).success) {
      toast.error(t("Enter a valid opening quantity of 0 or more."));
      return;
    }
    if (type !== "OPENING") {
      if (!configuredTransitType) {
        toast.error(`Transit Type "${values.transitType.trim().toUpperCase()}" is not configured for Plant ${values.plantCode}, Material ${transactionMaterial?.materialCode || values.materialId}, Inventory Type ${type}.`);
        return;
      }
      if (isConversion && !conversionSelectionComplete) {
        toast.error(t("Select a conversion material, category and an available BIN."));
        return;
      }
      const quantity = Number(values.qty);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        toast.error(t(type === "INWARD" ? INVALID_INWARD_QUANTITY : INVALID_OUTWARD_QUANTITY));
        return;
      }
      if (type === "OUTWARD" && binTransfer && !allocationComplete) {
        toast.error(t("Destination allocations must exactly match the Move Qty."));
        return;
      }
      if (type === "INWARD" && binTransfer &&
          (!selectedPendingTransfer || Number(values.qty) > selectedPendingTransfer.pendingQty)) {
        toast.error(t("Select a pending transfer and enter a quantity no greater than the pending amount."));
        return;
      }
    }
    submitting.current = true;
    setBusy(true);
    setDuplicateError("");
    try {
      if (type === "OPENING") {
        if (!selectedCategory) {
          setCategoryTouched(true);
          return;
        }
        const checkUrl = `/api/stack-cards?checkDuplicate=true&plantCode=${encodeURIComponent(values.plantCode)}&binNo=${encodeURIComponent(values.binNo)}&materialId=${encodeURIComponent(values.materialId)}&category=${encodeURIComponent(selectedCategory.name)}`;
        const check = await api(checkUrl, "GET");
        if (check.exists) { setDuplicateError(STACK_CARD_DUPLICATE_MESSAGE); return; }
        const result = await api("/api/inventory/stack-card", "POST", {
          plantCode: values.plantCode, binNo: values.binNo, materialId: values.materialId,
          categoryId: selectedCategory._id, openingQty: Number(values.qty),
          openingDateTime: new Date(values.dateTime).toISOString(),
          financialYear
        });
        const stackCardId = typeof result.item === "object" && result.item !== null && "_id" in result.item
          ? String(result.item._id) : undefined;
        toast.success(t("Stack card created."));
        notifyNative("transactions", "Transaction complete", `Opening Stack Card: ${values.binNo}`);
        onSaved(stackCardId);
      } else {
        if (!selectedCard) throw new Error(stackCards.length ? t("Select a Stack Card.") : t("Create a Stack Card first."));
        if (!requestId.current) requestId.current = createRequestId();
        if (type === "INWARD" && binTransfer) {
          if (!selectedPendingTransfer) throw new Error(t("Select a pending BIN transfer."));
          await api("/api/bin-transfers", "POST", {
            outwardTransactionId: selectedPendingTransfer._id,
            destinationStackCardId: selectedCard._id,
            qty: Number(values.qty),
            requestId: requestId.current,
            dateTime: new Date(values.dateTime).toISOString()
          });
        } else {
          await api(type === "INWARD" ? "/api/inventory/inward" : "/api/inventory/outward", "POST", {
            plantCode: values.plantCode, binNo: selectedCard.binNo, materialId: selectedCardMaterialId,
            stackCardId: selectedCard._id, qty: Number(values.qty), requestId: requestId.current,
            transitType: values.transitType, financialYear,
            truckNo: values.truckNo, documentNo: values.documentNo,
            ...(type === "OUTWARD" && binTransfer ? {
              shortageKg: Number(shortageKg),
              destinationAllocations: destinationAllocations.map(item => ({
                destinationStackCardId: item.destinationStackCardId,
                qty: Number(item.qty)
              }))
            } : {}),
            ...(isConversion ? {
              conversionMaterialId: values.conversionMaterialId,
              conversionCategory: values.conversionCategory,
              conversionQty: Number(values.qty),
              conversionBinNo: values.conversionBinNo
            } : {}),
            dateTime: new Date(values.dateTime).toISOString()
          });
        }
        toast.success(t("{type} transaction recorded.", { type: t(type) }));
        notifyNative("transactions", "Transaction complete", `${type}: ${values.documentNo || selectedCard.binNo}`);
        onSaved();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : t("Could not save transaction.");
      if (message === STACK_CARD_DUPLICATE_MESSAGE) setDuplicateError(message);
      else toast.error(message);
    } finally { submitting.current = false; setBusy(false); }
  }

  const title = t(type === "OPENING" ? "ADD STACK CARD" : type);
  const selectedQtyType = type === "OPENING" ? selectedMaterial?.qtyType : transactionMaterial?.qtyType;
  const movementQuantity = Number(values.qty);
  const hasInvalidMovementQuantity = type !== "OPENING" && Boolean(values.qty) && (!Number.isFinite(movementQuantity) || movementQuantity <= 0);
  const canSave = Boolean(values.plantCode && values.binNo) &&
    (type === "OPENING"
      ? Boolean(values.materialId && !categoryOptionsLoading && !categoryOptionsError && categoryOptions.length && openingQuantitySchema.safeParse(values.qty).success)
      : Boolean(selectedCard && !cardsLoading)) &&
    (type === "OPENING" || (configuredTransitType && Number.isFinite(movementQuantity) && movementQuantity > 0)) &&
    conversionSelectionComplete &&
    (type === "OPENING" || !values.truckNo ||
      isInternalTransfer(values.transitType) || isConversion ||
      isValidIndianTruckNumber(values.truckNo)) &&
    !busy &&
    !(type === "OUTWARD" && (transferAccounting?.balanceQtyDelta ?? Number(values.qty)) > available) &&
    !(type === "OUTWARD" && binTransfer && transferWeightInsufficient) &&
    !(type === "OUTWARD" && binTransfer && (!transferAccounting || Boolean(transferAccountingError) || !allocationComplete)) &&
    !(type === "INWARD" && binTransfer && (!selectedPendingTransfer || Number(values.qty) > (selectedPendingTransfer?.pendingQty || 0)));
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
    <button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button>
    <button form="transaction-form" disabled={!canSave} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white disabled:opacity-50">
      {busy ? t("Saving…") : type === "OPENING" ? t("Save Stack Card") : t("Save {type}", { type: t(type) })}
    </button>
  </div>;
  return <Modal title={title} subtitle={type === "OPENING" ? t("Create a Stack Card with its opening balance.") : t("Record a {type} movement. Entered by {name}.", { type: t(type), name: user.fullName })} onClose={onClose} footer={footer}>
    <form id="transaction-form" onSubmit={submit} className="space-y-4">
      <Field label="Plant" required><select required value={values.plantCode} onChange={e => set("plantCode", e.target.value)} className={selectClass}><option value="">{t("Select plant")}</option>{plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}</select></Field>
      {type === "OPENING" && values.plantCode && <div className="grid gap-3 rounded-xl bg-canvas p-3 sm:grid-cols-2"><Info label="Company" value={selectedPlant?.companyName || "—"}/><Info label="Address" value={selectedPlant?.plantAddress || "—"}/></div>}
      {type === "OPENING" ? <Field label="BIN Number" required>
        {rangeBins ? <select required value={values.binNo} onChange={e => set("binNo", e.target.value)} className={selectClass}><option value="">{t("Select BIN")}</option>{rangeBins.map(bin => <option key={bin} value={bin}>{bin}</option>)}</select>
          : <input required type="text" inputMode="text" autoCapitalize="characters" maxLength={24} pattern="[A-Za-z]*[0-9]+" value={values.binNo} onChange={e => set("binNo", e.target.value)} className={inputClass} placeholder={t("e.g. A01")}/>}
        {!rangeBins && ranges.length > 0 && <p className="mt-1 text-[10px] text-slate-400">{t("Large registered ranges use text entry; the server validates the BIN.")}</p>}
      </Field> : <Field label="BIN Number" required>
        <select required disabled={!values.plantCode || cardBinsLoading || Boolean(cardBinsError) || !cardBins.length} value={values.binNo} onChange={e => set("binNo", e.target.value)} className={selectClass}>
          <option value="">{!values.plantCode ? t("Select plant first") : cardBinsLoading ? t("Loading BINs…") : cardBinsError ? t("Unable to load BINs") : !cardBins.length ? t("No Stack Card found. Add a Stack Card first") : t("Select BIN")}</option>
          {cardBins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
        </select>
        {cardBinsError && <p role="alert" className="mt-1 text-xs text-red-600">{cardBinsError.message}</p>}
        {!cardBinsLoading && !cardBinsError && values.plantCode && !cardBins.length && <p role="status" className="mt-1 text-xs text-amber-700">{t("No Stack Card found. Add a Stack Card first")}</p>}
      </Field>}

      {type === "OPENING" ? <>
        <Field label="Material" required><select required value={values.materialId} onChange={e => set("materialId", e.target.value)} className={selectClass}><option value="">{t("Select material")}</option>{materials.map(material => <option key={material._id} value={material._id}>{material.materialCode} · {material.materialName}</option>)}</select></Field>
        {selectedMaterial && <div className="grid gap-3 rounded-xl bg-canvas p-3 sm:grid-cols-3"><Info label="Material code" value={selectedMaterial.materialCode}/><Info label="Qty type" value={selectedMaterial.qtyType}/><Info label="Pack weight" value={`${selectedMaterial.packWeight || 0} kg`}/></div>}
        <Field label="Category" required>
          <select
            required
            disabled={!values.plantCode || categoryOptionsLoading || Boolean(categoryOptionsError) || !categoryOptions.length}
            value={values.categoryId}
            aria-invalid={categoryTouched && !values.categoryId}
            onInvalid={() => setCategoryTouched(true)}
            onChange={event => {
              set("categoryId", event.target.value);
              setCategoryTouched(true);
            }}
            className={selectClass}
          >
            <option value="">
              {!values.plantCode ? t("Select Plant first")
                : categoryOptionsLoading ? t("Loading categories…")
                  : categoryOptionsError ? t("Unable to load categories")
                    : !categoryOptions.length ? t("No categories available")
                      : t("Select category")}
            </option>
            {categoryOptions.map(category => <option key={category._id} value={category._id}>{category.name}</option>)}
          </select>
        </Field>
        {categoryTouched && !values.categoryId && categoryOptions.length > 0 && <p role="alert" className="-mt-3 text-xs text-red-600">{t("Category is required.")}</p>}
        {categoryOptionsError && <p role="alert" className="-mt-3 text-xs text-red-600">{categoryOptionsError.message}</p>}
        {!categoryOptionsLoading && !categoryOptionsError && values.plantCode && !categoryOptions.length &&
          <p role="status" className="-mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {t("No category found for this plant. Please add it in Data Master > Category Master.")}{" "}
            <Link href="/data-master?tab=category" onClick={onClose} className="font-semibold underline">{t("Open Category Master")}</Link>
          </p>}
        {duplicateError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{duplicateError}</p>}
      </> : <>
        {values.binNo && <Field label="Material (Category)" required>
          {type === "OUTWARD" ? (
            <OutwardMaterialCategorySelect
              value={values.stackCardId}
              disabled={cardsLoading || Boolean(cardsError) || !selectableStackCards.length}
              loading={cardsLoading}
              hasError={Boolean(cardsError)}
              cards={selectableStackCards}
              placeholder={cardsLoading ? t("Loading Stack Cards…") : cardsError ? t("Unable to load materials") : !stackCards.length ? t("Create a Stack Card first") : !selectableStackCards.length ? t("No stock available in this BIN") : t("Select material")}
              onChange={value => set("stackCardId", value)}
            />
          ) : (
            <select required value={values.stackCardId} disabled={cardsLoading || Boolean(cardsError) || !stackCards.length} onChange={e => set("stackCardId", e.target.value)} className={selectClass}>
              <option value="">{cardsLoading ? t("Loading Stack Cards…") : cardsError ? t("Unable to load materials") : t("Select material")}</option>
              {stackCards.map(card => {
                const material = cardMaterial(card);
                return <option key={card._id} value={card._id}>{material?.materialCode || ""} · {material?.materialName || t("Material")} ({card.category})</option>;
              })}
            </select>
          )}
          {cardsError && <p role="alert" className="mt-1 text-xs text-red-600">{cardsError.message}</p>}
          {!cardsLoading && !cardsError && !stackCards.length && <p role="status" className="mt-1 text-xs text-amber-700">{t("Create a Stack Card first")}</p>}
          {type === "OUTWARD" && !cardsLoading && !cardsError && stackCards.length > 0 && !selectableStackCards.length && <p role="status" className="mt-1 text-xs text-amber-700">{t("No stock available in this BIN")}</p>}
        </Field>}
        {selectedCard && <div className="grid gap-3 rounded-xl bg-canvas p-3 sm:grid-cols-3">
          <Info label="Material" value={`${transactionMaterial?.materialCode || ""} · ${transactionMaterial?.materialName || "—"}`}/>
          <Info label="Qty type" value={transactionMaterial?.qtyType || selectedCard.qtyType}/>
          <div><p className="text-[10px] font-semibold uppercase text-slate-400">{t("Category")}</p><p className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${type === "OUTWARD" && isDamageCategory(selectedCard.category) ? "font-semibold text-red-600" : ""}`}><LockKeyhole size={13} aria-hidden="true"/>{selectedCard.category}</p></div>
        </div>}
        <Field label="Available Qty"><div aria-readonly="true" className="flex min-h-11 flex-col justify-center rounded-xl border border-line bg-slate-50 px-3 py-2 text-sm font-semibold">
          {stockKey ? <>{fmt(available)} {selectedQtyType || ""}<span className="mt-1 text-[10px] font-normal text-slate-500">{fmt(availableWeightKg)} KG available</span></> : "Select a Stack Card"}
        </div></Field>
      </>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date and time" required><input required type="datetime-local" value={values.dateTime} onChange={e => set("dateTime", e.target.value)} className={inputClass}/></Field>
        {type !== "OPENING" && <Field label="Transit Type" required><select required disabled={!values.plantCode || !selectedCard || transitTypesLoading || Boolean(transitTypeError) || !transitTypes.length} value={values.transitType} onChange={e => set("transitType", e.target.value)} className={selectClass}>
          <option value="">{!values.plantCode || !selectedCard ? t("Select material first") : transitTypesLoading ? t("Loading Transit Types…") : transitTypeError ? t("Could not load Transit Types") : !transitTypes.length ? t("No Transit Type found. Add it in Data Master") : t("Select transit type")}</option>
          {transitTypes.map(option => <option key={option._id} value={option.transitType}>{option.transitType}</option>)}
        </select>
          {transitTypeError && <p role="alert" className="mt-1 text-xs text-red-600">{transitTypeError.message}</p>}
          {!transitTypesLoading && !transitTypeError && selectedCard && !transitTypes.length && <p role="status" className="mt-1 text-xs text-amber-700">{t("No Transit Type found. Add it in Data Master")}</p>}
        </Field>}
        <Field label={type === "OPENING" ? "Opening Stock Qty" : `${type === "INWARD" ? "Inward" : "Outward"} Qty`} required>
          <input required type="number" min={type === "OPENING" ? "0" : "0.001"} max={isConversion ? available : undefined} step="any" value={values.qty} onChange={e => { e.currentTarget.setCustomValidity(""); set("qty", e.target.value); }} onInvalid={type === "OPENING" ? undefined : e => e.currentTarget.setCustomValidity(t(type === "INWARD" ? INVALID_INWARD_QUANTITY : INVALID_OUTWARD_QUANTITY))} className={inputClass}/>
        </Field>
        {isConversion && <>
          <Field label="Conversion Material" required>
            <select required disabled={!conversionMaterials.length} value={values.conversionMaterialId}
              onChange={event => set("conversionMaterialId", event.target.value)} className={selectClass}>
              <option value="">{t("Select conversion material")}</option>
              {conversionMaterials.map(material => <option key={material._id} value={material._id}>
                {material.materialCode} · {material.materialName}
              </option>)}
            </select>
          </Field>
          <Field label="Category" required>
            <select required value={values.conversionCategory}
              onChange={event => set("conversionCategory", event.target.value)} className={selectClass}>
              <option value="">{t("Select category")}</option>
              <option value="Good Stock">{t("Good Stock")}</option>
              <option value="Damage Stock">{t("Damage Stock")}</option>
            </select>
          </Field>
          <Field label="BIN Selection" required>
            <select required disabled={!values.conversionMaterialId || !values.conversionCategory || conversionBinsLoading || Boolean(conversionBinsError) || !conversionBins.length}
              value={values.conversionBinNo} onChange={event => set("conversionBinNo", event.target.value)} className={selectClass}>
              <option value="">{!values.conversionMaterialId || !values.conversionCategory ? t("Select conversion material and category first")
                : conversionBinsLoading ? t("Loading BINs…")
                  : conversionBinsError ? t("Unable to load BINs")
                    : !conversionBins.length ? t("No BIN available")
                      : t("Select BIN")}</option>
              {conversionBins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
            </select>
            {conversionBinsError && <p role="alert" className="mt-1 text-xs text-red-600">{conversionBinsError.message}</p>}
            {!conversionBinsLoading && !conversionBinsError && values.conversionMaterialId && values.conversionCategory && !conversionBins.length &&
              <p role="status" className="mt-1 text-xs text-amber-700">{t("No BIN available")}</p>}
          </Field>
        </>}
        {type === "OUTWARD" && binTransfer && <Field label="Shortage KG">
          <input type="number" min="0" step="any" value={shortageKg} onChange={event => {
            requestId.current = "";
            setShortageKg(event.target.value);
          }} className={inputClass}/>
          {transferAccounting && <p className="mt-1 text-xs text-slate-600">
            Gross: {fmt(transferAccounting.grossWeightKg)} KG · Net transfer: {fmt(transferAccounting.netWeightKg)} KG
          </p>}
        </Field>}
        {type === "INWARD" && binTransfer && <Field label="Pending BIN Transfer" required>
          <select required disabled={!selectedCard || pendingTransfersLoading || Boolean(pendingTransfersError) || !pendingTransfers.length}
            value={transferOutwardId}
            onChange={event => {
              const transferId = event.target.value;
              const transfer = pendingTransfers.find(item => item._id === transferId);
              requestId.current = "";
              setTransferOutwardId(transferId);
              if (transfer) set("qty", String(transfer.pendingQty));
            }} className={selectClass}>
            <option value="">{pendingTransfersLoading ? t("Loading pending transfers…") : pendingTransfersError ? t("Unable to load pending transfers") : t("Select pending transfer")}</option>
            {pendingTransfers.map(transfer => <option key={transfer._id} value={transfer._id}>
              FROM BIN - {transfer.sourceBinNo} · {fmt(transfer.pendingQty)} {selectedQtyType || ""}
            </option>)}
          </select>
          {pendingTransfersError && <p role="alert" className="mt-1 text-xs text-red-600">{pendingTransfersError.message}</p>}
          {!pendingTransfersLoading && !pendingTransfersError && !pendingTransfers.length && <p role="status" className="mt-1 text-xs text-amber-700">{t("No pending BIN transfers are available for this material and category.")}</p>}
          {selectedPendingTransfer && <p className="mt-1 text-xs font-semibold text-forest">FROM BIN - {selectedPendingTransfer.sourceBinNo} · {fmt(selectedPendingTransfer.pendingQty)} {selectedQtyType || ""} pending</p>}
        </Field>}
        {type !== "OPENING" && !binTransfer && !isConversion && (
          <TruckNumberField
            disabled={Boolean(values.transitType && isInternalTransfer(values.transitType))}
            value={values.truckNo}
            stackCardId={values.stackCardId}
            onChange={value => set("truckNo", value)}
          />
        )}
        {type !== "OPENING" && !binTransfer && !isConversion && <Field label="Document No."><input disabled={Boolean(values.transitType && isInternalTransfer(values.transitType))} value={values.documentNo} onChange={e => set("documentNo", e.target.value)} className={`${inputClass} disabled:bg-slate-100 disabled:text-slate-400`}/></Field>}
      </div>
      {type === "OUTWARD" && binTransfer && <section className="space-y-3 rounded-xl border border-line bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-semibold">{t("TO BIN")}</h3><p className="text-xs text-slate-500">{t("Choose destination BINs or save this as a pending transfer.")}</p></div>
          <button type="button" disabled={destinationCardsLoading || Boolean(destinationCardsError) || !destinationCards.length}
            onClick={addDestinationAllocation} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-50">
            <Plus size={15}/>{t("Add destination")}
          </button>
        </div>
        {destinationCardsLoading && <p role="status" className="text-xs text-slate-500">{t("Loading active destination BINs…")}</p>}
        {destinationCardsError && <p role="alert" className="text-xs text-red-600">{destinationCardsError.message}</p>}
        {!destinationCardsLoading && !destinationCardsError && !destinationCards.length && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("No matching active destination Stack Cards are available.")}</p>}
        {destinationAllocations.map((allocation, index) => {
          const usedElsewhere = new Set(destinationAllocations.filter((_, row) => row !== index).map(item => item.destinationStackCardId));
          return <div key={index} className="grid gap-2 rounded-lg bg-canvas p-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,.55fr)_auto]">
            <Field label="Destination BIN" required><select required value={allocation.destinationStackCardId}
              onChange={event => updateDestinationAllocation(index, { destinationStackCardId: event.target.value })}
              className={selectClass}>
              <option value="">{t("Select destination BIN")}</option>
              {destinationCards.filter(card => !usedElsewhere.has(card._id) || card._id === allocation.destinationStackCardId)
                .map(card => <option key={card._id} value={card._id}>{card.binNo}</option>)}
            </select></Field>
            <Field label={`Move Qty (${selectedQtyType || ""})`} required><input required type="number" min="0.001" max={transferMoveQty || undefined} step="any" value={allocation.qty}
              onChange={event => {
                const value = event.target.value;
                updateDestinationAllocation(index, {
                  qty: value && Number(value) > transferMoveQty ? String(transferMoveQty) : value
                });
              }} className={inputClass}/></Field>
            <button type="button" onClick={() => removeDestinationAllocation(index)} aria-label={t("Remove destination")}
              className="grid h-11 w-11 place-items-center self-end rounded-lg border border-line text-red-600"><Trash2 size={16}/></button>
          </div>;
        })}
        <div className="flex flex-wrap justify-between gap-2 rounded-lg bg-canvas px-3 py-2 text-xs">
          <span>{t("Total Outward Qty")}: <strong>{fmt(transferQty || 0)} {selectedQtyType || ""}</strong></span>
          <span>{t("Total Allocated")}: <strong>{fmt(allocationTotal)} {selectedQtyType || ""}</strong></span>
          <span>{t("Remaining")}: <strong>{fmt(Math.max(0, transferMoveQty - allocationTotal))} {selectedQtyType || ""}</strong></span>
        </div>
        {destinationAllocations.length > 0 && !allocationComplete && <p role="alert" className="text-xs font-medium text-red-700">{t("Destination allocations must exactly match the Move Qty.")}</p>}
        {destinationAllocations.length === 0 && <p role="status" className="text-xs text-amber-700">{t("Add at least one destination BIN and allocate the Move Qty.")}</p>}
      </section>}
      {hasInvalidMovementQuantity
        ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{t(type === "INWARD" ? INVALID_INWARD_QUANTITY : INVALID_OUTWARD_QUANTITY)}</p>
        : type === "OUTWARD" && (transferAccounting?.balanceQtyDelta ?? movementQuantity) > available && values.qty && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{t(INVALID_OUTWARD_QUANTITY)}</p>}
      {transferAccountingError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{t(transferAccountingError)}</p>}
      {type === "OUTWARD" && binTransfer && transferWeightInsufficient &&
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
          {t("Insufficient source BIN weight: {required} KG required, {available} KG available.", {
            required: fmt(transferAccounting?.grossWeightKg || 0),
            available: fmt(availableWeightKg)
          })}
        </p>}
      {!materials.length && values.plantCode && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("No active materials are set up for this plant.")}</p>}
      {type === "OPENING" && !ranges.length && values.plantCode && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("No BIN ranges are set up for this plant.")}</p>}
    </form>
  </Modal>;
}
function OutwardMaterialCategorySelect({
  value,
  disabled,
  loading,
  hasError,
  cards,
  placeholder,
  onChange
}: {
  value: string;
  disabled: boolean;
  loading: boolean;
  hasError: boolean;
  cards: StackCard[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const listboxId = "outward-material-category-listbox";
  const selected = cards.find(card => card._id === value);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (disabled || loading || hasError) setOpen(false);
  }, [disabled, loading, hasError]);

  function labelFor(card: StackCard) {
    const material = cardMaterial(card);
    return `${material?.materialCode || ""} · ${material?.materialName || t("Material")} (${card.category})`;
  }

  function selectCard(cardId: string) {
    onChange(cardId);
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        const currentIndex = cards.findIndex(card => card._id === value);
        setActiveIndex(currentIndex >= 0 ? currentIndex : 0);
      } else if (cards.length) {
        setActiveIndex(index => (index + 1) % cards.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        const currentIndex = cards.findIndex(card => card._id === value);
        setActiveIndex(currentIndex >= 0 ? currentIndex : cards.length - 1);
      } else if (cards.length) {
        setActiveIndex(index => (index <= 0 ? cards.length - 1 : index - 1));
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open && activeIndex >= 0 && cards[activeIndex]) {
        selectCard(cards[activeIndex]._id);
      } else {
        setOpen(current => !current);
        const currentIndex = cards.findIndex(card => card._id === value);
        setActiveIndex(currentIndex >= 0 ? currentIndex : -1);
      }
    }
  }

  const selectedIsDamage = Boolean(selected && isDamageCategory(selected.category));
  const activeOptionId = open && activeIndex >= 0 && cards[activeIndex]
    ? `${listboxId}-option-${cards[activeIndex]._id}`
    : undefined;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-required="true"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen(current => !current);
          const currentIndex = cards.findIndex(card => card._id === value);
          setActiveIndex(currentIndex >= 0 ? currentIndex : -1);
        }}
        onKeyDown={handleKeyDown}
        className={`${selectClass} flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 ${selectedIsDamage ? "font-medium text-red-600" : selected ? "text-ink" : "text-slate-500"}`}
      >
        <span className="truncate">{selected ? labelFor(selected) : placeholder}</span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true"/>
      </button>
      {open && cards.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-xl border border-line bg-white py-1 shadow-lg"
        >
          {cards.map((card, index) => {
            const isSelected = card._id === value;
            const isActive = index === activeIndex;
            const isDamage = isDamageCategory(card.category);
            return (
              <li
                key={card._id}
                id={`${listboxId}-option-${card._id}`}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectCard(card._id)}
                className={`flex min-h-11 cursor-pointer items-center px-3 py-2 text-sm transition-colors ${isDamage ? "font-medium text-red-600" : "text-ink"} ${isActive || isSelected ? "bg-canvas" : "bg-white"} hover:bg-canvas`}
              >
                <span className="truncate">{labelFor(card)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
function Info({ label, value }: { label: string; value: string }) { const { t } = useI18n(); return <div><p className="text-[10px] font-semibold uppercase text-slate-400">{t(label)}</p><p className="mt-1 text-xs font-medium">{value}</p></div>; }
