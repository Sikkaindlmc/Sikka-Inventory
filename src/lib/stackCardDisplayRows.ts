import type { Tx } from "@/types";
import { weightMT } from "@/lib/weightCalc";

export const STACK_CARD_COLUMNS = [
  { title: "Date", width: "9%" },
  { title: "Transit Type", width: "11%" },
  { title: "Opening", width: "10%" },
  { title: "Inward Qty", width: "10%" },
  { title: "Outward Qty", width: "10%" },
  { title: "Truck No.", width: "12%" },
  { title: "Balance Qty", width: "12%" },
  { title: "Weight MT", width: "10%" },
  { title: "Supervisor", width: "16%" }
] as const;

export type StackCardDisplayRow = {
  tx: Tx;
  date: string;
  transitType: string;
  opening: string;
  inward: string;
  outward: string;
  balance: string;
  weightMT: string;
};

export function formatStackCardDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .format(new Date(value))
    .replaceAll(" ", "-");
}

export function formatStackCardQty(value: number) {
  return Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 3 });
}

export function buildStackCardDisplayRows(rows: Tx[], qtyType: string, packWeight: number): StackCardDisplayRow[] {
  let previousBalance = 0;
  return rows.map(tx => {
    const opening = tx.type === "OPENING" ? tx.qty : previousBalance;
    const balance = tx.balance;
    previousBalance = balance;
    return {
      tx,
      date: formatStackCardDate(tx.dateTime),
      transitType: `${tx.transitType || (tx.type === "OPENING" ? "Opening" : tx.type === "INWARD" ? "Inward" : "Outward")}${
        tx.transitType === "BIN to BIN Move" && tx.documentNo ? `\n${tx.documentNo}` : ""
      }`,
      opening: formatStackCardQty(opening),
      inward: tx.type === "INWARD" ? formatStackCardQty(tx.qty) : "",
      outward: tx.type === "OUTWARD" ? formatStackCardQty(tx.qty) : "",
      balance: formatStackCardQty(balance),
      weightMT: tx.balanceWeight !== undefined
        ? formatStackCardQty(tx.balanceWeight)
        : packWeight > 0 ? formatStackCardQty(weightMT(balance, qtyType, packWeight)) : "-"
    };
  });
}
