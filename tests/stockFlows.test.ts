import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { ObjectId } from "mongodb";
import { renderToBuffer } from "@react-pdf/renderer";
import StackCardDocument, { registerStackCardFont } from "../src/components/report/StackCardDocument";
import { calculateRunningBalance, calculateRunningWeight, categoryTotals, checkOutwardTimeline, checkOutwardWeightTimeline, getLatestCardBalance, getStackCardWeight, negativeBalanceDate } from "../src/lib/stockCalc";
import { allocateTransferWeight, assertTransferWeightAvailable, calculateBinTransfer, validateBinTransferAllocations } from "../src/lib/binTransfer";
import { convertQuantity, weightMT } from "../src/lib/weightCalc";
import { parsePackWeightKg } from "../src/lib/packWeight";
import { isMaterialAssignedToPlant, materialPlantCodes } from "../src/lib/materialPlants";
import { enumerateBinRanges, parseBinCode, parseBinRange } from "../src/lib/binCode";
import { hasAnyCategoryMasterPermission, hasCategoryMasterPermission, hasPageAccess, hasPlantAccess } from "../src/lib/permissions";
import { buildPlantCategoryBalances } from "../src/lib/dashboardCategories";
import { aggregateDashboardProductRows } from "../src/lib/dashboardStockRows";
import { createExcelWorkbook } from "../src/lib/excel";
import { buildStackCardCategoryBalances, buildStackCardLedgerBalances, categoryNameVariants, categoryNamesMatch, findCategoryMasterMatch } from "../src/lib/stackCardCategoryStock";
import { uniquePlantCategoryOptions } from "../src/lib/plantCategoryOptions";
import { groupTransitTypeRecords, transitTypeGroupMatchesSearch } from "../src/lib/transitTypeGroups";
import { partitionTransitTypeBatch } from "../src/lib/transitTypeBatch";
import {
  associatedTransactionFilter, assertTransactionDeleteAdmin, assertTransactionEditAccess, countRelatedMovements,
  isBinTransferDestination, isConversionDestination, isConversionTransaction,
  normalizeDeleteConfirmation, transactionDeleteConfirmationSchema, transactionLockKey
} from "../src/lib/transactionDeletion";
import {
  formatRecentTransactionActors,
  latestActionFullName,
  setLatestNonAdminEditor
} from "../src/lib/transactionActor";
import { formatStackCardPageSerial, parseStackCardPageRange, splitStackCardRows, STACK_CARD_ROWS_PER_PAGE, stackCardPageCount } from "../src/lib/stackCardLayout";
import { buildStackCardDisplayRows, formatStackCardWeightMT, STACK_CARD_COLUMNS } from "../src/lib/stackCardDisplayRows";
import { stackCardFileName } from "../src/lib/stackCardFileName";
import {
  duplicateTransactionMessage, matchesDuplicateTransaction, shouldCheckTransactionDuplicate,
  transactionDuplicateLockKey, type DuplicateTransactionValues
} from "../src/lib/transactionDuplicate";
import type { StackCardData, Tx } from "../src/types";
import { normalizePlantCode, plantCodeMatchPattern, stackCardDuplicateFields } from "../src/lib/duplicateValidation";
import type { SessionUser } from "../src/lib/auth";
import { movementSchema, stackCardMatchesMovementSelection } from "../src/lib/validation";
import { stockAvailabilityMatch } from "../src/lib/stockAggregation";
import {
  CONVERSION_OUTWARD_ONLY_MESSAGE, INVALID_INWARD_QUANTITY, INVALID_OUTWARD_QUANTITY,
  isBinToBinTransfer, isConversionMaterialAllowed, isConversionTransitType, materialIdStrings, matchesTransitTypeConfiguration,
  normalizeTransitType, TRANSIT_TYPES, validateTransitTypeInventory
} from "../src/lib/transitType";
import { isProfilePhotoMimeType, isProfilePhotoSizeAllowed, MAX_PROFILE_PHOTO_BYTES } from "../src/lib/profileImage";
import { openingQuantitySchema } from "../src/lib/openingQuantity";
import { filterTruckNumbersByPrefix, isValidIndianTruckNumber, normalizeTruckNumber, uniqueRecentTruckNumbers, truckKeyboardMode, truckKeyboardSection } from "../src/lib/vehicleRegistration";

test("Indian truck numbers normalize and validate state, RTO, series and final number", () => {
  for (const value of ["RJ14AB1234", "HR26CD1234", "UP16AB1234", "GJ01A1234", "DL01AB1234", "HP122190", "HP142790"]) {
    assert.equal(isValidIndianTruckNumber(value), true);
  }
  assert.equal(normalizeTruckNumber(" rj 14 ab 1234 "), "RJ14AB1234");
  assert.equal(normalizeTruckNumber("GJ-18-BX-0012"), "GJ18BX0012");
  for (const value of ["XX14AB1234", "RJ1431234", "RJ14AB123", "RJ14AB12345", "1234AB1234"]) {
    assert.equal(isValidIndianTruckNumber(value), false);
  }
});

test("truck keyboard mode follows cursor position and number-without-series format", () => {
  assert.equal(truckKeyboardSection("RJ", 2), "rto");
  assert.equal(truckKeyboardMode("RJ", 2), "numeric");
  assert.equal(truckKeyboardMode("RJ14", 4), "text");
  assert.equal(truckKeyboardMode("RJ14AB", 6), "text");
  assert.equal(truckKeyboardMode("RJ14ABC", 7), "numeric");
  assert.equal(truckKeyboardMode("HP122190", 4), "numeric");
  assert.equal(truckKeyboardSection("RJ14AB12", 8), "final");
});

test("recent truck suggestions are valid, normalized, unique and newest first", () => {
  assert.deepEqual(uniqueRecentTruckNumbers([
    { truckNo: "rj 14 ab 1234", dateTime: "2026-12-20T10:00:00Z" },
    { truckNo: "RJ14AB1234", dateTime: "2026-12-24T10:00:00Z" },
    { truckNo: "HP122190", dateTime: "2026-12-23T10:00:00Z" },
    { truckNo: "XX14AB1234", dateTime: "2026-12-25T10:00:00Z" }
  ]), ["RJ14AB1234", "HP122190"]);
});

test("truck suggestions match only the normalized prefix typed", () => {
  const truckNumbers = [
    "GJ18BW0012",
    "GJ18BV3519",
    "GJ18BW5638",
    "GJ18BX1234",
    "GJ18BX5678",
    "MH12AB1234"
  ];
  assert.deepEqual(filterTruckNumbersByPrefix(truckNumbers, "GJ18"), [
    "GJ18BW0012",
    "GJ18BV3519",
    "GJ18BW5638",
    "GJ18BX1234",
    "GJ18BX5678"
  ]);
  assert.deepEqual(filterTruckNumbersByPrefix(truckNumbers, "gj 18 - bw"), [
    "GJ18BW0012",
    "GJ18BW5638"
  ]);
  assert.deepEqual(filterTruckNumbersByPrefix(truckNumbers, "GJ18BX"), [
    "GJ18BX1234",
    "GJ18BX5678"
  ]);
  assert.deepEqual(filterTruckNumbersByPrefix(truckNumbers, "MH12AB"), ["MH12AB1234"]);
});

test("opening quantity accepts zero and rejects empty, non-numeric and negative values", () => {
  for (const value of [0, "0", "0.25"]) {
    assert.equal(openingQuantitySchema.safeParse(value).success, true);
  }
  for (const value of ["", " ", "invalid", "-0.01", Number.NaN, Number.POSITIVE_INFINITY, null]) {
    assert.equal(openingQuantitySchema.safeParse(value).success, false);
  }
});

test("zero opening balance supports inward quantity and weight without negative stock", () => {
  const transactions = [
    { _id: "opening", type: "OPENING" as const, qty: 0, weightKg: 0, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "inward", type: "INWARD" as const, qty: 4, dateTime: "2026-04-02T10:00:00Z" }
  ];
  assert.deepEqual(calculateRunningBalance(transactions).map(row => row.balance), [0, 4]);
  assert.deepEqual(calculateRunningWeight(transactions, "Bag", 25).map(row => row.balanceWeight), [0, 0.1]);
  assert.throws(() => checkOutwardTimeline(0, [
    { _id: "outward", type: "OUTWARD" as const, qty: 1, dateTime: "2026-04-03T10:00:00Z" }
  ], "outward"), /exceeds available stock/i);
});

