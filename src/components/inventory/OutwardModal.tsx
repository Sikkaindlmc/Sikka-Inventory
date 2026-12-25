"use client";
import { StockOptions, User } from "@/types";
import TransactionEntry from "@/components/inventory/TransactionEntry";
export default function OutwardModal({ user, options, financialYear, onClose, onSaved }: { user: User; options?: StockOptions; financialYear: string; onClose: () => void; onSaved: () => void }) {
  return <TransactionEntry type="OUTWARD" user={user} options={options} financialYear={financialYear} onClose={onClose} onSaved={onSaved}/>;
}
