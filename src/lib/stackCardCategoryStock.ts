import { normalizeDuplicateValue } from "@/lib/duplicateValidation";
import { getLatestCardBalance } from "@/lib/stockCalc";
import type { StockMovement } from "@/lib/stockCalc";

export type CategoryMasterReference = {
  _id: unknown;
  plantId: unknown;
  plantCode?: string;
  categoryName: string;
  historicalNames?: string[];
  status?: "Active" | "Inactive";
};

export type StackCardReference = {
  _id: unknown;
  plantCode: string;
  binNo: string;
  binPrefix?: string;
  binSequence?: number;
  materialId: unknown;
  category: string;
  categoryId?: unknown;
};

export type TransactionBalanceGroup = {
  _id: {
    stackCardId?: unknown;
    plantCode: string;
    binNo: string;
    materialId: unknown;
    category: string;
  };
  balance: number;
  weightBalanceQty?: number;
  explicitWeightKg?: number;
};

export type StackCardCategoryBalance<TCard extends StackCardReference> = {
  card: TCard;
  balance: number;
  weightMT: number;
  weightBalanceQty: number;
  explicitWeightKg: number;
  hasTransactions: boolean;
  categoryId: string | null;
  categoryName: string;
};

export type StackCardLedgerTransaction = StackCardReference & StockMovement & {
  stackCardId?: unknown;
};

const standardCategoryAliases: Record<string, string> = {
  "good stock": "good",
  "damage stock": "damage",
  "rejection stock": "rejection"
};
const standardCategoryNames: Record<string, string> = {
  good: "Good Stock",
  damage: "Damage Stock",
  rejection: "Rejection Stock"
};

export function categoryNameVariants(categoryName: string) {
  const key = normalizeDuplicateValue(categoryName);
  const alias = standardCategoryAliases[key];
  const standardName = standardCategoryNames[key];
  return Array.from(new Set([categoryName.trim(), alias, standardName].filter((name): name is string => Boolean(name))));
}

export function categoryNamesMatch(left: string, right: string) {
  const leftKey = normalizeDuplicateValue(left);
  const rightKey = normalizeDuplicateValue(right);
  if (leftKey === rightKey) return true;
  const leftAlias = standardCategoryAliases[leftKey] || leftKey;
  const rightAlias = standardCategoryAliases[rightKey] || rightKey;
  return leftAlias === rightAlias;
}

function categoryRecordKeys(record: CategoryMasterReference) {
  return [record.categoryName, ...(record.historicalNames || [])]
    .map(name => normalizeDuplicateValue(name))
    .filter(Boolean);
}

export function findCategoryMasterMatch<T extends CategoryMasterReference>(
  categoryName: string,
  categories: T[]
): { category: T | null; ambiguous: boolean } {
  const key = normalizeDuplicateValue(categoryName);
  if (!key) return { category: null, ambiguous: false };
  const exact = categories.filter(record => categoryRecordKeys(record).includes(key));
  if (exact.length === 1) return { category: exact[0], ambiguous: false };
  if (exact.length > 1) return { category: null, ambiguous: true };

  const compatible = categories.filter(record =>
    categoryRecordKeys(record).some(recordKey => categoryNamesMatch(recordKey, key))
  );
  if (compatible.length === 1) return { category: compatible[0], ambiguous: false };
  return { category: null, ambiguous: compatible.length > 1 };
}

export function stackCardCategoryIdentity(record: {
  plantCode: string;
  binNo: string;
  materialId: unknown;
  category: string;
}) {
  return JSON.stringify([
    normalizeDuplicateValue(record.plantCode),
    normalizeDuplicateValue(record.binNo),
    String(record.materialId),
    normalizeDuplicateValue(record.category)
  ]);
}

export function buildStackCardLedgerBalances<
  TCard extends StackCardReference,
  TTransaction extends StackCardLedgerTransaction