test("opening, inward and outward produce a reproducible running stack balance", () => {
  const rows = calculateRunningBalance([
    { _id: "3", type: "OUTWARD", qty: 30, dateTime: "2026-04-03T10:00:00Z" },
    { _id: "1", type: "OPENING", qty: 100, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "2", type: "INWARD", qty: 25, dateTime: "2026-04-02T10:00:00Z" }
  ]);
  assert.deepEqual(rows.map(row => row.balance), [100, 125, 95]);
});

test("profile photo validation accepts only supported image MIME types up to one megabyte", () => {
  assert.equal(isProfilePhotoSizeAllowed(MAX_PROFILE_PHOTO_BYTES), true);
  assert.equal(isProfilePhotoSizeAllowed(MAX_PROFILE_PHOTO_BYTES + 1), false);
  assert.equal(isProfilePhotoSizeAllowed(0), false);
  assert.equal(isProfilePhotoMimeType("image/jpeg"), true);
  assert.equal(isProfilePhotoMimeType("image/png"), true);
  assert.equal(isProfilePhotoMimeType("image/webp"), true);
  assert.equal(isProfilePhotoMimeType("image/gif"), false);
});

test("stack card closing values follow the opening, outward, inward, outward timeline", () => {
  const rows = calculateRunningBalance([
    { _id: "1", type: "OPENING", qty: 354, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "2", type: "OUTWARD", qty: 60, dateTime: "2026-04-02T10:00:00Z" },
    { _id: "3", type: "INWARD", qty: 620, dateTime: "2026-04-03T10:00:00Z" },
    { _id: "4", type: "OUTWARD", qty: 100, dateTime: "2026-04-04T10:00:00Z" }
  ]);
  assert.deepEqual(rows.map(row => row.balance), [354, 294, 914, 814]);
});

test("deleted transactions stay visible but do not alter running balances", () => {
  const rows = calculateRunningBalance([
    { _id: "1", type: "OPENING", qty: 100, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "2", type: "INWARD", qty: 50, dateTime: "2026-04-02T10:00:00Z", isDeleted: true },
    { _id: "3", type: "OUTWARD", qty: 80, dateTime: "2026-04-03T10:00:00Z" }
  ]);
  assert.deepEqual(rows.map(row => row.balance), [100, 100, 20]);
  assert.equal(negativeBalanceDate(rows), null);
});

test("Stack Card pagination fills pages of 20 rows and serializes page numbers", () => {
  assert.equal(STACK_CARD_ROWS_PER_PAGE, 20);
  assert.deepEqual(splitStackCardRows(Array.from({ length: 2 }, (_, index) => index)).map(page => page.length), [2]);
  assert.deepEqual(splitStackCardRows(Array.from({ length: 20 }, (_, index) => index)).map(page => page.length), [20]);
  assert.deepEqual(splitStackCardRows(Array.from({ length: 61 }, (_, index) => index)).map(page => page.length), [20, 20, 20, 1]);
  assert.equal(formatStackCardPageSerial(1, 10), "Page 01 of 10");
  assert.equal(formatStackCardPageSerial(5, 26), "Page 05 of 26");
  assert.equal(stackCardPageCount([2]), 1);
  assert.equal(stackCardPageCount([61]), 4);
  assert.deepEqual(parseStackCardPageRange("1-2, 4", 4), [1, 2, 4]);
  assert.throws(() => parseStackCardPageRange("1-5", 4), /between 1 and 4/);
  assert.throws(() => parseStackCardPageRange("", 4), /Enter a page number or range/);
  assert.equal(stackCardFileName("P01", "B02"), "StackCard_P01_B02.pdf");
  assert.equal(stackCardFileName("P/01", "B/02"), "StackCard_P01_B02.pdf");
});

test("Stack Card columns include Document No. in the requested position", () => {
  assert.deepEqual(STACK_CARD_COLUMNS.map(column => column.title), [
    "Date", "Transit Type", "Opening", "Inward Qty", "Outward Qty",
    "Truck No.", "Document No.", "Balance Qty", "Weight MT", "Supervisor"
  ]);
});

test("Stack Card PDF renders two rows, a full page and 61 rows as 1, 1 and 4 A4 pages", async () => {
  registerStackCardFont(path.resolve(process.cwd(), "public", "fonts", "Kalam-Regular.ttf"));
  const pageCounts: number[] = [];

  for (const rowCount of [2, 20, 61]) {
    const data = {
      stackCard: { _id: "card-1", plantCode: "P01", binNo: "B01", category: "Good" },
      plant: { _id: "plant-1", companyName: "SIKKA", plantAddress: "Industrial Area" },
      material: { materialCode: "M01", materialName: "Test material", qtyType: "Bag", packWeight: 50 },
      balance: rowCount,
      rows: Array.from({ length: rowCount }, (_, index) => ({
        _id: `tx-${index}`,
        type: index === 0 ? "OPENING" : "INWARD",
        qty: 1,
        balance: index + 1,
        balanceWeight: (index + 1) * 0.05,
        dateTime: "2026-04-01T10:00:00Z",
        transitType: index === 0 ? "" : "STO",
        truckNo: "",
        documentNo: "",
        createdBy: { fullName: "Supervisor" },
        isDeleted: false
      } as Tx))
    } as StackCardData;
    const pdf = await renderToBuffer(StackCardDocument({ data }));
    const pdfText = pdf.toString("latin1");
    const pageCount = pdfText.match(/\/Count\s+(\d+)/)?.[1];
    assert.ok(pageCount, "PDF should include a page tree count");
    pageCounts.push(Number(pageCount));
    const mediaBoxes = Array.from(pdfText.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g));
    assert.ok(mediaBoxes.length, "PDF should define its page dimensions");
    for (const mediaBox of mediaBoxes) {
      assert.ok(Number(mediaBox[1]) > Number(mediaBox[2]), "PDF pages should be landscape");
      assert.ok(Math.abs(Number(mediaBox[1]) - 841.89) < 1, "PDF pages should use A4 landscape width");
      assert.ok(Math.abs(Number(mediaBox[2]) - 595.28) < 1, `PDF page height was ${mediaBox[2]}pt; boxes were ${mediaBoxes.map(box => `${box[1]}x${box[2]}`).join(", ")}`);
    }
    if (rowCount === 61) {
      const selectedPdf = await renderToBuffer(StackCardDocument({ data, selectedPages: [2] }));
      assert.match(selectedPdf.toString("latin1"), /\/Count\s+1\b/, "A selected page range should contain only the requested page.");
    }
  }

  assert.deepEqual(pageCounts, [1, 1, 4]);
});

test("Stack Card HTML and PDF share row values, weights, dates and deleted entries", () => {
  const rows: Tx[] = [
    { _id: "open", type: "OPENING", qty: 100, balance: 100, balanceWeight: 0.1, dateTime: "2026-04-01T10:00:00Z", transitType: "", createdBy: { fullName: "Supervisor" } } as Tx,
    { _id: "in", type: "INWARD", qty: 25, balance: 125, balanceWeight: 0.125, dateTime: "2026-04-02T10:00:00Z", transitType: "STO", documentNo: "IN-25", createdBy: { fullName: "Supervisor" } } as Tx,
    { _id: "deleted", type: "OUTWARD", qty: 10, balance: 115, balanceWeight: 0.125, dateTime: "2026-04-03T10:00:00Z", transitType: "Customer", documentNo: "OUT-10", createdBy: { fullName: "Supervisor" }, isDeleted: true } as Tx
  ];
  const displayRows = buildStackCardDisplayRows(rows);
  assert.deepEqual(displayRows.map(row => [row.opening, row.inward, row.outward, row.balance, row.weightMT]), [
    ["100", "", "", "100", "0.100"],
    ["100", "25", "", "125", "0.125"],
    ["125", "", "10", "115", "0.125"]
  ]);
  assert.equal(displayRows[0].date, "01-Apr-2026");
  assert.equal(displayRows[1].transitType, "STO");
  assert.equal(displayRows[1].documentNo, "IN-25");
  assert.equal(displayRows[2].documentNo, "OUT-10");
  assert.equal(displayRows[2].tx.isDeleted, true);
  assert.equal(buildStackCardDisplayRows(rows.slice(2), rows[1].balance)[0].opening, "125");
});

