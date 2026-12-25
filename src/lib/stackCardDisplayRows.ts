import type { Tx } from "@/types";
import { isBinToBinTransfer } from "@/lib/transitType";
import { latestActionFullName as getLatestActionFullName } from "@/lib/transactionActor";

export const STACK_CARD_COLUMNS = [
  { title: "Date", width: "9%" },
  { title: "Transit Type", width: "10%" },
  { title: "Opening", width: "8%" },
  { title: "Inward Qty", width: "8%" },
  { title: "Outward Qty", width: "8%" },
  { title: "Truck No.", width: "9%" },
  { title: "Document No.", width: "16%" },
  { title: "Balance Qty", width: "9%" },
  { title: "Weight MT", width: "8%" },
  { title: "Supervisor", width: "15%" }
] as const;

export type StackCardDisplayRow = {
  tx: Tx;
  date: string;
  transitType: string;
  documentNo: string;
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

export function formatStackCardWeightMT(value: number) {
  return Number(value || 0).toFixed(3);
}

export function latestActionFullName(tx: Tx) {
  return getLatestActionFullName(tx);
}

function formatStackCardDocumentNo(tx: Tx) {
  const documentNo = tx.documentNo || "";
  if (!isBinToBinTransfer(tx.transitType || "")) return documentNo;

  if (tx.type === "INWARD" && documentNo && !/\(\s*[\d,.]+\s*\)\s*$/.test(documentNo)) {
    return `${documentNo} (${formatStackCardQty(tx.qty)})`;
  }

  if (tx.type !== "OUTWARD" || !/^TO BIN - /i.test(documentNo)) return documentNo;
  const body = documentNo.slice("TO BIN - ".length);
  const pendingMatch = body.match(/\s*·\s*PENDING\s+(.+)$/i);
  const destinationText = pendingMatch ? body.slice(0, pendingMatch.index).trim() : body;
  const destinations = Array.from(destinationText.matchAll(/([A-Z]*\d+)\s*\(([^()]*)\)/gi));
  if (!destinations.length) {
    return tx.shortageKg ? `${documentNo}\nLoss - ${formatStackCardQty(tx.shortageKg)}KG` : documentNo;
  }

  const lines = destinations.map(match => `TO BIN - ${match[1]} (${match[2].trim()})`);
  if (pendingMatch) lines.push(`PENDING ${pendingMatch[1]}`);
  if (tx.shortageKg) lines.push(`Loss - ${formatStackCardQty(tx.shortageKg)}KG`);
  return lines.join("\n");
}

export function buildStackCardDisplayRows(rows: Tx[], openingBalance = 0): StackCardDisplayRow[] {
  let previousBalance = openingBalance;
  return rows.map(tx => {
    const opening = tx.type === "OPENING" ? tx.qty : previousBalance;
    const balance = tx.balance;
    previousBalance = balance;
    return {
      tx,
      date: formatStackCardDate(tx.dateTime),
      transitType: tx.transitType || (tx.type === "OPENING" ? "Opening" : tx.type === "INWARD" ? "Inward" : "Outward"),
      documentNo: formatStackCardDocumentNo(tx),
      opening: formatStackCardQty(opening),
      inward: tx.type === "INWARD" ? formatStackCardQty(tx.qty) : "",
      outward: tx.type === "OUTWARD" ? formatStackCardQty(tx.qty) : "",
      balance: formatStackCardQty(balance),
      weightMT: tx.balanceWeight !== undefined ? formatStackCardWeightMT(tx.balanceWeight) : "-"
    };
  });
}
