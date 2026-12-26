"use client";
import useSWR from "swr";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, fetcher, fmt } from "@/lib/client";
import { adjustLastTransferAllocation, calculateBinTransfer } from "@/lib/binTransfer";
import { convertQuantity } from "@/lib/weightCalc";
import { Material, StackCard, StockOptions, TransitTypeRecord, Tx } from "@/types";
import { isBinToBinTransfer, isConversionMaterialAllowed, isInternalTransfer, normalizeTransitType } from "@/lib/transitType";
import { isConversionDestination, isConversionTransaction } from "@/lib/transactionDeletion";
import { isMaterialAssignedToPlant } from "@/lib/materialPlants";
import { useStockOptions } from "@/hooks/useStock";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
import TruckNumberField from "@/components/inventory/TruckNumberField";
import { isValidIndianTruckNumber, INDIAN_TRUCK_NUMBER_MESSAGE } from "@/lib/vehicleRegistration";

function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function getMaterial(transaction: Tx): Material | null {
  return typeof transaction.materialId === "object" ? transaction.materialId : null;
}

type DestinationAllocation = { destinationStackCardId: string; qty: string };
type BinResult = { bins: string[] };
type CardResult = { items: StackCard[] };
type PendingTransfer = { _id: string; sourceBinNo: string; pendingQty: number; qty: number };
type TransferEditData = {
  items: StackCard[];
  allocations: Array<{ destinationStackCardId: string; qty: number }>;
};

type ConversionPairTx = Tx & { conversionStackCardId?: string };

function ConversionEditLoader({ transaction, options, onClose, onSaved }: { transaction: Tx; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const isInward = isConversionDestination(transaction);
  const pairKey = isInward ? `/api/transactions/${encodeURIComponent(transaction._id)}` : null;
  const { data, error, isLoading } = useSWR<{ item: ConversionPairTx }>(pairKey, fetcher);
  const outward = isInward ? data?.item : (transaction as ConversionPairTx);

  if (isInward && (isLoading || !outward)) {
    return <Modal title={t("Edit {type} entry", { type: t("CONVERSION") })} subtitle={`${transaction.plantCode} · ${transaction.binNo}`} onClose={onClose} wide footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button></div>}>
      {error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error.message}</p> : <p className="py-6 text-center text-sm text-slate-500">{t("Loading conversion details…")}</p>}
    </Modal>;
  }
  return <ConversionTransactionEditForm transaction={outward!} options={options} onClose={onClose} onSaved={onSaved}/>;
}