test("Stack Card ledger rows show BIN transfer endpoints, shortage and physical weight balances", () => {
  const rows: Tx[] = [
    {
      _id: "out", type: "OUTWARD", qty: 5, balanceQtyDelta: 6, balance: 14, balanceWeight: 0.83,
      weightKg: 170, shortageKg: 80, dateTime: "2026-04-02T10:00:00Z",
      transitType: " BIN TO BIN MOVE ", documentNo: "to bin - B02 (5), B03 (2) · PENDING 1", truckNo: "LOSS - 80 KG",
      createdBy: { fullName: "Supervisor" }
    } as Tx,
    {
      _id: "in", type: "INWARD", qty: 6, balance: 5, balanceWeight: 0.17,
      weightKg: 170, dateTime: "2026-04-02T10:00:00Z",
      transitType: "BIN to BIN Move", documentNo: "FROM BIN - B01", truckNo: "",
      createdBy: { fullName: "Supervisor" }
    } as Tx
  ];
  const displayRows = buildStackCardDisplayRows(rows);
  assert.equal(displayRows[0].transitType, " BIN TO BIN MOVE ");
  assert.equal(displayRows[0].documentNo, "TO BIN - B02 (5)\nTO BIN - B03 (2)\nPENDING 1\nLoss - 80KG");
  assert.equal(displayRows[0].outward, "5");
  assert.equal(displayRows[0].balance, "14");
  assert.equal(displayRows[0].weightMT, "0.830");
  assert.equal(displayRows[0].tx.truckNo, "LOSS - 80 KG");
  assert.equal(displayRows[1].transitType, "BIN to BIN Move");
  assert.equal(displayRows[1].documentNo, "FROM BIN - B01 (6)");
  assert.equal(displayRows[1].weightMT, "0.170");
});

test("latest Stack Card balance uses actual ledger weight, excludes deleted entries and honors the as-of date", () => {
  const damageStock = getLatestCardBalance([
    { _id: "open", type: "OPENING", qty: 400, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "loss", type: "OUTWARD", qty: 20, weightKg: 1020, dateTime: "2026-04-02T10:00:00Z" },
    { _id: "deleted", type: "INWARD", qty: 100, weightKg: 5000, dateTime: "2026-04-03T10:00:00Z", isDeleted: true }
  ], "Bag", 50, "2026-04-03T23:59:59Z");
  const ordinaryStock = getLatestCardBalance([
    { _id: "open", type: "OPENING", qty: 400, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "out", type: "OUTWARD", qty: 20, dateTime: "2026-04-02T10:00:00Z" }
  ], "Bag", 50, "2026-04-02T23:59:59Z");
  const beforeMovement = getLatestCardBalance([
    { _id: "open", type: "OPENING", qty: 400, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "loss", type: "OUTWARD", qty: 20, weightKg: 1020, dateTime: "2026-04-02T10:00:00Z" }
  ], "Bag", 50, "2026-04-01T23:59:59Z");

  assert.deepEqual([damageStock.balance, damageStock.weightMT], [380, 18.98]);
  assert.deepEqual([ordinaryStock.balance, ordinaryStock.weightMT], [380, 19]);
  assert.deepEqual([beforeMovement.balance, beforeMovement.weightMT], [400, 20]);
  assert.equal(getStackCardWeight({ rows: damageStock.rows }, "2026-04-03T23:59:59Z"), 18.98);
});

