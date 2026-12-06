"use client";
import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, Package, Pencil } from "lucide-react";
import { useI18n } from "@/i18n";
export type EntryType = "INWARD" | "OUTWARD" | "OPENING";
export type InventoryActionType = EntryType | "ENTRY_UPDATE";
const items: { type: InventoryActionType; title: string; description: string; tone: string; icon: typeof Package }[] = [
  { type: "INWARD", title: "INWARD", description: "Record incoming stock", tone: "bg-[#1d684d] hover:bg-[#18583f] active:bg-[#124a35]", icon: ArrowDownToLine },
  { type: "OUTWARD", title: "OUTWARD", description: "Issue stock from a BIN", tone: "bg-[#c76a1b] hover:bg-[#ad5915] active:bg-[#944a10]", icon: ArrowUpFromLine },
  { type: "ENTRY_UPDATE", title: "ENTRY UPDATE", description: "Correct or delete an entry", tone: "bg-[#397b83] hover:bg-[#306a71] active:bg-[#285960]", icon: Pencil },
  { type: "OPENING", title: "ADD STACK CARD", description: "Set an opening balance", tone: "bg-[#4b50a4] hover:bg-[#40458e] active:bg-[#363b7a]", icon: Package }
];
export default function InventoryActions({ onSelect }: { onSelect: (type: InventoryActionType) => void }) {
  const { t } = useI18n();
  return <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{items.map(item => { const Icon = item.icon; return <button key={item.type} type="button" onClick={() => onSelect(item.type)} className={`group flex min-h-24 items-center gap-3 rounded-2xl px-4 py-4 text-left text-white shadow-[0_8px_20px_rgba(16,54,39,0.12)] transition duration-150 hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 active:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 sm:min-h-28 sm:gap-4 sm:px-5 ${item.tone}`}><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/20 bg-white/15 sm:h-12 sm:w-12"><Icon size={22} strokeWidth={2.2}/></span><span className="min-w-0"><b className="block text-sm tracking-wide">{t(item.title)}</b><span className="mt-1 block text-xs leading-5 text-white/85">{t(item.description)}</span></span><ChevronRight size={18} className="ml-auto shrink-0 text-white/75 transition group-hover:translate-x-0.5 group-hover:text-white"/></button>; })}</div>;
}
