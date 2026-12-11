"use client";
import TransactionEditModal from "@/components/inventory/TransactionEditModal";
import { Tx } from "@/types";

export default function EntryUpdateEditDialog({
  transaction,
  onClose,
  onSaved
}: {
  transaction: Tx;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  return <TransactionEditModal transaction={transaction} onClose={onClose} onSaved={() => { void onSaved(); }}/>;
}