test("dashboard sums actual card weights after deducting BIN transfer shortage from the source", () => {
  const cards = [
    { _id: "a04-good", plantCode: "ID23", binNo: "A04", materialId: "soda-ash", category: "Good Stock" },
    { _id: "a05-damage", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Damage Stock" },
    { _id: "a05-good", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Good Stock" },
    { _id: "a06-damage", plantCode: "ID23", binNo: "A06", materialId: "soda-ash", category: "Damage Stock" }
  ];
  const [a04Good, a05Damage, a05Good, a06Damage] = buildStackCardLedgerBalances(
    cards,
    [
      { _id: "a04-open", stackCardId: "a04-good", plantCode: "ID23", binNo: "A04", materialId: "soda-ash", category: "Good Stock", type: "OPENING", qty: 719, weightKg: 35950, dateTime: "2026-04-01T10:00:00Z" },
      { _id: "a05-damage-open", stackCardId: "a05-damage", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Damage Stock", type: "OPENING", qty: 10, weightKg: 500, dateTime: "2026-04-01T10:00:00Z" },
      { _id: "a05-damage-transfer", stackCardId: "a05-damage", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Damage Stock", type: "OUTWARD", qty: 1, balanceQtyDelta: 1, weightKg: 30, shortageKg: 20, dateTime: "2026-04-02T10:00:00Z" },
      { _id: "a05-damage-in-1", stackCardId: "a05-damage", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Damage Stock", type: "INWARD", qty: 6, weightKg: 300, dateTime: "2026-04-03T10:00:00Z" },
      { _id: "a05-damage-in-2", stackCardId: "a05-damage", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Damage Stock", type: "INWARD", qty: 4, weightKg: 200, dateTime: "2026-04-04T10:00:00Z" },
      { _id: "a05-damage-in-3", stackCardId: "a05-damage", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Damage Stock", type: "INWARD", qty: 3, weightKg: 150, dateTime: "2026-04-05T10:00:00Z" },
      { _id: "a05-good-open", stackCardId: "a05-good", plantCode: "ID23", binNo: "A05", materialId: "soda-ash", category: "Good Stock", type: "OPENING", qty: 1126, weightKg: 56300, dateTime: "2026-04-01T10:00:00Z" },
      { _id: "a06-open", stackCardId: "a06-damage", plantCode: "ID23", binNo: "A06", materialId: "soda-ash", category: "Damage Stock", type: "OPENING", qty: 379, weightKg: 18950, dateTime: "2026-04-01T10:00:00Z" },
      { _id: "a06-in", stackCardId: "a06-damage", plantCode: "ID23", binNo: "A06", materialId: "soda-ash", category: "Damage Stock", type: "INWARD", qty: 1, weightKg: 30, dateTime: "2026-04-02T10:00:00Z" }
    ],
    [],
    new Map([["soda-ash", { qtyType: "Bag", packWeight: 50 }]]),
    "2026-04-06T00:00:00Z"
  );
  const dashboardWeight = a04Good.weightMT + a05Damage.weightMT + a05Good.weightMT + a06Damage.weightMT;

  assert.deepEqual(
    [a04Good.weightMT, a05Damage.weightMT, a05Good.weightMT, a06Damage.weightMT, dashboardWeight],
    [35.95, 1.1, 56.3, 18.98, 112.33]
  );
  assert.deepEqual([a05Damage.balance, a06Damage.balance], [22, 380]);
  assert.equal(719 + a05Damage.balance + 1126 + a06Damage.balance, 2247);
  assert.notEqual(dashboardWeight, 2247 * 50 / 1000);
});

test("Stack Card category balances preserve each card's actual ledger weight", () => {
  const [stock] = buildStackCardLedgerBalances(
    [{
      _id: "card-23", plantCode: "ID23", binNo: "A06", binPrefix: "A", binSequence: 6,
      materialId: "material-1", category: "Damage Stock"
    }],
    [
      {
        _id: "open", stackCardId: "card-23", plantCode: "ID23", binNo: "A06", materialId: "material-1",
        category: "Damage Stock", type: "OPENING", qty: 400, dateTime: "2026-04-01T10:00:00Z"
      },
      {
        _id: "loss", stackCardId: "card-23", plantCode: "ID23", binNo: "A06", materialId: "material-1",
        category: "Damage Stock", type: "OUTWARD", qty: 20, weightKg: 1020, dateTime: "2026-04-02T10:00:00Z"
      }
    ],
    [],
    new Map([["material-1", { qtyType: "Bag", packWeight: 50 }]]),
    "2026-04-02T23:59:59Z"
  );

  assert.deepEqual([stock.balance, stock.weightMT, stock.categoryName, stock.hasTransactions], [
    380, 18.98, "Damage Stock", true
  ]);
});

test("inward and outward movement validation accepts configured transit names and positive quantities", () => {
  const base = {
    plantCode: "plant-01", binNo: "b01", materialId: "0123456789abcdef01234567",
    stackCardId: "0123456789abcdef01234567", requestId: "abcdef0123456789abcdef01",
    transitType: "STO", dateTime: "2026-04-01T10:00:00.000Z"
  };
  assert.deepEqual(TRANSIT_TYPES, ["STO", "Customer Rejection", "BIN to BIN Move", "Raw to FG Move"]);
  for (const qty of [0, -1, "not-a-number", ""]) {
    const inward = movementSchema.safeParse({ ...base, type: "INWARD", qty });
    const outward = movementSchema.safeParse({ ...base, type: "OUTWARD", qty });
    assert.equal(inward.success, false);
    assert.equal(outward.success, false);
    if (!inward.success) assert.equal(inward.error.issues[0].message, INVALID_INWARD_QUANTITY);
    if (!outward.success) assert.equal(outward.error.issues[0].message, INVALID_OUTWARD_QUANTITY);
  }
  const transfer = movementSchema.parse({
    ...base, type: "INWARD", qty: 4, transitType: "BIN to BIN Move", truckNo: "TRUCK-1", documentNo: "DOC-1"
  });
  assert.equal(transfer.truckNo, "");
  assert.equal(transfer.documentNo, "");
  assert.equal(movementSchema.safeParse({ ...base, type: "INWARD", qty: 1, transitType: "Plant to Warehouse" }).success, true);
  assert.equal(movementSchema.safeParse({ ...base, type: "INWARD", qty: 1, transitType: "" }).success, false);
  assert.equal(movementSchema.safeParse({ ...base, type: "INWARD", qty: 1, transitType: "Other", remarks: "old note" }).success, false);
  const { binNo: _binNo, ...missingBin } = { ...base, type: "INWARD", qty: 1 };
  const { materialId: _materialId, ...missingMaterial } = { ...base, type: "INWARD", qty: 1 };
  assert.equal(movementSchema.safeParse(missingBin).success, false);
  assert.equal(movementSchema.safeParse(missingMaterial).success, false);
  const normalized = movementSchema.parse({
    ...base, type: "INWARD", qty: 1, transitType: "Plant to Warehouse",
    truckNo: "up16 ab 1234", documentNo: "doc-1"
  });
  assert.deepEqual(
    [normalized.plantCode, normalized.binNo, normalized.transitType, normalized.truckNo, normalized.documentNo],
    ["PLANT-01", "B01", "PLANT TO WAREHOUSE", "UP16 AB 1234", "DOC-1"]
  );
});

test("Conversion movement requires valid conversion fields and is Outward only", () => {
  const base = {
    plantCode: "plant-01", binNo: "b01", materialId: "0123456789abcdef01234567",
    stackCardId: "0123456789abcdef01234567", requestId: "abcdef0123456789abcdef01",
    transitType: "conversion", dateTime: "2026-04-01T10:00:00.000Z", qty: 1
  };
  const valid = movementSchema.parse({
    ...base, type: "OUTWARD", conversionMaterialId: "abcdef0123456789abcdef01",
    conversionQty: "2.5", conversionBinNo: "b02"
  });
  assert.deepEqual(
    [valid.conversionMaterialId, valid.conversionQty, valid.conversionBinNo],
    ["abcdef0123456789abcdef01", 2.5, "B02"]
  );
  assert.equal(movementSchema.safeParse({ ...base, type: "OUTWARD" }).success, false);
  assert.equal(movementSchema.safeParse({
    ...base, type: "OUTWARD", conversionMaterialId: "abcdef0123456789abcdef01",
    conversionQty: 0, conversionBinNo: "B02"
  }).success, false);
  assert.equal(movementSchema.safeParse({ ...base, type: "INWARD" }).success, false);
  const outwardQtyOnly = movementSchema.parse({
    ...base, type: "OUTWARD", conversionMaterialId: "abcdef0123456789abcdef01", conversionBinNo: "b02",
    truckNo: "x".repeat(81), documentNo: "x".repeat(81)
  });
  assert.equal(outwardQtyOnly.conversionQty, undefined);
  assert.deepEqual([outwardQtyOnly.truckNo, outwardQtyOnly.documentNo], ["", ""]);
  assert.equal(isConversionTransitType(" conversion "), true);
  assert.equal(isConversionMaterialAllowed("original-id", "original-id"), false);
  assert.equal(isConversionMaterialAllowed("original-id", "other-id"), true);
});

test("Conversion transaction legs deduct the original unit and add its converted equivalent", () => {
  const conversionQty = convertQuantity(
    40,
    { qtyType: "Bag", packWeight: 25 },
    { qtyType: "MT", packWeight: 20 }
  );
  const source = calculateRunningBalance([
    { _id: "opening", type: "OPENING" as const, qty: 100, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "conversion-out", type: "OUTWARD" as const, qty: 40, dateTime: "2026-04-02T10:00:00Z" }
  ]);
  const destination = calculateRunningBalance([
    { _id: "opening", type: "OPENING" as const, qty: 2, dateTime: "2026-04-01T10:00:00Z" },
    { _id: "conversion-in", type: "INWARD" as const, qty: conversionQty, dateTime: "2026-04-02T10:00:00Z" }
  ]);
  assert.equal(source.at(-1)?.balance, 60);
  assert.equal(destination.at(-1)?.balance, 3);
});

test("Conversion transit type is rejected for non-Outward master records", () => {
  assert.throws(
    () => validateTransitTypeInventory("INWARD", ["STO", " conversion "]),
    new RegExp(CONVERSION_OUTWARD_ONLY_MESSAGE)
  );
  assert.doesNotThrow(() => validateTransitTypeInventory("OUTWARD", ["Conversion"]));
  assert.doesNotThrow(() => validateTransitTypeInventory("INWARD", ["STO"]));
});

test("movement selection must match the Stack Card plant, BIN, and material", () => {
  const card = { plantCode: "ID20", binNo: "B01", materialId: "0123456789abcdef01234567" };
  assert.equal(stackCardMatchesMovementSelection(card, {
    plantCode: "ID20", binNo: "b01", materialId: "0123456789abcdef01234567"
  }), true);
  assert.equal(stackCardMatchesMovementSelection(card, {
    plantCode: "ID23", binNo: "B01", materialId: "0123456789abcdef01234567"
  }), false);
  assert.equal(stackCardMatchesMovementSelection(card, {
    plantCode: "ID20", binNo: "B02", materialId: "0123456789abcdef01234567"
  }), false);
  assert.equal(stackCardMatchesMovementSelection(card, {
    plantCode: "ID20", binNo: "B01", materialId: "abcdef0123456789abcdef01"
  }), false);
});

test("movement duplicate rules compare the required fields and normalize vehicle and document text", () => {
  const inward: DuplicateTransactionValues = {
    type: "INWARD", plantCode: "ID20", binNo: "A04", stackCardId: "64b000000000000000000001",
    truckNo: " up12dt8090 ", documentNo: " doc-9001 ", qty: 320
  };
  assert.equal(shouldCheckTransactionDuplicate({ truckNo: inward.truckNo, documentNo: inward.documentNo }), true);
  assert.equal(shouldCheckTransactionDuplicate({ truckNo: "", documentNo: inward.documentNo }), false);

  const matchingInward = { ...inward, truckNo: "UP12DT8090", documentNo: "DOC-9001" };
  assert.equal(matchesDuplicateTransaction(matchingInward, inward), true);
  assert.equal(matchesDuplicateTransaction({ ...matchingInward, documentNo: "DOC-9002" }, inward), false);
  assert.equal(matchesDuplicateTransaction({ ...matchingInward, truckNo: "UP12DT8091" }, inward), false);
  assert.equal(matchesDuplicateTransaction({ ...matchingInward, binNo: "A05" }, inward), false);
  assert.equal(matchesDuplicateTransaction({ ...matchingInward, qty: 321 }, inward), false);
  assert.equal(matchesDuplicateTransaction({ ...matchingInward, type: "OUTWARD" }, inward), false);
  assert.equal(matchesDuplicateTransaction({ ...matchingInward, isDeleted: true }, inward), false);

  const outward: DuplicateTransactionValues = { ...inward, type: "OUTWARD" };
  assert.equal(shouldCheckTransactionDuplicate({ truckNo: outward.truckNo, documentNo: outward.documentNo }), true);
  assert.equal(
    transactionDuplicateLockKey("INWARD", " id20 ", " a04 "),
    transactionDuplicateLockKey("INWARD", "ID20", "A04")
  );
  assert.notEqual(
    transactionDuplicateLockKey("INWARD", "ID20", "A04"),
    transactionDuplicateLockKey("OUTWARD", "ID20", "A04")
  );
});

test("movement duplicate messages use the existing entry's date and stored full name", () => {
  const dateTime = new Date("2026-03-04T05:06:00.000Z");
  const existing = {
    type: "INWARD" as const, plantCode: "ID20", binNo: "A04", stackCardId: "64b000000000000000000001", truckNo: "UP12DT8090",
    documentNo: "DOC-9001", qty: 320, dateTime, createdBy: { fullName: "Priya Singh" }
  };
  assert.equal(
    duplicateTransactionMessage(existing),
    "Duplicate Entry – Document DOC-9001 against already taken entry of Qty 320 by user Priya Singh on dated 04-Mar-2026"
  );
});

test("opening deletion groups linked and legacy transactions and counts only other movements", () => {
  const opening = {
    _id: "opening-1", plantCode: "ID20", binNo: "B04", materialId: "material-1", category: "Good"
  };
  assert.deepEqual(associatedTransactionFilter(opening), {
    plantCode: "ID20", binNo: "B04", materialId: "material-1", category: "Good",
    stackCardId: { $in: [null] }
  });
  assert.deepEqual(associatedTransactionFilter(opening, "card-1"), {
    $or: [
      { stackCardId: "card-1" },
      {
        plantCode: "ID20", binNo: "B04", materialId: "material-1", category: "Good",
        stackCardId: { $in: [null] }
      }
    ]
  });
  assert.equal(transactionLockKey(opening), 'legacy:["ID20","B04","material-1","Good"]');
  assert.equal(countRelatedMovements([
    { _id: "opening-1", type: "OPENING" },
    { _id: "inward-1", type: "INWARD" },
    { _id: "outward-1", type: "OUTWARD" }
  ], "opening-1"), 2);
});

test("transaction delete confirmation trims input and rejects incorrect text clearly", () => {
  assert.equal(transactionDeleteConfirmationSchema.parse({ confirmation: " Delete " }).confirmation, "Delete");
  for (const confirmation of ["delete", "DELETE", "DeLeTe", " delete "]) {
    assert.equal(transactionDeleteConfirmationSchema.parse({ confirmation }).confirmation, confirmation.trim());
    assert.equal(normalizeDeleteConfirmation(confirmation), "delete");
  }
  const invalid = transactionDeleteConfirmationSchema.safeParse({ confirmation: "Wrong" });
  assert.equal(invalid.success, false);
  if (!invalid.success) assert.equal(invalid.error.issues[0].message, "Confirmation text must be Delete.");
});

test("only Admin can permanently delete a transaction", () => {
  assert.doesNotThrow(() => assertTransactionDeleteAdmin("admin"));
  assert.throws(() => assertTransactionDeleteAdmin("sub-user"), { message: "FORBIDDEN" });
});

test("Entry Update access is limited to the creator for movement entries", () => {
  const ownedMovement = { type: "INWARD", createdBy: { userId: "user-1" } };
  const otherMovement = { type: "OUTWARD", createdBy: { userId: "user-2" } };
  const opening = { type: "OPENING", createdBy: { userId: "user-1" } };
  assert.doesNotThrow(() => assertTransactionEditAccess("sub-user", "user-1", ownedMovement));
  assert.throws(() => assertTransactionEditAccess("sub-user", "user-1", otherMovement), { message: "FORBIDDEN" });
  assert.throws(() => assertTransactionEditAccess("sub-user", "user-1", opening), { message: "FORBIDDEN" });
  assert.doesNotThrow(() => assertTransactionEditAccess("admin", "admin-1", otherMovement));
  assert.doesNotThrow(() => assertTransactionDeleteAdmin("admin"));
  assert.throws(() => assertTransactionDeleteAdmin("sub-user"), { message: "FORBIDDEN" });
});

test("direct deletion is identified for linked BIN transfer destination entries", () => {
  assert.equal(isBinTransferDestination({
    type: "INWARD", transitType: " BIN TO BIN MOVE ", transferOutwardId: "outward-1"
  }), true);
  assert.equal(isBinTransferDestination({
    type: "INWARD", transitType: "Supplier", transferOutwardId: "outward-1"
  }), false);
  assert.equal(isBinTransferDestination({ type: "OUTWARD", transitType: "BIN TO BIN MOVE", transferOutwardId: "outward-1" }), false);
});

test("conversion legs remain linked and cannot be edited or deleted independently", () => {
  const source = { type: "OUTWARD", transitType: " conversion " };
  const destination = { type: "INWARD", conversionOutwardId: "outward-1" };
  assert.equal(isConversionTransaction(source), true);
  assert.equal(isConversionTransaction(destination), true);
  assert.equal(isConversionDestination(destination), true);
  assert.equal(isConversionTransaction({ type: "INWARD", transitType: "Supplier" }), false);
});

test("Transit Type duplicate names normalize whitespace and case", () => {
  assert.equal(normalizeTransitType(" Warehouse   to Plant "), "WAREHOUSE TO PLANT");
  assert.equal(normalizeTransitType("warehouse to plant"), normalizeTransitType("WAREHOUSE TO PLANT"));
  assert.equal(isBinToBinTransfer("  bin to bin MOVE "), true);
});

test("Transit Type configuration matching trims and ignores case across multiple material IDs", () => {
  assert.equal(matchesTransitTypeConfiguration({
    plantCode: " id23 ",
    materialId: ["material-1", "material-2"],
    inventoryType: " inward ",
    transitType: " STO Invoice "
  }, {
    plantCode: "ID23",
    materialIds: ["material-2", "material-3"],
    inventoryType: "INWARD",
    transitType: "sto invoice"
  }), true);
  assert.equal(matchesTransitTypeConfiguration({
    plantCode: "ID23", materialId: ["material-1"], inventoryType: "INWARD", transitType: "STO Invoice"
  }, {
    plantCode: "ID23", materialIds: ["material-2"], inventoryType: "INWARD", transitType: "STO INVOICE"
  }), false);
});

test("Transit Type material ID extraction handles ObjectIds, populated records and cycles", () => {
  const firstId = new ObjectId("65a000000000000000000001");
  const secondId = new ObjectId("65a000000000000000000002");
  const selfReferencing: { _id?: unknown } = {};
  selfReferencing._id = selfReferencing;

  assert.deepEqual(materialIdStrings("  MATERIAL-1  "), ["material-1"]);
  assert.deepEqual(materialIdStrings(firstId), [firstId.toHexString()]);
  assert.deepEqual(materialIdStrings([firstId, secondId]), [firstId.toHexString(), secondId.toHexString()]);
  assert.deepEqual(materialIdStrings({ _id: firstId }), [firstId.toHexString()]);
  assert.deepEqual(materialIdStrings(selfReferencing), []);
  assert.deepEqual(materialIdStrings([null, undefined, 23, "  "]), []);
  assert.deepEqual(materialIdStrings(undefined), []);
});

test("Transit Type records group by plant, material and inventory type in creation order", () => {
  const groups = groupTransitTypeRecords([
    { _id: "1", plantCode: "ID20", materialId: "material-1", inventoryType: "INWARD" as const, transitType: "BIN to BIN Move" },
    { _id: "2", plantCode: "ID20", materialId: "material-1", inventoryType: "INWARD" as const, transitType: "STO Invoice" },
    { _id: "3", plantCode: "ID20", materialId: "material-1", inventoryType: "OUTWARD" as const, transitType: "BIN to BIN Move" },
    { _id: "4", plantCode: "ID20", materialId: "material-1", inventoryType: "OUTWARD" as const, transitType: "Dispatch" },
    { _id: "5", plantCode: "ID23", materialId: "material-1", inventoryType: "INWARD" as const, transitType: "BIN to BIN Move" }
  ]);
  assert.deepEqual(groups.map(group => group.records.map(record => record.transitType)), [
    ["BIN to BIN Move", "STO Invoice"],
    ["BIN to BIN Move", "Dispatch"],
    ["BIN to BIN Move"]
  ]);
  const dispatchGroups = groups.filter(group => transitTypeGroupMatchesSearch(group.records, "Dispatch"));
  assert.deepEqual(dispatchGroups.map(group => group.records.map(record => record.transitType)), [
    ["BIN to BIN Move", "Dispatch"]
  ]);
});

test("Transit Type batches add material/type combinations and skip existing case-insensitive matches", () => {
  const materials = [
    { id: "material-1", materialCode: "MAT-1", materialName: "Material One" },
    { id: "material-2", materialCode: "MAT-2", materialName: "Material Two" }
  ];
  const transitTypes = [
    { transitType: "Customer Return", normalizedTransitType: normalizeTransitType("Customer Return") },
    { transitType: "Warehouse Move", normalizedTransitType: normalizeTransitType("Warehouse Move") }
  ];
  const result = partitionTransitTypeBatch(materials, transitTypes, [
    { materialId: "material-1", transitType: " customer   return " },
    { materialId: "material-2", transitType: "Other" }
  ]);
  assert.deepEqual(result.added.map(item => [item.materialCode, item.transitType]), [
    ["MAT-1", "WAREHOUSE MOVE"],
    ["MAT-2", "CUSTOMER RETURN"],
    ["MAT-2", "WAREHOUSE MOVE"]
  ]);
  assert.deepEqual(result.skipped.map(item => [item.materialCode, item.transitType]), [
    ["MAT-1", "CUSTOMER RETURN"]
  ]);
});

test("an outward quantity equal to balance is allowed and a larger quantity is rejected", () => {
  assert.equal(checkOutwardTimeline(400, [{ _id: "all", type: "OUTWARD", qty: 400, dateTime: "2026-04-02T10:00:00Z" }], "all"), 0);
  assert.throws(
    () => checkOutwardTimeline(400, [{ _id: "over", type: "OUTWARD", qty: 401, dateTime: "2026-04-02T10:00:00Z" }], "over"),
    /Outward quantity exceeds available stock/
  );
});

test("available stock includes transactions at the selected date and excludes later transactions", () => {
  const asOf = new Date("2026-04-02T10:00:00.000Z");
  assert.deepEqual(stockAvailabilityMatch("source-card", { plantCode: "ID23" }, asOf), {
    plantCode: "ID23",
    stackCardId: "source-card",
    isDeleted: { $ne: true },
    dateTime: { $lte: asOf }
  });
  assert.equal(checkOutwardTimeline(706, [
    { _id: "dispatch-180", type: "OUTWARD", qty: 180, dateTime: asOf }
  ], "dispatch-180"), 526);
  assert.throws(() => checkOutwardTimeline(706, [
    { _id: "dispatch-800", type: "OUTWARD", qty: 800, dateTime: asOf }
  ], "dispatch-800"), /Outward quantity exceeds available stock/);
});

test("BIN transfer shortage uses gross source quantity and net destination weight", () => {
  const exampleA = calculateBinTransfer(10, 20, "Bag", 50);
  assert.deepEqual(exampleA, { grossWeightKg: 500, netWeightKg: 480, balanceQtyDelta: 10, moveQty: 10 });
  assert.equal(validateBinTransferAllocations(exampleA.moveQty, [{ destinationStackCardId: "A05", qty: 10 }]), 10);
  assert.equal(allocateTransferWeight(exampleA.netWeightKg, exampleA.moveQty, [
    { destinationStackCardId: "A05", qty: 10 }
  ])[0].weightKg, 480);

  const exampleB = calculateBinTransfer(10, 80, "Bag", 50);
  assert.deepEqual(exampleB, { grossWeightKg: 500, netWeightKg: 420, balanceQtyDelta: 10, moveQty: 9 });
  assert.equal(validateBinTransferAllocations(exampleB.moveQty, [{ destinationStackCardId: "A05", qty: 9 }]), 9);
  assert.equal(allocateTransferWeight(exampleB.netWeightKg, exampleB.moveQty, [
    { destinationStackCardId: "A05", qty: 9 }
  ])[0].weightKg, 420);
  const sourceAfterShortage = {
    _id: "move", type: "OUTWARD" as const, qty: 10, balanceQtyDelta: exampleB.balanceQtyDelta,
    weightKg: exampleB.netWeightKg, shortageKg: 80, dateTime: "2026-04-02T10:00:00Z"
  };
  assert.equal(checkOutwardWeightTimeline(500, [sourceAfterShortage], "move", "Bag", 50), 0);
  assert.equal(calculateRunningWeight([
    { _id: "open", type: "OPENING", qty: 20, dateTime: "2026-04-01T10:00:00Z" },
    sourceAfterShortage
  ], "Bag", 50).at(-1)?.balanceWeight, 0.5);
  assert.equal(calculateRunningBalance([
    { _id: "open", type: "OPENING", qty: 20, dateTime: "2026-04-01T10:00:00Z" },
    sourceAfterShortage
  ]).at(-1)?.balance, 10);

  const belowPackThreshold = calculateBinTransfer(10, 49.99999999, "Bag", 50);
  const exactPackThreshold = calculateBinTransfer(10, 50, "Bag", 50);
  assert.equal(belowPackThreshold.moveQty, 10);
  assert.equal(exactPackThreshold.moveQty, 9);
  assert.throws(() => calculateBinTransfer(10, 501, "Bag", 50), /cannot exceed the gross weight/);
});

test("BIN transfer without shortage moves the full gross weight and accepts the 300-bag case", () => {
  const exampleC = calculateBinTransfer(10, 0, "Bag", 50);
  assert.deepEqual(exampleC, { grossWeightKg: 500, netWeightKg: 500, balanceQtyDelta: 10, moveQty: 10 });
  assert.equal(allocateTransferWeight(exampleC.netWeightKg, exampleC.moveQty, [
    { destinationStackCardId: "A05", qty: 10 }
  ])[0].weightKg, 500);

  const exampleD = calculateBinTransfer(300, 0, "Bag", 50);
  assert.deepEqual(exampleD, { grossWeightKg: 15000, netWeightKg: 15000, balanceQtyDelta: 300, moveQty: 300 });
  assert.equal(checkOutwardWeightTimeline(15000, [{
    _id: "move", type: "OUTWARD", qty: 300, balanceQtyDelta: exampleD.balanceQtyDelta,
    weightKg: exampleD.netWeightKg, shortageKg: 0, dateTime: "2026-04-02T10:00:00Z"
  }], "move", "Bag", 50), 0);
  assert.doesNotThrow(() => assertTransferWeightAvailable(exampleD.grossWeightKg, 15000));
  assert.throws(() => assertTransferWeightAvailable(exampleD.grossWeightKg, 14999.9), /15,000 KG required, 14,999\.9 KG available/);
  assert.equal(allocateTransferWeight(exampleD.netWeightKg, exampleD.moveQty, [
    { destinationStackCardId: "A05", qty: 300 }
  ])[0].weightKg, 15000);
  const sourceWithZeroStoredWeight = calculateRunningWeight([
    { _id: "opening", type: "OPENING" as const, qty: 300, weightKg: 0, dateTime: "2026-04-01T10:00:00Z" },
    {
      _id: "move", type: "OUTWARD" as const, qty: 300, balanceQtyDelta: exampleD.balanceQtyDelta,
      weightKg: exampleD.netWeightKg, shortageKg: 0, dateTime: "2026-04-02T10:00:00Z"
    }
  ], "Bag", 50);
  assert.equal(sourceWithZeroStoredWeight[0].balanceWeight, 15);
  assert.equal(sourceWithZeroStoredWeight[1].balanceWeight, 0);
});

test("BIN transfer origin and destination stock retain KG accuracy and display weights in MT", () => {
  for (const scenario of [
    { shortageKg: 20, moveQty: 10, destinationWeightKg: 480, expectedMT: 0.48 },
    { shortageKg: 80, moveQty: 9, destinationWeightKg: 420, expectedMT: 0.42 },
    { shortageKg: 0, moveQty: 10, destinationWeightKg: 500, expectedMT: 0.5 }
  ]) {
    const transfer = calculateBinTransfer(10, scenario.shortageKg, "Bag", 50);
    assert.equal(transfer.moveQty, scenario.moveQty);
    assert.equal(transfer.netWeightKg, scenario.destinationWeightKg);
    assert.doesNotThrow(() => assertTransferWeightAvailable(transfer.grossWeightKg, 500));

    const originTransactions = [
      { _id: "opening", type: "OPENING" as const, qty: 10, weightKg: 0, dateTime: "2026-04-01T10:00:00Z" },
      {
        _id: "out", type: "OUTWARD" as const, qty: 10, balanceQtyDelta: transfer.balanceQtyDelta,
        weightKg: transfer.netWeightKg, shortageKg: scenario.shortageKg, dateTime: "2026-04-02T10:00:00Z"
      }
    ];
    const destinationTransactions = [
      { _id: "opening", type: "OPENING" as const, qty: 0, dateTime: "2026-04-01T10:00:00Z" },
      {
        _id: "in", type: "INWARD" as const, qty: scenario.moveQty,
        weightKg: scenario.destinationWeightKg, dateTime: "2026-04-02T10:00:00Z"
      }
    ];
    const origin = calculateRunningWeight(originTransactions, "Bag", 50);
    const destination = calculateRunningWeight(destinationTransactions, "Bag", 50);
    const originQty = calculateRunningBalance(originTransactions);
    const destinationQty = calculateRunningBalance(destinationTransactions);

    assert.equal(originQty.at(-1)?.balance, 0);
    assert.equal(origin.at(-1)?.balanceWeight, 0);
    assert.equal(destinationQty.at(-1)?.balance, scenario.moveQty);
    assert.equal(destination.at(-1)?.balanceWeight, scenario.expectedMT);
    assert.equal(formatStackCardWeightMT(destination.at(-1)?.balanceWeight || 0), scenario.expectedMT.toFixed(3));
  }
});

test("BIN transfer allocations must uniquely sum to the adjusted Move Qty", () => {
  assert.throws(() => validateBinTransferAllocations(20, []), /at least one destination/i);
  assert.equal(validateBinTransferAllocations(20, [
    { destinationStackCardId: "B02", qty: 8 },
    { destinationStackCardId: "B03", qty: 7 },
    { destinationStackCardId: "B04", qty: 5 }
  ]), 20);
  assert.throws(() => validateBinTransferAllocations(20, [
    { destinationStackCardId: "B02", qty: 8 },
    { destinationStackCardId: "B02", qty: 12 }
  ]), /only once/);
  assert.throws(() => validateBinTransferAllocations(20, [
    { destinationStackCardId: "B02", qty: 8 }
  ]), /exactly match/);
  assert.throws(() => validateBinTransferAllocations(9, [
    { destinationStackCardId: "B02", qty: 10 }
  ]), /exactly match/);
});

test("BIN transfer shortage weight is allocated proportionally without rounding loss", () => {
  const allocations = allocateTransferWeight(220, 5, [
    { destinationStackCardId: "B02", qty: 2 },
    { destinationStackCardId: "B03", qty: 3 }
  ]);
  assert.deepEqual(allocations.map(item => item.weightKg), [88, 132]);
  assert.equal(allocations.reduce((sum, item) => sum + item.weightKg, 0), 220);
});

test("duplicate keys normalize spaces and case and require all three values to match", () => {
  const original = stackCardDuplicateFields(" BIN-001 ", "MAT-100", " Raw Material ");
  assert.deepEqual(original, stackCardDuplicateFields("bin-001", " mat-100 ", "raw material"));
  assert.notDeepEqual(original, stackCardDuplicateFields("BIN-001", "MAT-200", "Raw Material"));
  assert.notDeepEqual(original, stackCardDuplicateFields("BIN-001", "MAT-100", "Finished Goods"));
  assert.notDeepEqual(original, stackCardDuplicateFields("BIN-002", "MAT-100", "Raw Material"));
  assert.equal(normalizePlantCode(" plant-01 "), "PLANT-01");
  assert.equal(plantCodeMatchPattern(" Plant-01 ").test("plant-01 "), true);
});

test("rejects an outward movement that overdraws stock", () => {
  const candidate = { _id: "new", type: "OUTWARD" as const, qty: 21, dateTime: "2026-04-02T10:00:00Z" };
  assert.throws(() => checkOutwardTimeline(20, [candidate], "new"), /Outward quantity exceeds available stock/);
});

test("rejects a back-dated outward that would make a later movement negative", () => {
  const timeline = [
    { _id: "new", type: "OUTWARD" as const, qty: 20, dateTime: "2026-04-02T10:00:00Z" },
    { _id: "later", type: "OUTWARD" as const, qty: 85, dateTime: "2026-04-03T10:00:00Z" }
  ];
  assert.throws(() => checkOutwardTimeline(100, timeline, "new"), /later stock balance negative/);
});

test("dashboard category totals include configured non-default categories", () => {
  assert.deepEqual(categoryTotals({ Good: 12, Damage: 3, Rejection: 1, Scrap: 4 }), { good: 12, damage: 3, rejection: 1, total: 16 });
});

test("dashboard Stock Report groups duplicate product codes within a plant and keeps plants separate", () => {
  const rows = aggregateDashboardProductRows([
    { plantCode: "ID20", materialId: "m1", materialIds: ["m1"], materialCode: "P-10", materialName: "Product", qtyType: "Bag", good: 10, damage: 2, total: 999, weightMT: 0.6 },
    { plantCode: "id20", materialId: "m2", materialIds: ["m2"], materialCode: "p-10", materialName: "Product", qtyType: "Bag", good: 3, damage: 1, total: 999, weightMT: 0.2 },
    { plantCode: "ID23", materialId: "m3", materialIds: ["m3"], materialCode: "P-10", materialName: "Product", qtyType: "Bag", good: 4, damage: 0, total: 999, weightMT: 0.2 }
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map(row => [row.plantCode, row.materialCode, row.good, row.damage, row.total, row.weightMT, row.materialIds]),
    [
      ["ID20", "P-10", 13, 3, 16, 0.8, ["m1", "m2"]],
      ["ID23", "P-10", 4, 0, 4, 0.2, ["m3"]]
    ]
  );
});

test("Excel export is an Excel-readable workbook and safely encodes text cells", async () => {
  const workbook = createExcelWorkbook([["Product Name"], ["A&B <Product>"]]);
  const content = await workbook.text();
  assert.match(workbook.type, /application\/vnd\.ms-excel/);
  assert.match(content, /A&amp;B &lt;Product&gt;/);
});

test("calculates MT weight from material pack weight", () => {
  assert.equal(weightMT(45, "Bag", 50), 2.25);
  assert.equal(weightMT(95, "Box", 25), 2.375);
  assert.equal(weightMT(95, "MT", 25), 95);
});

test("extracts pack weight in KG from material names for the migration", () => {
  assert.equal(parsePackWeightKg("SODAKARB BAG 50 KG"), 50);
  assert.equal(parsePackWeightKg("SODA ASH LIGHT-1000KG JUMBO BAG"), 1000);
  assert.equal(parsePackWeightKg("Unspecified material"), null);
});

test("material plant assignments support legacy single-plant and shared multi-plant records", () => {
  assert.deepEqual(materialPlantCodes({ plantCode: "id20" }), ["ID20"]);
  const shared = { plantCode: "ID20", plantCodes: ["ID20", "ID23"] };
  assert.deepEqual(materialPlantCodes(shared), ["ID20", "ID23"]);
  assert.equal(isMaterialAssignedToPlant(shared, "id23"), true);
  assert.equal(isMaterialAssignedToPlant(shared, "ID24"), false);
});

test("converts material quantities without changing their physical weight", () => {
  assert.equal(convertQuantity(40, { qtyType: "Bag", packWeight: 25 }, { qtyType: "MT", packWeight: 20 }), 1);
  assert.equal(convertQuantity(1, { qtyType: "MT", packWeight: 25 }, { qtyType: "Box", packWeight: 20 }), 50);
  assert.throws(() => convertQuantity(4, { qtyType: "Bag", packWeight: 0 }, { qtyType: "MT", packWeight: 0 }), /source pack weight/);
});

test("parses and enumerates same-prefix alphanumeric BIN ranges", () => {
  assert.deepEqual(parseBinCode("a01"), {
    value: "A01", prefix: "A", sequence: 1, suffixWidth: 2
  });
  assert.deepEqual(enumerateBinRanges([{ from: "a01", to: "A03" }]), ["A01", "A02", "A03"]);
  assert.throws(() => parseBinRange("A01", "B03"), /same letter prefix/);
  assert.throws(() => parseBinRange("A03", "A01"), /less than or equal/);
});

test("sub-user permissions are scoped to assigned pages and plants", () => {
  const user: SessionUser = { id: "u1", fullName: "Supervisor", username: "shift1", role: "sub-user", accessPages: ["inventory"], accessPlants: ["P1"] };
  assert.equal(hasPageAccess(user, "inventory"), true);
  assert.equal(hasPageAccess(user, "reports"), false);
  assert.equal(hasPlantAccess(user, "P1"), true);
  assert.equal(hasPlantAccess(user, "P2"), false);
});

test("Category Master actions are independently permission checked", () => {
  const viewer: SessionUser = {
    id: "u2", fullName: "Category Viewer", username: "viewer", role: "sub-user",
    accessPages: [], accessPlants: ["P1"], categoryPermissions: ["view"]
  };
  const admin: SessionUser = {
    id: "a1", fullName: "Administrator", username: "admin", role: "admin",
    accessPages: [], accessPlants: []
  };
  assert.equal(hasAnyCategoryMasterPermission(viewer), true);
  assert.equal(hasCategoryMasterPermission(viewer, "view"), true);
  assert.equal(hasCategoryMasterPermission(viewer, "add"), false);
  assert.equal(hasCategoryMasterPermission(viewer, "edit"), false);
  assert.equal(hasCategoryMasterPermission(viewer, "delete"), false);
  assert.equal(hasAnyCategoryMasterPermission(admin), true);
  assert.equal(hasCategoryMasterPermission(admin, "delete"), true);
});

test("dashboard categories show non-zero linked balances without inventing uncategorised stock", () => {
  const rows = buildPlantCategoryBalances(
    ["Good Stock", "Damage Stock", "Uncategorised"],
    new Map([["good stock", 100], ["damage stock", 0], ["uncategorised", 0]]),
    new Map([["good", new Set(["Bag"])], ["damage", new Set(["Bag"])]]),
    new Set(["Bag"]),
    new Map([["good stock", 18.98]])
  );
  assert.deepEqual(rows, [
    { categoryName: "Good Stock", quantity: 100, weightMT: 18.98, unit: "Bag" }
  ]);
  assert.equal(rows.reduce((sum, row) => sum + row.quantity, 0), 100);
  assert.deepEqual(buildPlantCategoryBalances(["Uncategorised"], new Map([["uncategorised", 12]]), new Map(), new Set(["Bag"])), [
    { categoryName: "Uncategorised", quantity: 12, weightMT: 0, unit: "Bag" }
  ]);
});

test("Stack Card category text resolves to its stable plant category ID, including the Good/Good Stock legacy alias", () => {
  const categories = [
    { _id: "good-id", plantId: "plant-1", plantCode: "ID20", categoryName: "Good Stock", historicalNames: [] },
    { _id: "damage-id", plantId: "plant-1", plantCode: "ID20", categoryName: "Damage Stock", historicalNames: [] }
  ];
  assert.equal(findCategoryMasterMatch("  gOoD  ", categories).category?._id, "good-id");
  assert.equal(categoryNamesMatch("Good", "Good Stock"), true);
  assert.deepEqual(categoryNameVariants("Good Stock"), ["Good Stock", "good"]);
  const balances = buildStackCardCategoryBalances([
    { _id: "card-1", plantCode: "ID20", binNo: "B01", materialId: "material-1", category: "Good", categoryId: "good-id" },
    { _id: "card-2", plantCode: "ID20", binNo: "B02", materialId: "material-1", category: "Damage" }
  ], [
    { _id: { stackCardId: "card-1", plantCode: "ID20", binNo: "B01", materialId: "material-1", category: "Good" }, balance: 45 },
    { _id: { stackCardId: null, plantCode: "ID20", binNo: "B02", materialId: "material-1", category: "Damage" }, balance: 5 }
  ], categories);
  assert.deepEqual(balances.map(row => [row.categoryId, row.categoryName, row.balance]), [
    ["good-id", "Good Stock", 45],
    ["damage-id", "Damage Stock", 5]
  ]);
  assert.equal(balances.every(row => row.hasTransactions), true);
});

test("plant category options exclude inactive records, deduplicate names, and sort alphabetically", () => {
  assert.deepEqual(uniquePlantCategoryOptions([
    { _id: "damage", categoryName: "Damage Stock", status: "Active" },
    { _id: "good-duplicate", categoryName: "good stock", normalizedCategoryName: "good stock", status: "Active" },
    { _id: "good", categoryName: "Good Stock", normalizedCategoryName: "good stock", status: "Active" },
    { _id: "inactive", categoryName: "Rejection Stock", status: "Inactive" }
  ]), [
    { _id: "damage", categoryName: "Damage Stock" },
    { _id: "good", categoryName: "Good Stock" }
  ]);
});

test("a category rename is resolved through its historical name and empty labels remain uncategorised", () => {
  const renamedCategory = {
    _id: "category-id", plantId: "plant-1", plantCode: "ID20",
    categoryName: "Premium", historicalNames: []
  };
  const result = buildStackCardCategoryBalances([
    { _id: "card-1", plantCode: "ID20", binNo: "B01", materialId: "material-1", category: "Good", categoryId: "category-id" },
    { _id: "card-2", plantCode: "ID20", binNo: "B02", materialId: "material-1", category: "" }
  ], [], [renamedCategory]);
  assert.equal(result[0].categoryId, "category-id");
  assert.equal(result[0].categoryName, "Premium");
  assert.equal(result[1].categoryName, "Uncategorised");
});

test("transaction creator and editor display ignores Admin edits", () => {
  const record: any = {
    createdBy: { fullName: "Suryabhan Singh" },
    editHistory: []
  };

  assert.equal(formatRecentTransactionActors(record), "Created by: Suryabhan Singh");
  assert.equal(latestActionFullName(record), "Suryabhan Singh");

  setLatestNonAdminEditor(record, {
    id: "64b000000000000000000001",
    fullName: "Ajay Somra",
    role: "admin"
  }, new Date("2026-04-01T10:00:00Z"));
  assert.equal(formatRecentTransactionActors(record), "Created by: Suryabhan Singh");

  setLatestNonAdminEditor(record, {
    id: "64b000000000000000000002",
    fullName: "Shiv Prasad",
    role: "sub-user"
  }, new Date("2026-04-02T10:00:00Z"));
  record.editHistory.push({
    editedBy: { fullName: "Shiv Prasad", role: "sub-user" },
    editedAt: new Date("2026-04-02T10:00:00Z")
  });
  assert.equal(
    formatRecentTransactionActors(record),
    "Created by: Suryabhan Singh / Edited by: Shiv Prasad"
  );
  assert.equal(latestActionFullName(record), "Shiv Prasad");

  setLatestNonAdminEditor(record, {
    id: "64b000000000000000000003",
    fullName: "Ajay Somra",
    role: "admin"
  }, new Date("2026-04-03T10:00:00Z"));
  record.editHistory.push({
    editedBy: { fullName: "Ajay Somra", role: "admin" },
    editedAt: new Date("2026-04-03T10:00:00Z")
  });
  assert.equal(
    formatRecentTransactionActors(record),
    "Created by: Suryabhan Singh / Edited by: Shiv Prasad"
  );
  assert.equal(latestActionFullName(record), "Shiv Prasad");
});
