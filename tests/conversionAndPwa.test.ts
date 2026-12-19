import test from "node:test";
import assert from "node:assert/strict";
import { apiError } from "../src/lib/auth";
import {
  assertConversionTimelinesNonNegative,
  calculateConversionPairUpdate,
  resolveConversionOutwardId
} from "../src/lib/conversionEdit";
import {
  assertTransactionDeleteAdmin,
  assertTransactionEditAccess,
  isConversionDestination,
  isConversionTransaction
} from "../src/lib/transactionDeletion";
import {
  INSTALL_BANNER_DISMISSED_KEY,
  isNativePlatform,
  isStandaloneMode,
  persistInstallBannerDismissed,
  readInstallBannerDismissed,
  shouldShowInstallBanner
} from "../src/lib/pwaInstall";

test("conversion edit resolves source outward ID from either linked row", () => {
  assert.equal(
    resolveConversionOutwardId({ _id: "out1", type: "OUTWARD", transitType: "CONVERSION" }),
    "out1"
  );
  assert.equal(
    resolveConversionOutwardId({ _id: "in1", type: "INWARD", transitType: "CONVERSION", conversionOutwardId: "out1" }),
    "out1"
  );
  assert.equal(
    resolveConversionOutwardId({ _id: "disp1", type: "OUTWARD", transitType: "DISPATCH" }),
    null
  );
});

test("conversion edit recalculates converted quantity and source weight consistently", () => {
  const updated = calculateConversionPairUpdate({
    sourceQty: 2,
    sourceMaterial: { _id: "matA", qtyType: "MT", packWeight: 0 },
    targetMaterial: { _id: "matB", qtyType: "BAGS", packWeight: 50 }
  });
  assert.deepEqual(updated, { qty: 2, conversionQty: 40, weightKg: 2000 });

  assert.throws(
    () => calculateConversionPairUpdate({
      sourceQty: 0,
      sourceMaterial: { _id: "matA", qtyType: "MT", packWeight: 0 },
      targetMaterial: { _id: "matB", qtyType: "BAGS", packWeight: 50 }
    })
  );
  assert.throws(
    () => calculateConversionPairUpdate({
      sourceQty: 1,
      sourceMaterial: { _id: "matA", qtyType: "MT", packWeight: 0 },
      targetMaterial: { _id: "matA", qtyType: "MT", packWeight: 0 }
    }),
    /different from the original material/
  );
});

test("conversion edit rejects changes that make source, destination, or later running balances negative", () => {
  // Valid timelines pass.
  assert.doesNotThrow(() => assertConversionTimelinesNonNegative([
    {
      label: "source BIN A01",
      qtyType: "BAGS",
      packWeight: 50,
      rows: [
        { _id: "1", type: "OPENING", qty: 100, dateTime: "2026-12-01T09:00:00Z" },
        { _id: "2", type: "OUTWARD", qty: 60, dateTime: "2026-12-02T09:00:00Z" },
        { _id: "3", type: "OUTWARD", qty: 40, dateTime: "2026-12-03T09:00:00Z" }
      ]
    },
    {
      label: "destination BIN B01",
      qtyType: "MT",
      packWeight: 0,
      rows: [
        { _id: "4", type: "OPENING", qty: 0, dateTime: "2026-12-01T09:00:00Z" },
        { _id: "5", type: "INWARD", qty: 3, weightKg: 3000, dateTime: "2026-12-02T09:00:00Z" },
        { _id: "6", type: "OUTWARD", qty: 2, dateTime: "2026-12-04T09:00:00Z" }
      ]
    }
  ]));

  // Increasing conversion outward qty makes a later outward on source negative.
  assert.throws(
    () => assertConversionTimelinesNonNegative([
      {
        label: "source BIN A01",
        qtyType: "BAGS",
        packWeight: 50,
        rows: [
          { _id: "1", type: "OPENING", qty: 100, dateTime: "2026-12-01T09:00:00Z" },
          { _id: "2", type: "OUTWARD", qty: 70, dateTime: "2026-12-02T09:00:00Z" },
          { _id: "3", type: "OUTWARD", qty: 40, dateTime: "2026-12-03T09:00:00Z" }
        ]
      }
    ]),
    /source BIN A01 balance negative/
  );

  // Decreasing conversion inward qty makes a later outward on destination negative.
  assert.throws(
    () => assertConversionTimelinesNonNegative([
      {
        label: "destination BIN B01",
        qtyType: "MT",
        packWeight: 0,
        rows: [
          { _id: "4", type: "OPENING", qty: 0, dateTime: "2026-12-01T09:00:00Z" },
          { _id: "5", type: "INWARD", qty: 1, weightKg: 1000, dateTime: "2026-12-02T09:00:00Z" },
          { _id: "6", type: "OUTWARD", qty: 2, dateTime: "2026-12-04T09:00:00Z" }
        ]
      }
    ]),
    /destination BIN B01 balance negative/
  );
});

