import test from "node:test";
import assert from "node:assert/strict";
import mongoose, { type Model } from "mongoose";
import { User } from "../src/models/User";
import { Plant } from "../src/models/Plant";
import { Material } from "../src/models/Material";
import { BinRange } from "../src/models/BinRange";
import { QtyType } from "../src/models/QtyType";
import { Category } from "../src/models/Category";
import { CategoryMaster } from "../src/models/CategoryMaster";
import { CategoryMasterAudit } from "../src/models/CategoryMasterAudit";
import { Transaction, StockLock } from "../src/models/Transaction";
import { StackCard } from "../src/models/StackCard";
import { TransactionAudit } from "../src/models/TransactionAudit";
import { TransitTypeEntry } from "../src/models/TransitType";
import { FinancialYear } from "../src/models/FinancialYear";
import { normalizeCategoryValue, normalizeQtyType } from "../src/lib/textNormalization";

function hasIndex<T>(model: Model<T>, expectedKeys: Record<string, number>, unique: boolean) {
  return model.schema.indexes().some(([keys, options]) =>
    JSON.stringify(keys) === JSON.stringify(expectedKeys) && Boolean(options.unique) === unique
  );
}

test("models target the intended collections and declare their indexes", () => {
  assert.equal(User.collection.collectionName, "users");
  assert.equal(Plant.collection.collectionName, "plants");
  assert.equal(Material.collection.collectionName, "materials");
  assert.equal(BinRange.collection.collectionName, "binranges");
  assert.equal(QtyType.collection.collectionName, "qtytypes");
  assert.equal(Category.collection.collectionName, "categories");
  assert.equal(CategoryMaster.collection.collectionName, "plant_categories");
  assert.equal(CategoryMasterAudit.collection.collectionName, "plant_category_audits");
  assert.equal(Transaction.collection.collectionName, "transactions");
  assert.equal(TransactionAudit.collection.collectionName, "transaction_audits");
  assert.equal(TransitTypeEntry.collection.collectionName, "transit_types");
  assert.equal(StackCard.collection.collectionName, "stackcards");
  assert.equal(StockLock.collection.collectionName, "stock_locks");
  assert.equal(FinancialYear.collection.collectionName, "financial_years");

  assert.ok(hasIndex(User, { username: 1 }, true));
  assert.ok(hasIndex(Plant, { plantCode: 1 }, true));
  assert.ok(hasIndex(Material, { plantCode: 1, materialCode: 1 }, true));
  assert.ok(hasIndex(BinRange, { plantCode: 1, prefix: 1, fromSequence: 1, toSequence: 1 }, false));
  assert.ok(hasIndex(QtyType, { name: 1 }, true));
  assert.ok(hasIndex(Category, { name: 1 }, true));
  assert.ok(hasIndex(CategoryMaster, { plantId: 1, normalizedCategoryName: 1 }, true));
  assert.ok(hasIndex(CategoryMasterAudit, { categoryId: 1, deletedAt: -1 }, false));
  assert.ok(hasIndex(Transaction, { plantCode: 1, binPrefix: 1, binSequence: 1, stackCardId: 1, dateTime: 1, _id: 1 }, false));
  assert.ok(hasIndex(TransactionAudit, { transactionId: 1, occurredAt: 1 }, false));
  assert.ok(hasIndex(TransitTypeEntry, { plantCode: 1, materialId: 1, inventoryType: 1, normalizedTransitType: 1 }, true));
  assert.ok(hasIndex(StackCard, { financialYear: 1, binNoNormalized: 1, materialCodeNormalized: 1, categoryNormalized: 1 }, true));
  assert.ok(hasIndex(StackCard, { financialYear: 1, plantCode: 1, binNo: 1, materialId: 1, category: 1 }, true));
  assert.ok(hasIndex(StackCard, { categoryId: 1 }, false));
  assert.ok(StackCard.schema.path("categoryId"));
  assert.equal(hasIndex(StockLock, { _id: 1 }, true), false);
  assert.ok(Transaction.schema.path("remarks"));
  assert.equal(TransactionAudit.schema.path("stackCardId").isRequired, false);
});

