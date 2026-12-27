"use client";
import useSWR from "swr";
import { FormEvent, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { fetcher, fmt, dateTime } from "@/lib/client";
import { Material, StockOptions, Tx, User } from "@/types";
import Panel from "@/components/common/Panel";
import Loader from "@/components/common/Loader";
import TransactionEditModal from "@/components/inventory/TransactionEditModal";
import DeleteTransactionDialog from "@/components/inventory/DeleteTransactionDialog";
import { useI18n } from "@/i18n";
import { isBinTransferDestination, isConversionDestination } from "@/lib/transactionDeletion";
import { isConversionTransitType } from "@/lib/transitType";
import { formatRecentTransactionActors } from "@/lib/transactionActor";

type Result = {
  items: Tx[];
  pages: number;
  total: number;
  transitTypes?: string[];
  categories?: string[];
};

type Filters = {
  date: string;
  truck: string;
  document: string;
  transit: string;
  plantBin: string;
  material: string;
  category: string;
  quantity: string;
  enteredBy: string;
};

const emptyFilters: Filters = {
  date: "",
  truck: "",
  document: "",
  transit: "",
  plantBin: "",
  material: "",
  category: "",
  quantity: "",
  enteredBy: ""
};

function getMaterial(tx: Tx): Material | null {
  return typeof tx.materialId === "object" ? tx.materialId : null;
}

function getConversionMaterial(tx: Tx): Material | null {
  return typeof tx.conversionMaterialId === "object" ? tx.conversionMaterialId : null;
}

function badge(type: string) {
  return type === "INWARD"
    ? "bg-mint text-forest"
    : type === "OUTWARD"
      ? "bg-amber-50 text-amber-700"
      : "bg-indigo-50 text-indigo-700";
}

export default function InventoryHistory({
  refreshKey = 0,
  user,
  plantCode,
  financialYear,
  options,
  onChanged
}: {
  refreshKey?: number;
  user: User | null;
  plantCode: string;
  financialYear: string;
  options?: StockOptions;
  onChanged?: () => void;
}) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"latest" | "oldest">("latest");
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [pageJump, setPageJump] = useState("");
  const [pageJumpError, setPageJumpError] = useState("");
  const [editing, setEditing] = useState<Tx | null>(null);
  const [deleting, setDeleting] = useState<Tx | null>(null);
  const { t } = useI18n();

  const query = new URLSearchParams({ page: String(page), limit: "20", sort });
  if (plantCode) query.set("plantCode", plantCode);
  query.set("financialYear", financialYear);
  if (filters.date) query.set("date", filters.date);
  if (filters.truck) query.set("truck", filters.truck);
  if (filters.document) query.set("document", filters.document);
  if (filters.transit) query.set("transit", filters.transit);
  if (filters.plantBin) query.set("plantBin", filters.plantBin);
  if (filters.material) query.set("material", filters.material);
  if (filters.category) query.set("categorySearch", filters.category);
  if (filters.quantity) query.set("quantity", filters.quantity);
  if (filters.enteredBy) query.set("enteredBy", filters.enteredBy);

  const { data, error, isLoading, mutate } = useSWR<Result>(
    `/api/inventory/history?${query}`,
    fetcher
  );

  useEffect(() => {
    if (refreshKey) void mutate();
  }, [refreshKey, mutate]);

  useEffect(() => {
    setPage(1);
  }, [plantCode, sort]);

  useEffect(() => {
    setPageJump("");
    setPageJumpError("");
  }, [page, data?.pages]);

  function changed() {
    setEditing(null);
    setDeleting(null);
    onChanged?.();
    void mutate();
  }

  function updateFilter(field: keyof Filters, value: string) {
    setFilters(current => ({ ...current, [field]: value }));
    setPage(1);
  }

  function clearFilters() {
    setFilters(emptyFilters);
    setPage(1);
  }

  function submitPageJump(event: FormEvent) {
    event.preventDefault();
    const pages = data?.pages || 1;
    const raw = pageJump.trim();
    if (!/^\d+$/.test(raw)) {
      setPageJumpError(`Enter a page between 1 and ${pages}`);
      return;
    }
    const target = Number(raw);
    if (!Number.isSafeInteger(target) || target < 1 || target > pages) {
      setPageJumpError(`Enter a page between 1 and ${pages}`);
      return;
    }
    setPageJumpError("");
    setPage(target);
  }

  function actions(tx: Tx) {
    if (user?.role !== "admin" || tx.isDeleted) return null;
    const conversionDestination = isConversionDestination(tx);
    return (
      <div className="flex items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => setEditing(tx)}
          aria-label={t("Edit {type} entry", { type: t(tx.type) })}
          className="grid h-10 w-10 place-items-center rounded-lg border border-line transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest/40"
        >
          <Pencil size={15} />
        </button>
        {!isBinTransferDestination(tx) && !conversionDestination && (
          <button
            type="button"
            onClick={() => setDeleting(tx)}
            aria-label={t("Delete {type} entry", { type: t(tx.type) })}
            className="grid h-10 w-10 place-items-center rounded-lg border border-line text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
    );
  }

  const categoryOptions = Array.from(new Set([
    ...(options?.categories || []).map(option => option.name),
    ...(data?.categories || [])
  ].filter(Boolean))).sort((left, right) => left.localeCompare(right));
  const transitOptions = Array.from(new Set(data?.transitTypes || [])).sort((left, right) => left.localeCompare(right));
  const items = data?.items || [];
  const inputClass = "h-9 w-full min-w-[110px] rounded-lg border border-line bg-white px-2 text-xs outline-none focus:border-forest";

  return <>
    <Panel>
      <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <h2 className="text-sm font-semibold">{t("Recent transactions")}</h2>
          <p className="mt-1 text-xs text-slate-500">{data?.total || 0} {t("records")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={clearFilters} className="min-h-10 rounded-lg border border-line px-3 text-xs font-semibold text-slate-600 hover:bg-canvas">Clear</button>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            <span>{t("Sort by")}</span>
            <select
              value={sort}
              onChange={event => setSort(event.target.value as "latest" | "oldest")}
              className="min-h-10 rounded-lg border border-line bg-white px-3 text-xs font-medium outline-none focus:border-forest"
            >
              <option value="latest">{t("Latest first")}</option>
              <option value="oldest">{t("Oldest first")}</option>
            </select>
          </label>
        </div>
      </div>

      {error ? (
        <div role="alert" className="p-5 text-sm text-red-600">{error.message}</div>
      ) : isLoading ? (
        <Loader />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1600px] text-left text-xs">
              <thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-5 py-3">{t("Type / Date")}</th>
                  <th className="whitespace-nowrap px-4 py-3">{t("Transit Type")}</th>
                  <th className="whitespace-nowrap px-4 py-3">{t("Plant / BIN")}</th>
                  <th className="whitespace-nowrap px-4 py-3">{t("Material")}</th>
                  <th className="whitespace-nowrap px-4 py-3">{t("Category")}</th>
                  <th className="whitespace-nowrap px-4 py-3 text-right">{t("Quantity")}</th>
                  <th className="whitespace-nowrap px-4 py-3">{t("Truck No.")}</th>
                  <th className="whitespace-nowrap px-4 py-3">{t("Document No.")}</th>
                  <th className="whitespace-nowrap px-5 py-3">{t("Entered by")}</th>
                  {user?.role === "admin" && <th className="whitespace-nowrap px-4 py-3 text-right">{t("Actions")}</th>}
                </tr>
                <tr className="border-t border-line bg-white">
                  <td className="px-2 py-2"><input type="date" value={filters.date} onChange={event => updateFilter("date", event.target.value)} aria-label="Search Date" className={`${inputClass} min-w-[130px]`} /></td>
                  <td className="px-2 py-2"><select value={filters.transit} onChange={event => updateFilter("transit", event.target.value)} aria-label="Search Transit Type" className={`${inputClass} min-w-[140px]`}><option value="">All</option>{transitOptions.map(value => <option key={value} value={value}>{value}</option>)}</select></td>
                  <td className="px-2 py-2"><input type="search" value={filters.plantBin} onChange={event => updateFilter("plantBin", event.target.value)} aria-label="Search Plant or BIN" placeholder="Plant / BIN" className={inputClass} /></td>
                  <td className="px-2 py-2"><input type="search" value={filters.material} onChange={event => updateFilter("material", event.target.value)} aria-label="Search Material" placeholder="Material" className={inputClass} /></td>
                  <td className="px-2 py-2"><select value={filters.category} onChange={event => updateFilter("category", event.target.value)} aria-label="Search Category" className={`${inputClass} min-w-[130px]`}><option value="">All</option>{categoryOptions.map(value => <option key={value} value={value}>{value}</option>)}</select></td>
                  <td className="px-2 py-2"><input type="text" inputMode="decimal" value={filters.quantity} onChange={event => updateFilter("quantity", event.target.value)} aria-label="Search Quantity" placeholder="Quantity" className={`${inputClass} min-w-[100px] text-right`} /></td>
                  <td className="px-2 py-2"><input type="search" value={filters.truck} onChange={event => updateFilter("truck", event.target.value)} aria-label="Search Truck No." placeholder="Truck No." className={inputClass} /></td>
                  <td className="px-2 py-2"><input type="search" value={filters.document} onChange={event => updateFilter("document", event.target.value)} aria-label="Search Document No." placeholder="Document No." className={inputClass} /></td>
                  <td className="px-2 py-2"><input type="search" value={filters.enteredBy} onChange={event => updateFilter("enteredBy", event.target.value)} aria-label="Search Entered By" placeholder="Entered By" className={inputClass} /></td>
                  {user?.role === "admin" && <td className="px-2 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {!items.length && (
                  <tr>
                    <td colSpan={user?.role === "admin" ? 10 : 9} className="px-5 py-10 text-center text-sm font-medium text-slate-500">
                      No transactions found
                    </td>
                  </tr>
                )}
                {items.map(tx => {
                  const material = getMaterial(tx);
                  const conversionMaterial = getConversionMaterial(tx);
                  const conversionDetails = tx.type === "OUTWARD" && isConversionTransitType(tx.transitType || "") && conversionMaterial
                    ? t("Converted to {material} · BIN {bin} · {qty} {unit}", {
                        material: conversionMaterial.materialCode,
                        bin: tx.conversionBinNo || "",
                        qty: fmt(tx.conversionQty || 0),
                        unit: conversionMaterial.qtyType
                      })
                    : "";
                  const strike = tx.isDeleted ? "line-through" : "";
                  return (
                    <tr key={tx._id} className={tx.isDeleted ? "bg-slate-50 opacity-70" : ""}>
                      <td className="px-5 py-3.5">
                        <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${badge(tx.type)}`}>{t(tx.type)}</span>
                        {tx.isDeleted && <span className="ml-2 rounded-full bg-slate-200 px-2 py-1 text-[9px] font-semibold text-slate-600">{t("Deleted")}</span>}
                        <p className={`mt-1.5 whitespace-nowrap text-[10px] text-slate-500 ${strike}`}>{dateTime(tx.dateTime)}</p>
                      </td>
                      <td className={`px-4 py-3.5 ${strike}`}>
                        {tx.transitType || (tx.type === "OPENING" ? t("Opening stock") : "—")}
                        {conversionDetails && <span className="mt-1 block text-[10px] text-slate-500">{conversionDetails}</span>}
                      </td>
                      <td className={`whitespace-nowrap px-4 py-3.5 font-medium ${strike}`}>{tx.plantCode} / {tx.binNo}</td>
                      <td className={`px-4 py-3.5 ${strike}`}>
                        {material?.materialName || "—"}
                        <span className="mt-1 block text-[10px] text-slate-500">{material?.materialCode || ""}</span>
                      </td>
                      <td className={`px-4 py-3.5 ${strike}`}>{tx.category}</td>
                      <td className={`whitespace-nowrap px-4 py-3.5 text-right font-semibold ${strike}`}>
                        {tx.type === "OUTWARD" ? "−" : "+"}{fmt(tx.qty)}
                        <span className="text-[10px] font-normal text-slate-400"> {material?.qtyType}</span>
                      </td>
                      <td className={`whitespace-nowrap px-4 py-3.5 ${strike}`}>{tx.truckNo || "-"}</td>
                      <td className={`whitespace-nowrap px-4 py-3.5 ${strike}`}>{tx.documentNo || "-"}</td>
                      <td className={`px-5 py-3.5 text-slate-500 ${strike}`}>{formatRecentTransactionActors(tx)}</td>
                      {user?.role === "admin" && <td className="px-4 py-2">{actions(tx)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-1">
              <span className="text-xs text-slate-500">
                {t("Page {page} of {pages}", { page, pages: data?.pages || 1 })}
                {" · "}{data?.total || 0} {t("records")}
              </span>
              {pageJumpError && <span className="text-xs font-semibold text-red-600">{pageJumpError}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                aria-label={t("Previous page")}
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"
              >
                <ChevronLeft size={17} />
              </button>
              <button
                aria-label={t("Next page")}
                disabled={page >= (data?.pages || 1)}
                onClick={() => setPage(page + 1)}
                className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"
              >
                <ChevronRight size={17} />
              </button>
              <form onSubmit={submitPageJump} className="flex items-center gap-2">
                <label htmlFor="recent-transactions-page" className="text-xs text-slate-500">{t("Go to page")}</label>
                <input
                  id="recent-transactions-page"
                  type="text"
                  inputMode="numeric"
                  value={pageJump}
                  onChange={event => setPageJump(event.target.value)}
                  className="h-10 w-16 rounded-lg border border-line px-2 text-center text-xs outline-none focus:border-forest"
                />
                <button type="submit" className="h-10 rounded-lg border border-line px-3 text-xs font-semibold text-slate-600 hover:bg-canvas">Go</button>
              </form>
            </div>
          </div>
        </>
      )}
    </Panel>
    {editing && user?.role === "admin" && (
      <TransactionEditModal
        transaction={editing}
        options={options}
        onClose={() => setEditing(null)}
        onSaved={changed}
      />
    )}
    {deleting && (
      <DeleteTransactionDialog
        transaction={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={changed}
      />
    )}
  </>;
}
