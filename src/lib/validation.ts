import { z } from "zod";
import { INVALID_INWARD_QUANTITY, INVALID_OUTWARD_QUANTITY, isBinToBinTransfer, isConversionTransitType, isInternalTransfer, normalizeTransitType } from "@/lib/transitType";
import { normalizeDuplicateValue } from "@/lib/duplicateValidation";
import { isValidIndianTruckNumber, INDIAN_TRUCK_NUMBER_MESSAGE } from "@/lib/vehicleRegistration";

export const loginSchema = z.object({
  username: z.string().trim().min(1, "Enter your username."),
  password: z.string().min(1, "Enter your password.")
});

const movementInputSchema = z.object({
  financialYear: z.string().optional(),
  type: z.enum(["INWARD", "OUTWARD"]),
  plantCode: z.string().trim().min(1).transform(value => value.toUpperCase()),
  binNo: z.string().trim().toUpperCase().regex(/^[A-Z]*[0-9]+$/),
  materialId: z.string().regex(/^[a-fA-F0-9]{24}$/).transform(value => value.toLowerCase()),
  stackCardId: z.string().min(1),
  requestId: z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid transaction request."),
  transitType: z.string().trim().min(1).max(100).transform(value => value.toUpperCase()),
  qty: z.unknown(),
  conversionMaterialId: z.string().regex(/^[a-fA-F0-9]{24}$/).transform(value => value.toLowerCase()).optional(),
  conversionCategory: z.string().trim()
    .transform(value => value.toUpperCase().replace(/\s+/g, " "))
    .refine(
      value => value === "GOOD STOCK" || value === "DAMAGE STOCK",
      "Conversion category must be Good Stock or Damage Stock."
    ).optional(),
  conversionQty: z.coerce.number().finite().positive().optional(),
  conversionBinNo: z.string().trim().toUpperCase().regex(/^[A-Z]*[0-9]+$/).optional(),
  shortageKg: z.coerce.number().finite().min(0).optional().default(0),
  destinationAllocations: z.array(z.object({
    destinationStackCardId: z.string().regex(/^[a-fA-F0-9]{24}$/).transform(value => value.toLowerCase()),
    qty: z.coerce.number().finite().positive()
  }).strict()).max(100).optional().default([]),
  truckNo: z.string().trim().max(80).transform(value => value.toUpperCase()).optional().default(""),
  documentNo: z.string().trim().max(80).transform(value => value.toUpperCase()).optional().default(""),
  dateTime: z.coerce.date()
}).strict().superRefine((input, ctx) => {
  const quantity = typeof input.qty === "number"
    ? input.qty
    : typeof input.qty === "string" && input.qty.trim()
      ? Number(input.qty)
      : Number.NaN;
  if (!Number.isFinite(quantity) || quantity <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: input.type === "INWARD" ? INVALID_INWARD_QUANTITY : INVALID_OUTWARD_QUANTITY,
      path: ["qty"]
    });
  }
  if ((input.shortageKg > 0 || input.destinationAllocations.length) &&
      (input.type !== "OUTWARD" || !isBinToBinTransfer(input.transitType))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Shortage and destination allocations are only allowed for a BIN to BIN Outward.",
      path: ["transitType"]
    });
  }
  if (!isInternalTransfer(input.transitType) &&
      !isConversionTransitType(input.transitType) &&
      input.truckNo &&
      !isValidIndianTruckNumber(input.truckNo)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: INDIAN_TRUCK_NUMBER_MESSAGE,
      path: ["truckNo"]
    });
  }
  const conversionType = isConversionTransitType(input.transitType);
  const hasConversionData = Boolean(
    input.conversionMaterialId || input.conversionCategory || input.conversionQty !== undefined || input.conversionBinNo
  );
  if (conversionType && input.type !== "OUTWARD") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Conversion transit type is allowed only for Outward inventory type.",
      path: ["transitType"]
    });
  }
  if (conversionType && (!input.conversionMaterialId || !input.conversionBinNo)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Conversion material and BIN are required.",
      path: ["conversionMaterialId"]
    });
  }
  if (hasConversionData && (!conversionType || input.type !== "OUTWARD")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Conversion details are only valid for Conversion Outward transactions.",
      path: ["conversionMaterialId"]
    });
  }
});

export const movementSchema = z.preprocess(raw => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const values = raw as Record<string, unknown>;
  return isConversionTransitType(String(values.transitType || ""))
    ? { ...values, truckNo: "", documentNo: "" }
    : raw;
}, movementInputSchema).transform(input => {
  const qty = typeof input.qty === "number" ? input.qty : Number(input.qty);
  const omitVehicleDetails = isInternalTransfer(input.transitType) || isConversionTransitType(input.transitType);
  return {
    ...input,
    qty,
    truckNo: omitVehicleDetails ? "" : input.truckNo,
    documentNo: omitVehicleDetails ? "" : input.documentNo
  };
});

export function stackCardMatchesMovementSelection(
  stackCard: { plantCode: string; binNo: string; materialId: unknown },
  selection: { plantCode: string; binNo: string; materialId: string }
) {
  return stackCard.plantCode === selection.plantCode &&
    normalizeDuplicateValue(stackCard.binNo) === normalizeDuplicateValue(selection.binNo) &&
    String(stackCard.materialId).toLowerCase() === selection.materialId.toLowerCase();
}

export const masterSchema = z.object({
  kind: z.enum(["plants", "materials", "bin-ranges", "qty-types", "categories"]),
  id: z.string().optional(),
  data: z.record(z.unknown())
});

export function validateLogo(value: unknown) {
  if (typeof value !== "string") throw new Error("Logo must be an image no larger than 1 MB.");
  if (!value) return;
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new Error("Upload a valid image file.");
  const bytes = Buffer.from(match[2], "base64").byteLength;
  if (bytes > 1024 * 1024) throw new Error("Logo must be an image no larger than 1 MB.");
}
