"use client";
import { Plus, Check, X } from "lucide-react";
import { useState } from "react";
import { selectClass, inputClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
export default function AddMoreSelect({ options, value, onChange, onAdd, label }: { options: string[]; value: string; onChange: (value: string) => void; onAdd: (value: string) => Promise<void>; label: string }) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!name.trim()) return;
    setBusy(true);
    try { await onAdd(name.trim()); onChange(name.trim()); setName(""); setAdding(false); }
    finally { setBusy(false); }
  }
  return <div><div className="flex gap-2"><select value={value} onChange={event => onChange(event.target.value)} className={selectClass}><option value="">{t("Select {label}", { label: t(label) })}</option>{options.map(option => <option key={option}>{option}</option>)}</select><button type="button" aria-label={t("Add {label}", { label: t(label) })} onClick={() => setAdding(!adding)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line text-forest hover:bg-mint">{adding ? <X size={17}/> : <Plus size={17}/>}</button></div>{adding && <div className="mt-2 flex gap-2"><input autoFocus value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void add(); } }} className={inputClass} placeholder={t("New {label}", { label: t(label) })}/><button type="button" disabled={busy || !name.trim()} onClick={add} aria-label={t("Save")} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-forest text-white disabled:opacity-50"><Check size={17}/></button></div>}</div>;
}
