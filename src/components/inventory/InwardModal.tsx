"use client";
import { StockOptions, User } from "@/types";
import TransactionEntry from "@/components/inventory/TransactionEntry";
export default function InwardModal({ user, options, onClose, onSaved }: { user: User; options?: StockOptions; onClose: () => void; onSaved: () => void }) {
  return <TransactionEntry type="INWARD" user={user} options={options} onClose={onClose} onSaved={onSaved}/>;
}
