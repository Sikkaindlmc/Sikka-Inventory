export type StockMovement = { _id: unknown; type: "OPENING" | "INWARD" | "OUTWARD"; qty: number; dateTime: Date | string; isDeleted?: boolean };
export function movementSign(type: StockMovement["type"]) { return type === "OUTWARD" ? -1 : 1; }
export function calculateRunningBalance<T extends StockMovement>(transactions: T[], openingBalance = 0) {
  let balance = openingBalance;
  return [...transactions].sort((a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id)))
    .map(transaction => {
      if (!transaction.isDeleted) balance += transaction.qty * movementSign(transaction.type);
      return { ...transaction, balance };
    });
}
export function negativeBalanceDate(transactions: StockMovement[], openingBalance = 0) {
  let balance = openingBalance;
  const ordered = [...transactions].filter(transaction => !transaction.isDeleted).sort((a, b) =>
    new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime() || String(a._id).localeCompare(String(b._id))
  );
  for (const transaction of ordered) {
    balance += transaction.qty * movementSign(transaction.type);
    if (balance < 0) return transaction.dateTime;
  }
  return null;
}
export function checkOutwardTimeline(openingBalance: number, timeline: StockMovement[], candidateId: unknown) {
  let balance = openingBalance;
  for (const transaction of timeline) {
    balance += transaction.qty * movementSign(transaction.type);
    if (balance < 0) {
      if (String(transaction._id) === String(candidateId)) throw new Error(`Outward quantity exceeds available stock (${balance + transaction.qty}).`);
      throw new Error("This back-dated outward would make a later stock balance negative.");
    }
  }
  return balance;
}
export function categoryTotals(values: Record<string, number>) {
  const good = values.Good || 0;
  const damage = values.Damage || 0;
  const rejection = values.Rejection || 0;
  return { good, damage, rejection, total: good + damage + rejection };
}