>(
  cards: TCard[],
  transactions: TTransaction[],
  categories: CategoryMasterReference[],
  materialsById: ReadonlyMap<string, { qtyType: string; packWeight: number }>,
  asOf: Date | string
): StackCardCategoryBalance<TCard>[] {
  const transactionsByCard = new Map<string, TTransaction[]>();
  const cardIds = new Set(cards.map(card => String(card._id)));
  const cardIdsByIdentity = new Map(cards.map(card => [
    stackCardCategoryIdentity(card),
    String(card._id)
  ]));

  for (const transaction of transactions) {
    const linkedCardId = transaction.stackCardId == null ? "" : String(transaction.stackCardId);
    const cardId = linkedCardId
      ? cardIds.has(linkedCardId) ? linkedCardId : ""
      : cardIdsByIdentity.get(stackCardCategoryIdentity(transaction)) || "";
    if (!cardId) continue;
    const group = transactionsByCard.get(cardId) || [];
    group.push(transaction);
    transactionsByCard.set(cardId, group);
  }

  return buildStackCardCategoryBalances(cards, [], categories).map(stock => {
    const ledger = transactionsByCard.get(String(stock.card._id)) || [];
    const material = materialsById.get(String(stock.card.materialId));
    const latest = material
      ? getLatestCardBalance(ledger, material.qtyType, material.packWeight, asOf)
      : { balance: 0, weightMT: 0 };
    return {
      ...stock,
      balance: latest.balance,
      weightMT: latest.weightMT,
      hasTransactions: ledger.some(transaction => !transaction.isDeleted)
    };
  });
}

export function buildStackCardCategoryBalances<TCard extends StackCardReference>(
  cards: TCard[],
  transactionGroups: TransactionBalanceGroup[],
  categories: CategoryMasterReference[]
): StackCardCategoryBalance<TCard>[] {
  const balancesByCard = new Map<string, {
    balance: number;
    weightBalanceQty: number;
    explicitWeightKg: number;
    hasTransactions: boolean;
  }>();
  const cardIdsByIdentity = new Map(cards.map(card => [
    stackCardCategoryIdentity(card),
    String(card._id)
  ]));

  for (const group of transactionGroups) {
    const linkedCardId = group._id.stackCardId == null ? "" : String(group._id.stackCardId);
    const cardId = linkedCardId || cardIdsByIdentity.get(stackCardCategoryIdentity(group._id));
    if (!cardId) continue;
    const current = balancesByCard.get(cardId) || {
      balance: 0, weightBalanceQty: 0, explicitWeightKg: 0, hasTransactions: false
    };
    current.balance += group.balance;
    current.weightBalanceQty += group.weightBalanceQty || 0;
    current.explicitWeightKg += group.explicitWeightKg || 0;
    current.hasTransactions = true;
    balancesByCard.set(cardId, current);
  }

  const categoriesByPlant = new Map<string, CategoryMasterReference[]>();
  for (const category of categories) {
    const plantCode = normalizeDuplicateValue(category.plantCode || "");
    const plantCategories = categoriesByPlant.get(plantCode) || [];
    plantCategories.push(category);
    categoriesByPlant.set(plantCode, plantCategories);
  }
  const categoryById = new Map(categories.map(category => [String(category._id), category]));

  return cards.map(card => {
    const categoryByCardId = card.categoryId == null ? undefined : categoryById.get(String(card.categoryId));
    const existing = categoryByCardId?.plantCode && normalizeDuplicateValue(categoryByCardId.plantCode) === normalizeDuplicateValue(card.plantCode)
      ? categoryByCardId
      : undefined;
    const plantCategories = categoriesByPlant.get(normalizeDuplicateValue(card.plantCode)) || [];
    const matched = existing || findCategoryMasterMatch(card.category || "", plantCategories).category;
    const categoryName = matched?.categoryName?.trim() || card.category?.trim() || "Uncategorised";
    const stock = balancesByCard.get(String(card._id));
    return {
      card,
      balance: stock?.balance || 0,
      weightMT: 0,
      weightBalanceQty: stock?.weightBalanceQty || 0,
      explicitWeightKg: stock?.explicitWeightKg || 0,
      hasTransactions: stock?.hasTransactions || false,
      categoryId: matched ? String(matched._id) : null,
      categoryName
    };
  });
}

export function standardCategoryBucket(categoryName: string): "good" | "damage" | "rejection" | null {
  const key = normalizeDuplicateValue(categoryName);
  const normalized = standardCategoryAliases[key] || key;
  if (normalized === "good" || normalized === "damage" || normalized === "rejection") return normalized;
  return null;
}