function ConversionTransactionEditForm({ transaction, options: suppliedOptions, onClose, onSaved }: { transaction: ConversionPairTx; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const { data: loadedOptions } = useStockOptions("inventory");
  const options = suppliedOptions || loadedOptions;
  const currentMaterial = getMaterial(transaction);
  const currentMaterialId = currentMaterial?._id || (typeof transaction.materialId === "string" ? transaction.materialId : "");
  const initialConversionMaterialId = typeof transaction.conversionMaterialId === "object"
    ? transaction.conversionMaterialId._id
    : (transaction.conversionMaterialId || "");
  const [values, setValues] = useState({
    binNo: transaction.binNo,
    stackCardId: transaction.stackCardId || "",
    dateTime: localDateTime(transaction.dateTime),
    qty: String(transaction.qty),
    conversionMaterialId: initialConversionMaterialId,
    conversionBinNo: transaction.conversionBinNo || "",
    conversionStackCardId: transaction.conversionStackCardId || ""
  });
  const [busy, setBusy] = useState(false);

  const binsKey = `/api/stack-cards?view=bins&plantCode=${encodeURIComponent(transaction.plantCode)}`;
  const { data: binData, error: binError, isLoading: binsLoading } = useSWR<BinResult>(binsKey, fetcher);
  const bins = binData?.bins || [];
  const cardKey = values.binNo
    ? `/api/stack-cards?plantCode=${encodeURIComponent(transaction.plantCode)}&binNo=${encodeURIComponent(values.binNo)}`
    : null;
  const { data: cardData, error: cardError, isLoading: cardsLoading } = useSWR<CardResult>(cardKey, fetcher);
  const cards = cardData?.items || [];
  const selectedCard = cards.find(card => card._id === values.stackCardId);
  const selectedMaterial = selectedCard && typeof selectedCard.materialId === "object" ? selectedCard.materialId : currentMaterial;
  const selectedSourceMaterialId = selectedCard
    ? String(typeof selectedCard.materialId === "object" ? selectedCard.materialId._id : selectedCard.materialId)
    : currentMaterialId;

  useEffect(() => {
    if (cardsLoading || cardError || cards.some(card => card._id === values.stackCardId)) return;
    const matching = cards.find(card => card._id === transaction.stackCardId) || cards.find(card =>
      String(typeof card.materialId === "object" ? card.materialId._id : card.materialId) === currentMaterialId
    );
    if (matching) setValues(current => ({ ...current, stackCardId: matching._id }));
  }, [cardError, cards, cardsLoading, currentMaterialId, transaction.stackCardId, values.stackCardId]);

  const plantMaterials = (options?.materials || []).filter(material =>
    isMaterialAssignedToPlant(material, transaction.plantCode) && material.active !== false
  );
  const conversionMaterials = plantMaterials.filter(material =>
    isConversionMaterialAllowed(selectedSourceMaterialId, material._id)
  );
  const selectedConversionMaterial = conversionMaterials.find(material => material._id === values.conversionMaterialId) ||
    (typeof transaction.conversionMaterialId === "object" && transaction.conversionMaterialId._id === values.conversionMaterialId
      ? transaction.conversionMaterialId
      : undefined);

  const conversionBinsKey = values.conversionMaterialId
    ? `/api/stack-cards?view=bins&plantCode=${encodeURIComponent(transaction.plantCode)}&materialId=${encodeURIComponent(values.conversionMaterialId)}`
    : null;
  const { data: conversionBinsData, error: conversionBinsError, isLoading: conversionBinsLoading } =
    useSWR<BinResult>(conversionBinsKey, fetcher);
  const conversionBins = conversionBinsData?.bins || [];

  const conversionCardKey = values.conversionBinNo
    ? `/api/stack-cards?plantCode=${encodeURIComponent(transaction.plantCode)}&binNo=${encodeURIComponent(values.conversionBinNo)}`
    : null;
  const { data: conversionCardData, error: conversionCardError, isLoading: conversionCardsLoading } =
    useSWR<CardResult>(conversionCardKey, fetcher);
  const conversionCards = (conversionCardData?.items || []).filter(card => {
    const matId = typeof card.materialId === "object" ? card.materialId._id : card.materialId;
    return String(matId) === values.conversionMaterialId;
  });

  useEffect(() => {
    if (!conversionCards.length || conversionCards.some(card => card._id === values.conversionStackCardId)) return;
    const preferred = conversionCards.find(card => card._id === transaction.conversionStackCardId) || conversionCards[0];
    if (preferred) setValues(current => ({ ...current, conversionStackCardId: preferred._id }));
  }, [conversionCards, transaction.conversionStackCardId, values.conversionStackCardId]);

  const quantity = Number(values.qty);
  const convertedPreview = useMemo(() => {
    if (!selectedMaterial || !selectedConversionMaterial || !Number.isFinite(quantity) || quantity <= 0) {
      return { value: null as number | null, error: "" };
    }
    try {
      return { value: convertQuantity(quantity, selectedMaterial, selectedConversionMaterial), error: "" };
    } catch (error) {
      return { value: null, error: error instanceof Error ? error.message : t("Cannot convert this material quantity.") };
    }
  }, [quantity, selectedConversionMaterial, selectedMaterial, t]);

  const canSubmit = !busy &&
    !binsLoading && !binError &&
    !cardsLoading && !cardError &&
    !conversionBinsLoading && !conversionBinsError &&
    !conversionCardsLoading && !conversionCardError &&
    Boolean(selectedCard && selectedMaterial && selectedConversionMaterial) &&
    Number.isFinite(quantity) && quantity > 0 &&
    Boolean(values.conversionBinNo && conversionBins.includes(values.conversionBinNo)) &&
    (!conversionCards.length || Boolean(values.conversionStackCardId)) &&
    !convertedPreview.error;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedCard || !selectedMaterial || !selectedConversionMaterial) {
      toast.error(t("Select a conversion material and an available BIN."));
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast.error(t("Enter a valid outward quantity."));
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      if (selectedCard._id !== transaction.stackCardId) payload.stackCardId = selectedCard._id;
      const dateTime = new Date(values.dateTime);
      if (Number.isNaN(dateTime.getTime())) throw new Error(t("Enter a valid date and time."));
      if (dateTime.getTime() !== new Date(transaction.dateTime).getTime()) payload.dateTime = dateTime.toISOString();
      if (quantity !== transaction.qty) payload.qty = quantity;
      if (values.conversionMaterialId !== initialConversionMaterialId) payload.conversionMaterialId = values.conversionMaterialId;
      if (values.conversionBinNo !== (transaction.conversionBinNo || "")) payload.conversionBinNo = values.conversionBinNo;
      if (values.conversionStackCardId && values.conversionStackCardId !== (transaction.conversionStackCardId || "")) {
        payload.conversionStackCardId = values.conversionStackCardId;
      }
      if (!Object.keys(payload).length) {
        toast.error(t("No entry changes were provided."));
        return;
      }
      await api(`/api/transactions/${encodeURIComponent(transaction._id)}`, "PATCH", payload);
      toast.success(t("Entry updated."));
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not update entry."));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={t("Edit {type} entry", { type: t("CONVERSION") })} subtitle={`${transaction.plantCode} · ${transaction.binNo}`} onClose={onClose} wide footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="conversion-transaction-edit" disabled={!canSubmit} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save changes")}</button></div>}>
    <form id="conversion-transaction-edit" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="BIN Number" required>
        <select required disabled={binsLoading || Boolean(binError)} value={values.binNo} onChange={event => setValues(current => ({ ...current, binNo: event.target.value, stackCardId: "" }))} className={selectClass}>
          <option value="">{binsLoading ? t("Loading BINs…") : t("Select BIN")}</option>
          {bins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
        </select>
        {binError && <p role="alert" className="mt-1 text-xs text-red-600">{binError.message}</p>}
      </Field>
      <Field label="Material (Category)" required>
        <select required disabled={!values.binNo || cardsLoading || Boolean(cardError) || !cards.length} value={values.stackCardId}
          onChange={event => setValues(current => ({ ...current, stackCardId: event.target.value }))} className={selectClass}>
          <option value="">{cardsLoading ? t("Loading Stack Cards…") : t("Select material")}</option>
          {cards.map(card => {
            const material = typeof card.materialId === "object" ? card.materialId : null;
            return <option key={card._id} value={card._id}>{material?.materialCode || ""} · {material?.materialName || t("Material")} ({card.category})</option>;
          })}
        </select>
        {cardError && <p role="alert" className="mt-1 text-xs text-red-600">{cardError.message}</p>}
      </Field>
      <Field label="Date and time" required>
        <input required type="datetime-local" value={values.dateTime} onChange={event => setValues(current => ({ ...current, dateTime: event.target.value }))} className={inputClass}/>
      </Field>
      <Field label="Transit Type" required>
        <input disabled value={transaction.transitType || "CONVERSION"} className={`${inputClass} bg-slate-100 text-slate-500`}/>
      </Field>
      <Field label={`Outward Qty${selectedMaterial ? ` (${selectedMaterial.qtyType})` : ""}`} required>
        <input required min="0.001" step="any" type="number" value={values.qty} onChange={event => setValues(current => ({ ...current, qty: event.target.value }))} className={inputClass}/>
      </Field>
      <Field label="Conversion Material" required>
        <select required disabled={!conversionMaterials.length} value={values.conversionMaterialId}
          onChange={event => setValues(current => ({ ...current, conversionMaterialId: event.target.value, conversionBinNo: "", conversionStackCardId: "" }))} className={selectClass}>
          <option value="">{t("Select conversion material")}</option>
          {conversionMaterials.map(material => <option key={material._id} value={material._id}>{material.materialCode} · {material.materialName}</option>)}
        </select>
      </Field>
      <Field label="BIN Selection" required>
        <select required disabled={!values.conversionMaterialId || conversionBinsLoading || Boolean(conversionBinsError) || !conversionBins.length}
          value={values.conversionBinNo}
          onChange={event => setValues(current => ({ ...current, conversionBinNo: event.target.value, conversionStackCardId: "" }))} className={selectClass}>
          <option value="">{!values.conversionMaterialId ? t("Select conversion material first")
            : conversionBinsLoading ? t("Loading BINs…")
              : conversionBinsError ? t("Unable to load BINs")
                : !conversionBins.length ? t("No BINs available for this conversion material")
                  : t("Select BIN")}</option>
          {conversionBins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
        </select>
        {conversionBinsError && <p role="alert" className="mt-1 text-xs text-red-600">{conversionBinsError.message}</p>}
      </Field>
      <Field label="Target Category" required>
        <select required disabled={!values.conversionBinNo || conversionCardsLoading || Boolean(conversionCardError) || !conversionCards.length}
          value={values.conversionStackCardId}
          onChange={event => setValues(current => ({ ...current, conversionStackCardId: event.target.value }))} className={selectClass}>
          <option value="">{conversionCardsLoading ? t("Loading Stack Cards…") : t("Select category")}</option>
          {conversionCards.map(card => <option key={card._id} value={card._id}>{card.category}</option>)}
        </select>
        {conversionCardError && <p role="alert" className="mt-1 text-xs text-red-600">{conversionCardError.message}</p>}
      </Field>
      {convertedPreview.value !== null && selectedConversionMaterial && (
        <p className="rounded-xl bg-canvas px-3 py-2 text-xs text-slate-600 sm:col-span-2">
          {t("Converted Qty")}: <strong>{fmt(convertedPreview.value)} {selectedConversionMaterial.qtyType}</strong>
        </p>
      )}
      {convertedPreview.error && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 sm:col-span-2">{convertedPreview.error}</p>
      )}
    </form>
  </Modal>;
}

