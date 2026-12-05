"use client";
import { StockOptions, User } from "@/types";
import TransactionEntry from "@/components/inventory/TransactionEntry";
export default function OutwardModal({ user, options, onClose, onSaved }: { user: User; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  return <TransactionEntry type="OUTWARD" user={user} options={options} onClose={onClose} onSaved={onSaved}/>;
}