test("Stack Card and opening transaction models accept zero and reject negative quantities", () => {
  const id = new mongoose.Types.ObjectId();
  const card = new StackCard({
    plantCode: "P01",
    binNo: "B01",
    binNoNormalized: "B01",
    binPrefix: "B",
    binSequence: 1,
    materialCodeNormalized: "M01",
    categoryNormalized: "GOOD",
    materialId: id,
    category: "Good",
    qtyType: "Bag",
    openingQty: 0,
    openingDateTime: new Date(),
    createdBy: { id, fullName: "Admin" }
  });
  assert.equal(card.validateSync(), undefined);
  card.openingQty = -1;
  assert.ok(card.validateSync()?.errors.openingQty);

  const opening = new Transaction({
    type: "OPENING",
    stackCardId: id,
    plantCode: "P01",
    binNo: "B01",
    binPrefix: "B",
    binSequence: 1,
    materialId: id,
    category: "Good",
    qty: 0,
    dateTime: new Date(),
    createdBy: { userId: id, fullName: "Admin" }
  });
  assert.equal(opening.validateSync(), undefined);
  opening.editHistory.push({ editedBy: { fullName: "Legacy admin" }, editedAt: new Date() });
  assert.equal(opening.validateSync(), undefined);
  opening.qty = -1;
  assert.ok(opening.validateSync()?.errors.qty);
});

test("user-entered text preserves document case while vehicle and configured fields are normalized", () => {
  const id = new mongoose.Types.ObjectId();
  const plant = new Plant({
    plantCode: "up16", companyName: "Sikka Logistics", companyLogo: "data:image/png;base64,abc",
    plantAddress: "main road", careOf: "warehouse"
  });
  assert.equal(plant.plantCode, "UP16");
  assert.equal(plant.companyName, "SIKKA LOGISTICS");
  assert.equal(plant.plantAddress, "MAIN ROAD");
  assert.equal(plant.careOf, "WAREHOUSE");
  assert.equal(plant.companyLogo, "data:image/png;base64,abc");

  const material = new Material({
    plantCode: "up16", plantCodes: ["up16"], materialCode: "ab12", materialName: "cotton bags",
    qtyType: "bag", packWeight: 1, loose: false, category: ["Good"]
  });
  assert.equal(material.materialCode, "AB12");
  assert.equal(material.materialName, "COTTON BAGS");
  assert.equal(material.qtyType, "Bag");
  assert.deepEqual(material.plantCodes, ["UP16"]);
  assert.deepEqual(material.category, ["Good"]);

  const user = new User({
    fullName: "Admin User", username: "admin.user", passwordHash: "hash",
    role: "admin", accessPlants: ["up16"]
  });
  assert.equal(user.fullName, "Admin User");
  assert.equal(user.username, "admin.user");
  assert.deepEqual(user.accessPlants, ["UP16"]);

  const transitType = new TransitTypeEntry({
    plantCode: "id23", materialId: id, inventoryType: "INWARD",
    transitType: " sto invoice ", normalizedTransitType: "STO INVOICE"
  });
  assert.equal(transitType.plantCode, "ID23");
  assert.equal(transitType.transitType, "STO INVOICE");
  assert.equal(transitType.normalizedTransitType, "STO INVOICE");

  const transaction = new Transaction({
    type: "INWARD", stackCardId: id, plantCode: "up16", binNo: "a01", binPrefix: "a",
    binSequence: 1, materialId: id, category: "good", qty: 1,
    transitType: "plant to warehouse", truckNo: "up16 ab 1234", documentNo: "doc-1",
    remarks: "received", dateTime: new Date(), createdBy: { userId: id, fullName: "Admin User" }
  });
  assert.equal(transaction.plantCode, "UP16");
  assert.equal(transaction.binNo, "A01");
  assert.equal(transaction.category, "GOOD");
  assert.equal(transaction.transitType, "PLANT TO WAREHOUSE");
  assert.equal(transaction.truckNo, "UP16 AB 1234");
  assert.equal(transaction.documentNo, "doc-1");
  assert.equal(transaction.remarks, "RECEIVED");
  assert.equal(transaction.createdBy.fullName, "Admin User");
  assert.equal(normalizeQtyType("custom pack"), "CUSTOM PACK");
  assert.equal(normalizeCategoryValue("custom category"), "CUSTOM CATEGORY");
});

test("Stack Card accepts legacy incomplete edit history and the current audit shape", () => {
  const id = new mongoose.Types.ObjectId();
  const card = new StackCard({
    plantCode: "P01",
    binNo: "B01",
    binNoNormalized: "B01",
    binPrefix: "B",
    binSequence: 1,
    materialCodeNormalized: "M01",
    categoryNormalized: "GOOD",
    materialId: id,
    category: "Good",
    qtyType: "Bag",
    openingQty: 208,
    openingDateTime: new Date(),
    createdBy: { id, fullName: "Admin" },
    editHistory: [
      { editedBy: { fullName: "Legacy admin" }, editedAt: new Date() },
      {
        editedBy: { userId: String(id), name: "Admin", username: "admin", role: "admin" },
        editedAt: new Date(),
        previousValues: { openingQty: 200 },
        newValues: { openingQty: 208 },
        changedFields: ["openingQty"],
        detailsAvailable: true
      }
    ]
  });

  assert.equal(card.validateSync(), undefined);
});
