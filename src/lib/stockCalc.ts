export type StockMovement = {
  _id: unknown;
  type: "OPENING" | "INWARD" | "OUTWARD";
  qty: number;
  balanceQtyDelta?: number;
  weightKg?: number;
  shortageKg?: number;
  dateTime: Date | string;
  isDeleted?: boolean;
};
export function movementSign(type: StockMovement["type"]) { return type === "OUTWARD" ? -1 : 1; }
export function movementQuantity(transaction: StockMovement) {
  return transaction.balanceQtyDelta ?? transaction.qty;
}
export function movementWeightKg(transaction: StockMovement, qtyType: string, packWeightKg: number) {
  const explicitWeightKg = transaction.weightKg;
  const hasExplicitWeight = explicitWeightKg !== undefined && explicitWeightKg !== 0;
  const weightKg = hasExplicitWeight
    ? explicitWeightKg
    : quantityWeightKg(transaction.qty, qtyType, packWeightKg);
  return weightKg + (transaction.type === "OUTWARD" && hasExplicitWeight ? transaction.shortageKg || 0 : 0);
}
export function calculateRunningBalance<T extends StockMovement>(transactions: T[], openingBalance = 0) {
  let balance = openingBalance;
  return [...transactions].sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id)))
    .map(transaction => {
      if (!transaction.isDeleted) balance += movementQuantity(transaction) * movementSign(transaction.type);
      return { ...transaction, balance };
    });
}
export function negativeBalanceDate(transactions: StockMovement[], openingBalance = 0) {
  let balance = openingBalance;
  const ordered = [...transactions].filter(transaction => !transaction.isDeleted).sort((a, b) =>
    new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id))
  );
  for (const transaction of ordered) {
    balance += movementQuantity(transaction) * movementSign(transaction.type);
    if (balance < 0) return transaction.dateTime;
  }
  return null;
}

export function negativeWeightDate(
  transactions: StockMovement[],
  qtyType: string,
  packWeightKg: number,
  openingBalanceKg = 0
) {
  let balanceKg = openingBalanceKg;
  const ordered = [...transactions].filter(transaction => !transaction.isDeleted).sort((a, b) =>
    new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id))
  );
  for (const transaction of ordered) {
    const weightKg = movementWeightKg(transaction, qtyType, packWeightKg);
    balanceKg += weightKg * movementSign(transaction.type);
    if (balanceKg < -1e-8) return transaction.dateTime;
  }
  return null;
}

export function checkOutwardTimeline(openingBalance: number, timeline: StockMovement[], candidateId: unknown) {
  let balance = openingBalance;
  for (const transaction of timeline) {
    balance += movementQuantity(transaction) * movementSign(transaction.type);
    if (balance < 0) {
      if (String(transaction._id) === String(candidateId)) throw new Error(`Outward quantity exceeds available stock (${balance + movementQuantity(transaction)}).`);
      throw new Error("This back-dated outward would make a later stock balance negative.");
    }
  }
  return balance;
}

export function checkOutwardWeightTimeline(
  openingBalanceKg: number,
  timeline: StockMovement[],
  candidateId: unknown,
  qtyType: string,
  packWeightKg: number
) {
  let balanceKg = openingBalanceKg;
  for (const transaction of timeline) {
    const weightKg = movementWeightKg(transaction, qtyType, packWeightKg);
    balanceKg += weightKg * movementSign(transaction.type);
    if (balanceKg < -1e-8) {
      if (String(transaction._id) === String(candidateId)) throw new Error("Outward weight exceeds available stock.");
      throw new Error("This back-dated outward would make a later stock weight negative.");
    }
  }
  return balanceKg;
}

export function quantityWeightKg(quantity: number, qtyType: string, packWeightKg: number) {
  return qtyType === "MT" ? quantity * 1000 : quantity * packWeightKg;
}

export function calculateRunningWeight<T extends StockMovement>(
  transactions: T[],
  qtyType: string,
  packWeightKg: number,
  openingBalanceKg = 0
) {
  let balanceKg = openingBalanceKg;
  return [...transactions]
    .sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id)))
    .map(transaction => {
      if (!transaction.isDeleted) {
        const weight = movementWeightKg(transaction, qtyType, packWeightKg);
        balanceKg += weight * movementSign(transaction.type);
      }
      return { ...transaction, balanceWeight: balanceKg / 1000 };
    });
}

type StackCardWeightRow = Pick<StockMovement, "dateTime" | "isDeleted"> & { balanceWeight: number };

export function getStackCardWeight(
    card: { rows: StackCardWeightRow[] },
    asOfDate?: Date | string
) {
    const asOfTime = asOfDate === undefined ? Number.POSITIVE_INFINITY : new Date(asOfDate).getTime();
    if (!Number.isFinite(asOfTime) && asOfTime !== Number.POSITIVE_INFINITY) {
      throw new Error("Invalid Stack Card balance date.");
    }
    const latest = card.rows.reduce<StackCardWeightRow | undefined>((current, row) => {
      const rowTime = new Date(row.dateTime).getTime();
      return row.isDeleted || !Number.isFinite(rowTime) || rowTime > asOfTime ? current : row;
    }, undefined);
    return latest?.balanceWeight ?? 0;
}

export function getLatestCardBalance<T extends StockMovement>(
  transactions: T[],
  qtyType: string,
  packWeightKg: number,
  asOf?: Date | string
) {
  const asOfTime = asOf === undefined ? Number.POSITIVE_INFINITY : new Date(asOf).getTime();
  if (!Number.isFinite(asOfTime) && asOfTime !== Number.POSITIVE_INFINITY) {
    throw new Error("Invalid Stack Card balance date.");
  }
  const relevantTransactions = transactions.filter(transaction =>
    new Date(transaction.dateTime).getTime() <= asOfTime
  );
  const quantityRows = calculateRunningBalance(relevantTransactions);
  const weightRows = calculateRunningWeight(relevantTransactions, qtyType, packWeightKg);
  const rows = quantityRows.map((transaction, index) => ({
    ...transaction,
    balanceWeight: weightRows[index].balanceWeight
  }));
  return {
    rows,
    balance: rows.reduce<typeof rows[number] | undefined>(
      (current, row) => row.isDeleted ? current : row,
      undefined
    )?.balance ?? 0,
    weightMT: getStackCardWeight({ rows }, asOf)
  };
}

export function categoryTotals(values: Record<string, number>) {
  const good = values.Good || 0;
  const damage = values.Damage || 0;
  const rejection = values.Rejection || 0;
  return { good, damage, rejection, total: good + damage + rejection };
}