test("conversion delete is admin-only (403 for non-admin) while creator can edit", () => {
  assert.doesNotThrow(() => assertTransactionDeleteAdmin("admin"));
  assert.throws(() => assertTransactionDeleteAdmin("sub-user"), /FORBIDDEN/);
  const forbiddenResponse = apiError(new Error("FORBIDDEN"));
  assert.equal(forbiddenResponse.status, 403);

  const conversionOutward = { type: "OUTWARD", transitType: "CONVERSION", createdBy: { userId: "u1" } };
  const conversionInward = { type: "INWARD", transitType: "CONVERSION", conversionOutwardId: "out1", createdBy: { userId: "u1" } };
  assert.equal(isConversionTransaction(conversionOutward), true);
  assert.equal(isConversionDestination(conversionOutward), false);
  assert.equal(isConversionTransaction(conversionInward), true);
  assert.equal(isConversionDestination(conversionInward), true);

  // Creator sub-user and admin can edit; other sub-user gets FORBIDDEN.
  assert.doesNotThrow(() => assertTransactionEditAccess("admin", "admin-id", conversionOutward));
  assert.doesNotThrow(() => assertTransactionEditAccess("sub-user", "u1", conversionOutward));
  assert.doesNotThrow(() => assertTransactionEditAccess("sub-user", "u1", conversionInward));
  assert.throws(() => assertTransactionEditAccess("sub-user", "u2", conversionOutward), /FORBIDDEN/);
});

test("PWA install banner persists dismissal safely and hides in native or standalone mode", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); }
  };
  assert.equal(readInstallBannerDismissed(storage), false);
  assert.equal(persistInstallBannerDismissed(storage), true);
  assert.equal(store.get(INSTALL_BANNER_DISMISSED_KEY), "1");
  assert.equal(readInstallBannerDismissed(storage), true);

  // Failing localStorage must not throw.
  const brokenStorage = {
    getItem: () => { throw new Error("Storage blocked"); },
    setItem: () => { throw new Error("Quota exceeded"); }
  };
  assert.equal(readInstallBannerDismissed(brokenStorage), false);
  assert.equal(persistInstallBannerDismissed(brokenStorage), false);

  assert.equal(isNativePlatform({ SikkaNative: {} }), true);
  assert.equal(isNativePlatform({ Capacitor: { isNativePlatform: () => true } }), true);
  assert.equal(isNativePlatform({ Capacitor: { isNativePlatform: () => false } }), false);
  assert.equal(isStandaloneMode({ matchMedia: () => ({ matches: true }) }, {}), true);
  assert.equal(isStandaloneMode({ matchMedia: () => ({ matches: false }) }, { standalone: true }), true);
  assert.equal(isStandaloneMode({ matchMedia: () => ({ matches: false }) }, { standalone: false }), false);

  assert.equal(shouldShowInstallBanner({ hasPrompt: true, isInstalled: false, isNative: false, isDismissed: false }), true);
  assert.equal(shouldShowInstallBanner({ hasPrompt: false, isInstalled: false, isNative: false, isDismissed: false }), false);
  assert.equal(shouldShowInstallBanner({ hasPrompt: true, isInstalled: true, isNative: false, isDismissed: false }), false);
  assert.equal(shouldShowInstallBanner({ hasPrompt: true, isInstalled: false, isNative: true, isDismissed: false }), false);
  assert.equal(shouldShowInstallBanner({ hasPrompt: true, isInstalled: false, isNative: false, isDismissed: true }), false);
});
