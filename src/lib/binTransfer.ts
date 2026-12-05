import { quantityKg } from "@/lib/weightCalc";

const QUANTITY_TOLERANCE = 1e-8;

export type BinTransferAllocation = {
  destinationStackCardId: string;
  qty: number;
};

export function calculateBinTransfer(
  qty: number,
  shortageKg: number,
  qtyType: string,
  packWeightKg: number
) {
  if (!Number.isFinite(qty) || qty <= 0) throw new Error("Outward quantity must be greater than zero.");
  if (!Number.isFinite(shortageKg) || shortageKg < 0) throw new Error("Shortage KG cannot be negative.");
  if (qtyType !== "MT" && (!Number.isFinite(packWeightKg) || packWeightKg < 0)) {
    throw new Error("Pack weight is required to record a BIN transfer shortage.");
  }

  if (qtyType !== "MT" && packWeightKg === 0) {
    if (shortageKg > 0) throw new Error("Pack weight is required to record a BIN transfer shortage.");
    return { grossWeightKg: 0, netWeightKg: 0, balanceQtyDelta: qty };
  }

  const grossWeightKg = quantityKg(qty, qtyType, packWeightKg);
  if (shortageKg > grossWeightKg) {
    throw new Error("Shortage cannot exceed the gross weight of the Outward quantity.");
  }

  const unitWeightKg = qtyType === "MT" ? 1000 : packWeightKg;
  const extraWholeUnits = Math.floor(shortageKg / unitWeightKg);
  return {
    grossWeightKg,
    netWeightKg: Math.max(0, grossWeightKg - shortageKg),
    balanceQtyDelta: qty + extraWholeUnits
  };
}

export function validateBinTransferAllocations(qty: number, allocations: BinTransferAllocation[]) {
  const destinationIds = allocations.map(allocation => allocation.destinationStackCardId);
  if (new Set(destinationIds).size !== destinationIds.length) {
    throw new Error("Choose each destination BIN only once.");
  }
  if (allocations.some(allocation => !Number.isFinite(allocation.qty) || allocation.qty <= 0)) {
    throw new Error("Each destination quantity must be greater than zero.");
  }
  const allocated = allocations.reduce((total, allocation) => total + allocation.qty, 0);
  if (allocations.length && Math.abs(allocated - qty) > QUANTITY_TOLERANCE) {
    throw new Error("The total destination allocation must exactly match the Outward quantity.");
  }
  return allocated;
}

export function allocateTransferWeight(totalWeightKg: number, totalQty: number, allocations: BinTransferAllocation[]) {
  let assignedWeightKg = 0;
  return allocations.map((allocation, index) => {
    const weightKg = index === allocations.length - 1
      ? totalWeightKg - assignedWeightKg
      : totalWeightKg * allocation.qty / totalQty;
    assignedWeightKg += weightKg;
    return { ...allocation, weightKg };
  });
}

export function transferDocumentLabel(
  allocations: Array<{ binNo: string; qty: number }>,
  pendingQty = 0
) {
  const destinations = allocations.map(item => `${item.binNo} (${item.qty})`).join(", ");
  const pending = pendingQty > QUANTITY_TOLERANCE ? ` · PENDING ${pendingQty}` : "";
  return `TO BIN - ${destinations || "Pending"}${pending}`;
}
