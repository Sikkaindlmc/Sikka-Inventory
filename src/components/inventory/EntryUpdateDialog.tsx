"use client";
import { useState } from "react";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, Pencil, Search, Trash2 } from "lucide-react";
import { dateTime, fetcher, fmt } from "@/lib/client";
import { Material, StackCard, StockOptions, Tx, User } from "@/types";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import EmptyState from "@/components/common/EmptyState";
import DeleteTransactionDialog from "@/components/inventory/DeleteTransactionDialog";
import EntryUpdateEditDialog from "@/components/inventory/EntryUpdateEditDialog";
import { useI18n } from "@/i18n";
import { isBinTransferDestination, isConversionDestination } from "@/lib/transactionDeletion";
import { formatRecentTransactionActors } from "@/lib/transactionActor";

type EntryResult = { items: Tx[]; page: number; pages: number; total: number };
type BinResult = { bins: string[] };
type CardResult = { items: StackCard[] };

function getMaterial(transaction: Tx): Material | null {
  return typeof transaction.materialId === "object" ? transaction.materialId : null;
}

export default function EntryUpdateDialog({
  user,
  options,
  financialYear,
  onClose,
  onChanged
}: {
  user: User;
  options?: StockOptions;
  financialYear: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [plantCode, setPlantCode] = useState("");
  const [inventoryType, setInventoryType] = useState<"INWARD" | "OUTWARD" | "">("");
  const [binNo, setBinNo] = useState("");
  const [stackCardId, setStackCardId] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Tx | null>(null);
  const [deleting, setDeleting] = useState<Tx | null>(null);
  const { t } = useI18n();

  const binsKey = plantCode
    ? `/api/stack-cards?view=bins&financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(plantCode)}`
    : null;
  const { data: binData, error: binError, isLoading: binsLoading } = useSWR<BinResult>(binsKey, fetcher);
  const bins = binData?.bins || [];
  const cardsKey = plantCode && binNo
    ? `/api/stack-cards?financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(plantCode)}&binNo=${encodeURIComponent(binNo)}`
    : null;
  const { data: cardData, error: cardError, isLoading: cardsLoading } = useSWR<CardResult>(cardsKey, fetcher);
  const cards = cardData?.items || [];
  const entriesKey = plantCode && inventoryType && binNo && stackCardId
    ? `/api/transactions/entry-update?financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(plantCode)}&inventoryType=${inventoryType}&binNo=${encodeURIComponent(binNo)}&stackCardId=${encodeURIComponent(stackCardId)}&search=${encodeURIComponent(search)}&page=${page}&limit=20`
    : null;
  const { data: entryData, error: entryError, isLoading: entriesLoading, mutate } = useSWR<EntryResult>(entriesKey, fetcher);
  const filtersComplete = Boolean(plantCode && inventoryType && binNo && stackCardId);

  function choosePlant(value: string) {
    setPlantCode(value);
    setInventoryType("");
    setBinNo("");
    setStackCardId("");
    setSearch("");
    setPage(1);
  }

  function chooseBin(value: string) {
    setBinNo(value);
    setStackCardId("");
    setSearch("");
    setPage(1);
  }

  function chooseInventoryType(value: "INWARD" | "OUTWARD" | "") {
    setInventoryType(value);
    setSearch("");
    setPage(1);
  }

  function updateSearch(value: string) {
    setSearch(value);
    setPage(1);
  }

  async function refreshEntries() {
    setEditing(null);
    setDeleting(null);
    await mutate();
    onChanged();
  }

  return <>
    <Modal title={t("Entry Update")} subtitle={t("Correct or delete an entry")} onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Plant" required>
          <select required value={plantCode} onChange={event => choosePlant(event.target.value)} className={selectClass}>
            <option value="">{t("Select plant")}</option>
            {(options?.plants || []).map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}
          </select>
        </Field>
        <Field label="Inventory Type" required>
          <select required disabled={!plantCode} value={inventoryType} onChange={event => chooseInventoryType(event.target.value as "INWARD" | "OUTWARD" | "")} className={selectClass}>
            <option value="">{plantCode ? t("Select inventory type") : t("Select plant first")}</option>
            <option value="INWARD">{t("Inward")}</option>
            <option value="OUTWARD">{t("Outward")}</option>
          </select>
        </Field>
        <Field label="BIN Number" required>
          <select required disabled={!plantCode || binsLoading || Boolean(binError) || !bins.length} value={binNo} onChange={event => chooseBin(event.target.value)} className={selectClass}>
            <option value="">{!plantCode ? t("Select plant first") : binsLoading ? t("Loading BINs…") : binError ? t("Unable to load BINs") : !bins.length ? t("No Stack Card found. Add a Stack Card first") : t("Select BIN")}</option>
            {bins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
          </select>
          {binError && <p role="alert" className="mt-1 text-[10px] text-red-600">{binError.message}</p>}
        </Field>
        <Field label="Material Name" required>
          <select required disabled={!plantCode || !binNo || cardsLoading || Boolean(cardError) || !cards.length} value={stackCardId} onChange={event => { setStackCardId(event.target.value); setSearch(""); setPage(1); }} className={selectClass}>
            <option value="">{!plantCode || !binNo ? t("Select plant and BIN first") : cardsLoading ? t("Loading materials…") : cardError ? t("Unable to load materials") : !cards.length ? t("No Stack Card found") : t("Select material")}</option>
            {cards.map(card => {
              const material = typeof card.materialId === "object" ? card.materialId : null;
              const materialLabel = material
                ? `${material.materialCode} · ${material.materialName}`
                : t("Material");
              return <option key={card._id} value={card._id}>{materialLabel}{card.category ? ` (${card.category})` : ""}</option>;
            })}
          </select>
          {cardError && <p role="alert" className="mt-1 text-[10px] text-red-600">{cardError.message}</p>}
        </Field>
      </div>

      {!filtersComplete ? <p className="mt-6 rounded-xl bg-canvas px-4 py-6 text-center text-sm text-slate-500">{t("Select plant, inventory type, BIN and material to see entries")}</p> : <>
        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold">{t("Recent {type} entries", { type: t(inventoryType) })}</h3>
            <p className="mt-1 text-[10px] text-slate-500">{entryData?.total || 0} {t("records")} · {t("newest first")}</p>
          </div>
          <label className="relative block w-full sm:max-w-xs">
            <span className="sr-only">{t("Search entries")}</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"/>
            <input type="search" value={search} onChange={event => updateSearch(event.target.value)} placeholder={t("Search transit, vehicle, document…")} className={`${inputClass} pl-9`}/>
          </label>
        </div>

        {entryError ? <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-700">{entryError.message}</p>
          : entriesLoading && !entryData ? <div className="mt-4 space-y-2" aria-label={t("Loading entries")}>{[0, 1, 2].map(row => <div key={row} className="h-12 animate-pulse rounded-lg bg-slate-100"/>)}</div>
          : !entryData?.items.length ? <div className="mt-4"><EmptyState title="No matching entries" note="Try another search or choose a different Inventory Type."/></div>
              : <div className="mt-4 overflow-x-auto rounded-xl border border-line">
                <table className="w-full min-w-[820px] text-left text-xs">
                  <thead className="bg-canvas text-[9px] uppercase tracking-wide text-slate-500"><tr>
                    <th className="px-3 py-3">{t("Date and Time")}</th><th className="px-3 py-3">{t("Transit Type")}</th>
                    <th className="px-3 py-3 text-right">{t(inventoryType === "INWARD" ? "Inward Qty" : "Outward Qty")}</th>
                    <th className="px-3 py-3">{t("Vehicle Number")}</th><th className="px-3 py-3">{t("Document No.")}</th>
                    <th className="px-3 py-3">{t("Status")}</th>{user.role === "admin" && <th className="px-3 py-3">{t("Entered by")}</th>}
                    <th className="px-3 py-3 text-right">{t("Actions")}</th>
                  </tr></thead>
                  <tbody className="divide-y divide-line">
                    {entryData.items.map(entry => {
                      const material = getMaterial(entry);
                      const strike = entry.isDeleted ? "line-through" : "";
                      return <tr key={entry._id} className={entry.isDeleted ? "bg-slate-50 text-slate-500" : ""}>
                        <td className="whitespace-nowrap px-3 py-3"><span className={strike}>{dateTime(entry.dateTime)}</span></td>
                        <td className="px-3 py-3"><span className={strike}>{entry.transitType || "—"}</span></td>
                        <td className={`px-3 py-3 text-right font-semibold ${strike}`}>{fmt(entry.qty)} <span className="text-[9px] font-normal text-slate-400">{material?.qtyType || ""}</span></td>
                        <td className={`px-3 py-3 ${strike}`}>{entry.truckNo || "—"}</td>
                        <td className={`px-3 py-3 ${strike}`}>{entry.documentNo || "—"}</td>
                        <td className="whitespace-nowrap px-3 py-3">{entry.isDeleted
                          ? <span className="rounded-full bg-slate-200 px-2 py-1 text-[9px] font-semibold text-slate-600 no-underline">{t("Deleted")}</span>
                          : <span className="text-[10px] text-emerald-700">{t("Active")}</span>}</td>
                        {user.role === "admin" && <td className={`px-3 py-3 ${strike}`}>{formatRecentTransactionActors(entry)}</td>}
                        <td className="px-3 py-2">
                          {!entry.isDeleted ? <div className="flex items-center justify-end gap-1">
                            <button type="button" onClick={() => setEditing(entry)} aria-label={t("Edit {type} entry", { type: t(entry.type) })} className="grid h-9 w-9 place-items-center rounded-lg border border-line hover:bg-canvas"><Pencil size={14}/></button>
                            {user.role === "admin" && !isBinTransferDestination(entry) && !isConversionDestination(entry) && <button type="button" onClick={() => setDeleting(entry)} aria-label={t("Delete {type} entry", { type: t(entry.type) })} className="grid h-9 w-9 place-items-center rounded-lg border border-line text-red-600 hover:bg-red-50"><Trash2 size={14}/></button>}
                          </div> : <span className="block text-right text-slate-300">—</span>}
                        </td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>}

        {entryData && entryData.pages > 1 && <div className="mt-3 flex items-center justify-between">
          <span className="text-[10px] text-slate-500">{t("Page {page} of {pages}", { page, pages: entryData.pages })}</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage(current => current - 1)} aria-label={t("Previous page")} className="grid h-9 w-9 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={16}/></button>
            <button type="button" disabled={page >= entryData.pages} onClick={() => setPage(current => current + 1)} aria-label={t("Next page")} className="grid h-9 w-9 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={16}/></button>
          </div>
        </div>}
      </>}
    </Modal>
    {editing && <EntryUpdateEditDialog transaction={editing} onClose={() => setEditing(null)} onSaved={refreshEntries}/>}
    {deleting && <DeleteTransactionDialog transaction={deleting} onClose={() => setDeleting(null)} onDeleted={refreshEntries}/>}
  </>;
}