export default function TransactionEditModal({ transaction, options, onClose, onSaved }: { transaction: Tx; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  if (isConversionTransaction(transaction)) {
    return <ConversionEditLoader transaction={transaction} options={options} onClose={onClose} onSaved={onSaved}/>;
  }
  return <StandardTransactionEditModal transaction={transaction} onClose={onClose} onSaved={onSaved}/>;
}

function StandardTransactionEditModal({ transaction, onClose, onSaved }: { transaction: Tx; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const currentMaterial = getMaterial(transaction);
  const currentMaterialId = currentMaterial?._id || (typeof transaction.materialId === "string" ? transaction.materialId : "");
  const [values, setValues] = useState({
    binNo: transaction.binNo,
    stackCardId: "",
    dateTime: localDateTime(transaction.dateTime),
    qty: String(transaction.qty),
    transitType: transaction.transitType || "",
    truckNo: transaction.transferOutwardId && transaction.type === "OUTWARD"
      ? transaction.transferVehicleNo || ""
      : transaction.truckNo || "",
    documentNo: transaction.transferOutwardId && transaction.type === "OUTWARD"
      ? transaction.transferDocumentNo || ""
      : transaction.documentNo || "",
    transferVehicleNo: transaction.transferVehicleNo || transaction.truckNo || "",
    transferDocumentNo: transaction.transferDocumentNo || "",
    shortageKg: String(transaction.shortageKg || 0)
  });
  const binTransfer = transaction.type === "OUTWARD" && isBinToBinTransfer(values.transitType);
  const binTransferInward = transaction.type === "INWARD" && isBinToBinTransfer(values.transitType);
  const [transferOutwardId, setTransferOutwardId] = useState(
    transaction.type === "INWARD" && transaction.transferOutwardId && isBinToBinTransfer(transaction.transitType || "")
      ? transaction.transferOutwardId
      : ""
  );
  const [quantityChanged, setQuantityChanged] = useState(false);
  const [destinationAllocations, setDestinationAllocations] = useState<DestinationAllocation[]>([]);
  const [busy, setBusy] = useState(false);
  const allocationLoadedKey = useRef("");
  const previousMoveQty = useRef<number | null>(null);
  const binsKey = `/api/stack-cards?view=bins&plantCode=${encodeURIComponent(transaction.plantCode)}`;
  const { data: binData, error: binError, isLoading: binsLoading } = useSWR<BinResult>(binsKey, fetcher);
  const bins = binData?.bins || [];
  const cardKey = values.binNo
    ? `/api/stack-cards?plantCode=${encodeURIComponent(transaction.plantCode)}&binNo=${encodeURIComponent(values.binNo)}`
    : null;
  const { data: cardData, error: cardError, isLoading: cardsLoading } = useSWR<CardResult>(cardKey, fetcher);
  const cards = cardData?.items || [];
  const selectedCard = cards.find(card => card._id === values.stackCardId);
  const selectedMaterial = selectedCard && typeof selectedCard.materialId === "object" ? selectedCard.materialId : currentMaterial;
  const selectedStackCardId = selectedCard?._id || "";
  const transferEditKey = binTransfer
    ? `/api/bin-transfers?view=edit&plantCode=${encodeURIComponent(transaction.plantCode)}&outwardTransactionId=${encodeURIComponent(transaction._id)}&sourceStackCardId=${encodeURIComponent(selectedStackCardId)}`
    : null;
  const { data: transferEditData, error: transferEditError, isLoading: transferEditLoading } =
    useSWR<TransferEditData>(transferEditKey, fetcher);
  const destinationCards = transferEditData?.items || [];
  const pendingTransfersKey = binTransferInward && selectedStackCardId
    ? `/api/bin-transfers?view=pending&plantCode=${encodeURIComponent(transaction.plantCode)}&destinationStackCardId=${encodeURIComponent(selectedStackCardId)}`
    : null;
  const { data: pendingTransferData, error: pendingTransferError, isLoading: pendingTransferLoading } =
    useSWR<{ items: PendingTransfer[] }>(pendingTransfersKey, fetcher);
  const pendingTransfers = pendingTransferData?.items || [];
  useEffect(() => {
    if (transferEditData && transferEditKey && allocationLoadedKey.current !== transferEditKey) {
      setDestinationAllocations(transferEditData.allocations.map(item => ({
        destinationStackCardId: item.destinationStackCardId,
        qty: String(item.qty)
      })));
      allocationLoadedKey.current = transferEditKey;
    }
  }, [transferEditData, transferEditKey]);
  useEffect(() => {
    if (cardsLoading || cardError || cards.some(card => card._id === values.stackCardId)) return;
    const matching = cards.find(card =>
      String(typeof card.materialId === "object" ? card.materialId._id : card.materialId) === currentMaterialId
    );
    if (matching) setValues(current => ({ ...current, stackCardId: matching._id }));
  }, [cardError, cards, cardsLoading, currentMaterialId, values.stackCardId]);
  const transitTypesKey = transaction.type !== "OPENING" && selectedMaterial
    ? `/api/transit-types?for=inventory&plantCode=${encodeURIComponent(transaction.plantCode)}&materialId=${encodeURIComponent(selectedMaterial._id)}&inventoryType=${transaction.type}`
    : null;
  const { data: transitTypeData, error: transitTypeError, isLoading: transitTypesLoading } = useSWR<{ items: TransitTypeRecord[] }>(transitTypesKey, fetcher);
  const configuredTransitTypes = transitTypeData?.items || [];
  const transitTypes = [
    ...configuredTransitTypes.map(item => ({ _id: item._id, transitType: item.transitType })),
  ];
  useEffect(() => {
    if (transitTypes.length === 1 && !values.transitType) {
      setValues(current => ({ ...current, transitType: transitTypes[0].transitType }));
    } else if (
      values.transitType &&
      !transitTypes.some(option =>
        normalizeTransitType(option.transitType) === normalizeTransitType(values.transitType)
      )
    ) {
      setValues(current => ({ ...current, transitType: "" }));
    }
  }, [transitTypes, values.transitType]);
  const internalTransfer = Boolean(values.transitType && isInternalTransfer(values.transitType));
  const materialChanged = Boolean(selectedMaterial && currentMaterialId !== selectedMaterial._id);
  const conversion = useMemo(() => {
    if (!materialChanged || !currentMaterial || !selectedMaterial) return { quantity: transaction.qty, error: "" };
    try { return { quantity: convertQuantity(transaction.qty, currentMaterial, selectedMaterial), error: "" }; }
    catch (error) { return { quantity: transaction.qty, error: error instanceof Error ? error.message : "Cannot convert this material quantity." }; }
  }, [currentMaterial, materialChanged, selectedMaterial, transaction.qty]);
  const quantity = quantityChanged ? Number(values.qty) : conversion.quantity;
  let transferAccounting: ReturnType<typeof calculateBinTransfer> | null = null;
  let transferAccountingError = "";
  if (binTransfer && selectedMaterial && Number.isFinite(quantity) && quantity > 0) {
    try { transferAccounting = calculateBinTransfer(quantity, Number(values.shortageKg), selectedMaterial.qtyType, selectedMaterial.packWeight); }
    catch (error) { transferAccountingError = error instanceof Error ? error.message : t("Invalid shortage."); }
  }
  const moveQty = transferAccounting?.moveQty || 0;
  useEffect(() => {
    if (!binTransfer || moveQty <= 0) {
      previousMoveQty.current = moveQty;
      return;
    }
    const previous = previousMoveQty.current;
    if (previous !== null && previous !== moveQty) {
      setDestinationAllocations(current => {
        if (!current.length) return current;
        const index = current.length - 1;
        return current.map((allocation, row) => row === index
          ? { ...allocation, qty: String(Number(allocation.qty) + moveQty - previous) }
          : allocation);
      });
    }
    previousMoveQty.current = moveQty;
  }, [binTransfer, moveQty]);
  const allocationTotal = destinationAllocations.reduce((total, item) => total + (Number(item.qty) || 0), 0);
  const allocationComplete = !destinationAllocations.length || (
    destinationAllocations.every(item => item.destinationStackCardId && Number.isFinite(Number(item.qty)) &&
      Number(item.qty) > 0 && Number(item.qty) <= moveQty) &&
    Math.abs(allocationTotal - moveQty) < 1e-8
  );

  function chooseBin(binNo: string) {
    setQuantityChanged(false);
    setValues(current => ({ ...current, binNo, stackCardId: "" }));
  }

  function updateAllocation(index: number, patch: Partial<DestinationAllocation>) {
    setDestinationAllocations(current => current.map((allocation, row) =>
      row === index ? { ...allocation, ...patch } : allocation
    ));
  }

  function chooseTransitType(transitType: string) {
    const wasBinTransfer = isBinToBinTransfer(values.transitType);
    const becomesBinTransfer = isBinToBinTransfer(transitType);
    setValues(current => ({
      ...current,
      transitType,
      ...(becomesBinTransfer || wasBinTransfer
        ? {
          truckNo: "",
          documentNo: "",
          transferVehicleNo: "",
          transferDocumentNo: "",
          ...(!becomesBinTransfer ? { shortageKg: "0" } : {})
        }
        : transitType && isInternalTransfer(transitType)
          ? { truckNo: "", documentNo: "" }
          : {})
    }));
    if (wasBinTransfer && !becomesBinTransfer) {
      allocationLoadedKey.current = "";
      previousMoveQty.current = null;
      setDestinationAllocations([]);
      if (transaction.type === "INWARD") setTransferOutwardId("");
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedMaterial) {
      toast.error(t("Choose an active material."));
      return;
    }
    if (!binTransfer && !binTransferInward && values.truckNo &&
        !isInternalTransfer(values.transitType) &&
        !isValidIndianTruckNumber(values.truckNo)) {
      toast.error(t(INDIAN_TRUCK_NUMBER_MESSAGE));
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {};
      if (!selectedStackCardId) throw new Error(t("Select a Stack Card."));
      if (selectedStackCardId !== transaction.stackCardId) payload.stackCardId = selectedStackCardId;
      const dateTime = new Date(values.dateTime);
      if (dateTime.getTime() !== new Date(transaction.dateTime).getTime()) payload.dateTime = dateTime.toISOString();
      if (quantityChanged || materialChanged || selectedStackCardId !== transaction.stackCardId) payload.qty = quantity;
      if (transaction.type === "INWARD") {
        const nextTransferOutwardId = binTransferInward ? transferOutwardId : "";
        if (nextTransferOutwardId !== (transaction.transferOutwardId || "")) {
          payload.transferOutwardId = nextTransferOutwardId || null;
        }
      }
      if (binTransfer) {
        if (Number(values.shortageKg) !== Number(transaction.shortageKg || 0)) payload.shortageKg = Number(values.shortageKg);
        if (values.transferVehicleNo !== (transaction.transferVehicleNo || "")) payload.transferVehicleNo = values.transferVehicleNo;
        if (values.transferDocumentNo !== (transaction.transferDocumentNo || "")) payload.transferDocumentNo = values.transferDocumentNo;
        if (transferEditData) {
          const nextAllocations = adjustLastTransferAllocation(moveQty,
            destinationAllocations.map(item => ({ ...item, qty: Number(item.qty) })));
          const currentAllocations = transferEditData.allocations.map(item => ({
            destinationStackCardId: item.destinationStackCardId, qty: item.qty
          }));
          if (JSON.stringify(nextAllocations) !== JSON.stringify(currentAllocations)) {
            payload.destinationAllocations = nextAllocations;
          }
        }
      } else if (!binTransferInward) {
        if (values.truckNo !== (transaction.truckNo || "")) payload.truckNo = values.truckNo;
        if (values.documentNo !== (transaction.documentNo || "")) payload.documentNo = values.documentNo;
      }
      if (values.transitType !== (transaction.transitType || "")) payload.transitType = values.transitType;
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

  return <Modal title={t("Edit {type} entry", { type: t(transaction.type) })} subtitle={`${transaction.plantCode} · ${transaction.binNo}`} onClose={onClose} wide footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button>  <button form="transaction-edit" disabled={busy || binsLoading || Boolean(binError) || cardsLoading || Boolean(cardError) || !selectedCard || !selectedMaterial || Boolean(conversion.error) || (binTransfer && (transferEditLoading || Boolean(transferEditError) || !transferAccounting || Boolean(transferAccountingError) || !allocationComplete)) || (binTransferInward && !transferOutwardId)} className="min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t("Save changes")}</button></div>}>
    <form id="transaction-edit" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
      <Field label="BIN Number" required>
        <select required disabled={binsLoading || Boolean(binError)} value={values.binNo} onChange={event => chooseBin(event.target.value)} className={selectClass}>
          <option value="">{binsLoading ? t("Loading BINs…") : t("Select BIN")}</option>
          {bins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
        </select>
        {binError && <p role="alert" className="mt-1 text-xs text-red-600">{binError.message}</p>}
      </Field>
      <Field label="Material" required>
        <select required disabled={!values.binNo || cardsLoading || Boolean(cardError) || !cards.length} value={values.stackCardId}
          onChange={event => { setQuantityChanged(false); setValues(current => ({ ...current, stackCardId: event.target.value })); }} className={selectClass}>
          <option value="">{cardsLoading ? t("Loading Stack Cards…") : t("Select material")}</option>
          {cards.map(card => {
            const material = typeof card.materialId === "object" ? card.materialId : null;
            return <option key={card._id} value={card._id}>{material?.materialCode || ""} · {material?.materialName || t("Material")}</option>;
          })}
        </select>
        {cardError && <p role="alert" className="mt-1 text-xs text-red-600">{cardError.message}</p>}
        {!cardsLoading && !cardError && values.binNo && !cards.length &&
          <p role="status" className="mt-1 text-xs text-amber-700">{t("No matching Stack Card found.")}</p>}
      </Field>
      <Field label="Date and time" required>
        <input required type="datetime-local" value={values.dateTime} onChange={event => setValues(current => ({ ...current, dateTime: event.target.value }))} className={inputClass}/>
      </Field>
      {transaction.type !== "OPENING" && <Field label="Transit Type" required>
        <select required disabled={transitTypesLoading || Boolean(transitTypeError)} value={normalizeTransitType(values.transitType)}
          onChange={event => chooseTransitType(event.target.value)} className={selectClass}>
          <option value="">{transitTypesLoading ? t("Loading…") : t("Select transit type")}</option>
          {transitTypes.map(option => <option key={option._id} value={normalizeTransitType(option.transitType)}>{option.transitType.toUpperCase()}</option>)}
        </select>
        {transitTypeError && <p role="alert" className="mt-1 text-xs text-red-600">{transitTypeError.message}</p>}
      </Field>}
      <Field label={`${transaction.type === "INWARD" ? "Inward" : "Outward"} Qty${selectedMaterial ? ` (${selectedMaterial.qtyType})` : ""}`} required>
        <input required min="0.001" step="any" type="number" value={quantityChanged ? values.qty : String(conversion.quantity)}
          onChange={event => { setQuantityChanged(true); setValues(current => ({ ...current, qty: event.target.value })); }} className={inputClass}/>
      </Field>
      {binTransfer ? <>
        <Field label="Shortage KG"><input type="number" min="0" step="any" value={values.shortageKg} onChange={event => setValues(current => ({ ...current, shortageKg: event.target.value }))} className={inputClass}/></Field>
        {transferAccounting && <p className="self-end pb-2 text-xs text-slate-600">Gross: {transferAccounting.grossWeightKg} KG · Net: {transferAccounting.netWeightKg} KG</p>}
        <section className="space-y-3 rounded-xl border border-line p-3 sm:col-span-2">
          <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t("TO BIN")}</h3>
            <button type="button" disabled={!destinationCards.length || transferEditLoading || Boolean(transferEditError)}
              onClick={() => setDestinationAllocations(current => [...current, { destinationStackCardId: "", qty: "" }])}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-line px-3 text-xs font-semibold disabled:opacity-50"><Plus size={15}/>{t("Add destination")}</button>
          </div>
          {destinationAllocations.map((allocation, index) => {
            const used = new Set(destinationAllocations.filter((_, row) => row !== index).map(item => item.destinationStackCardId));
            return <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,.55fr)_auto]">
              <Field label="Destination BIN" required><select required value={allocation.destinationStackCardId}
                onChange={event => updateAllocation(index, { destinationStackCardId: event.target.value })} className={selectClass}>
                <option value="">{t("Select destination BIN")}</option>
                {destinationCards.filter(card => !used.has(card._id) || card._id === allocation.destinationStackCardId)
                  .map(card => <option key={card._id} value={card._id}>{card.binNo}</option>)}
              </select></Field>
              <Field label={`Move Qty (${selectedMaterial?.qtyType || ""})`} required>
                <input required type="number" min="0.001" max={moveQty || undefined} step="any" value={allocation.qty}
                  onChange={event => updateAllocation(index, { qty: event.target.value })} className={inputClass}/>
              </Field>
              <button type="button" aria-label={t("Remove destination")} onClick={() => setDestinationAllocations(current => current.filter((_, row) => row !== index))}
                className="grid h-10 w-10 place-items-center self-end rounded-lg border border-line text-red-600"><Trash2 size={15}/></button>
            </div>;
          })}
          <p className="text-xs text-slate-600">{t("Total allocated")}: {allocationTotal} / {moveQty}</p>
          {!allocationComplete && <p role="alert" className="text-xs text-red-700">{t("Destination allocations must exactly match the Move Qty.")}</p>}
          {transferEditError && <p role="alert" className="text-xs text-red-600">{transferEditError.message}</p>}
        </section>
      </> : binTransferInward ? <>
        <Field label="From BIN" required>
          <select required disabled={Boolean(transaction.transferOutwardId) || pendingTransferLoading || Boolean(pendingTransferError)}
            value={transferOutwardId} onChange={event => {
              const transferId = event.target.value;
              setTransferOutwardId(transferId);
              const transfer = pendingTransfers.find(item => item._id === transferId);
              if (transfer) {
                setQuantityChanged(true);
                setValues(current => ({ ...current, qty: String(transfer.pendingQty) }));
              }
            }} className={selectClass}>
            <option value="">{pendingTransferLoading ? t("Loading pending transfers…") : t("Select source BIN")}</option>
            {pendingTransfers.map(transfer => <option key={transfer._id} value={transfer._id}>
              FROM BIN - {transfer.sourceBinNo} · {transfer.pendingQty}
            </option>)}
            {transaction.transferOutwardId && <option value={transaction.transferOutwardId}>{values.documentNo || "FROM BIN"}</option>}
          </select>
          {pendingTransferError && <p role="alert" className="mt-1 text-xs text-red-600">{pendingTransferError.message}</p>}
        </Field>
      </> : <>
        <TruckNumberField
          disabled={internalTransfer}
          value={values.truckNo}
          stackCardId={String(transaction.stackCardId || "")}
          onChange={truckNo => setValues(current => ({ ...current, truckNo }))}
        />
        <Field label="Document No.">
          <input data-uppercase="off" disabled={internalTransfer}
            value={values.documentNo} onChange={event => setValues(current => ({ ...current, documentNo: event.target.value }))}
            className={inputClass}/>
        </Field>
      </>}
    </form>
  </Modal>;
}
