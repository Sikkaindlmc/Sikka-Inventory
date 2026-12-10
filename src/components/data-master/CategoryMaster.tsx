"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, dateTime, fetcher } from "@/lib/client";
import { normalizeDuplicateValue } from "@/lib/duplicateValidation";
import { CategoryMasterRecord, CategoryMasterPlant, User } from "@/types";
import { hasCategoryMasterPermission } from "@/lib/permissions";
import PageTitle from "@/components/common/PageTitle";
import Panel from "@/components/common/Panel";
import Loader from "@/components/common/Loader";
import EmptyState from "@/components/common/EmptyState";
import Modal from "@/components/common/Modal";
import Field, { inputClass, selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";

type Result = { items: CategoryMasterRecord[]; plants: CategoryMasterPlant[]; page: number; pages: number; total: number; canView: boolean };
type CategoryRow = { id: string; value: string };

function plantOf(record: CategoryMasterRecord): CategoryMasterPlant | null {
  return typeof record.plantId === "string" ? null : record.plantId;
}

export default function CategoryMaster({ user }: { user: User }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [plantCode, setPlantCode] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [formMode, setFormMode] = useState<"add" | "edit" | null>(null);
  const [editing, setEditing] = useState<CategoryMasterRecord | null>(null);
  const [deleting, setDeleting] = useState<CategoryMasterRecord | null>(null);
  const canView = hasCategoryMasterPermission(user, "view");
  const canAdd = hasCategoryMasterPermission(user, "add");
  const canEdit = hasCategoryMasterPermission(user, "edit");
  const canDelete = hasCategoryMasterPermission(user, "delete");

  const params = new URLSearchParams({ page: String(page), limit: "25" });
  if (plantCode) params.set("plantCode", plantCode);
  if (categorySearch.trim()) params.set("category", categorySearch.trim());
  const { data, error, isLoading, mutate } = useSWR<Result>(`/api/category-master?${params.toString()}`, fetcher);
  const records = data?.items || [];
  const plants = data?.plants || [];
  const hasActions = canEdit || canDelete;

  function openAdd() { setEditing(null); setFormMode("add"); }
  function openEdit(record: CategoryMasterRecord) { setEditing(record); setFormMode("edit"); }
  function closeForm() { setFormMode(null); setEditing(null); }
  function onSaved() { closeForm(); void mutate(); }

  return <>
    <PageTitle eyebrow="Data Master" title="Category Master" description="Manage plant-specific inventory categories."
      action={canAdd ? <button type="button" onClick={openAdd} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-forest/90"><Plus size={17}/>{t("Add Category")}</button> : undefined}/>
    <Panel>
      <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div><h2 className="text-sm font-semibold">{t("Categories")}</h2><p className="mt-1 text-xs text-slate-500">{canView ? `${data?.total || 0} ${t("records")}` : t("You can add categories, but do not have permission to view records.")}</p></div>
        {canView && <div className="grid gap-2 sm:grid-cols-2">
          <label className="relative block"><span className="sr-only">{t("Search category names")}</span><Search size={16} className="absolute left-3 top-3 text-slate-400"/><input type="search" aria-label={t("Search category names")} value={categorySearch} onChange={event => { setCategorySearch(event.target.value); setPage(1); }} className={`${inputClass} pl-9`} placeholder={t("Search category")}/></label>
          <select aria-label={t("Filter by Plant")} value={plantCode} onChange={event => { setPlantCode(event.target.value); setPage(1); }} className={selectClass}><option value="">{t("All Plants")}</option>{plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}</select>
        </div>}
      </div>
      {error ? <div role="alert" className="p-5 text-sm text-red-600">{error.message}</div>
        : isLoading ? <Loader/>
          : !canView ? <EmptyState title="Category records are hidden" note="Ask an administrator for View Category Master permission to see saved records."/>
            : !records.length ? <EmptyState title="No categories found" note={plantCode || categorySearch ? "Adjust the Plant or Category filter." : "Use Add Category to create the first plant category."}/>
              : <>
                <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] text-left text-xs">
                  <thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500"><tr>
                    <th className="px-5 py-3">{t("Sr. No.")}</th><th className="px-4 py-3">{t("Plant")}</th><th className="px-4 py-3">{t("Category")}</th><th className="px-4 py-3">{t("Created By")}</th><th className="px-4 py-3">{t("Created Date & Time")}</th><th className="px-4 py-3">{t("Status")}</th>{hasActions && <th className="px-5 py-3 text-right">{t("Action")}</th>}
                  </tr></thead>
                  <tbody className="divide-y divide-line">{records.map((record, index) => <CategoryTableRow key={record._id} record={record} serial={(page - 1) * 25 + index + 1} canEdit={canEdit} canDelete={canDelete} onEdit={() => openEdit(record)} onDelete={() => setDeleting(record)}/>)}</tbody>
                </table></div>
                <div className="divide-y divide-line md:hidden">{records.map((record, index) => <CategoryCard key={record._id} record={record} serial={(page - 1) * 25 + index + 1} canEdit={canEdit} canDelete={canDelete} onEdit={() => openEdit(record)} onDelete={() => setDeleting(record)}/>)}</div>
                {data && data.pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages: data.pages })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => setPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
              </>}
    </Panel>
    {formMode && <CategoryForm mode={formMode} item={editing} plants={plants} onClose={closeForm} onSaved={onSaved}/>}
    {deleting && <DeleteCategoryDialog item={deleting} onClose={() => setDeleting(null)} onDeleted={(message, permanentlyDeleted) => { setDeleting(null); permanentlyDeleted ? toast.success(message) : toast.warning(message); void mutate(); }}/>}
  </>;
}

function CategoryTableRow({ record, serial, canEdit, canDelete, onEdit, onDelete }: { record: CategoryMasterRecord; serial: number; canEdit: boolean; canDelete: boolean; onEdit: () => void; onDelete: () => void }) {
  const plant = plantOf(record);
  return <tr>
    <td className="px-5 py-4 text-slate-500">{serial}</td>
    <td className="px-4 py-4"><b>{plant?.plantCode || "—"}</b><span className="mt-1 block text-slate-500">{plant?.companyName || "—"}</span></td>
    <td className="px-4 py-4 font-semibold">{record.categoryName}</td>
    <td className="px-4 py-4">{record.createdBy?.fullName || "—"}</td>
    <td className="px-4 py-4 text-slate-500">{dateTime(record.createdAt)}</td>
    <td className="px-4 py-4"><Status status={record.status}/></td>
    {(canEdit || canDelete) && <td className="px-5 py-3"><Actions canEdit={canEdit} canDelete={canDelete} onEdit={onEdit} onDelete={onDelete}/></td>}
  </tr>;
}

function CategoryCard({ record, serial, canEdit, canDelete, onEdit, onDelete }: { record: CategoryMasterRecord; serial: number; canEdit: boolean; canDelete: boolean; onEdit: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const plant = plantOf(record);
  return <article className="space-y-2 p-4 text-xs">
    <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{serial}. {record.categoryName}</p><p className="mt-1 text-slate-500">{plant?.plantCode || "—"} · {plant?.companyName || "—"}</p></div><Status status={record.status}/></div>
    <p className="text-slate-500">{t("Created by")} {record.createdBy?.fullName || "—"} · {dateTime(record.createdAt)}</p>
    {(canEdit || canDelete) && <Actions canEdit={canEdit} canDelete={canDelete} onEdit={onEdit} onDelete={onDelete}/>}
  </article>;
}

function Status({ status }: { status: "Active" | "Inactive" }) {
  const { t } = useI18n();
  return <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${status === "Active" ? "bg-mint text-forest" : "bg-slate-100 text-slate-500"}`}>{t(status)}</span>;
}

function Actions({ canEdit, canDelete, onEdit, onDelete }: { canEdit: boolean; canDelete: boolean; onEdit: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  return <div className="flex justify-end gap-2">{canEdit && <button type="button" onClick={onEdit} className="min-h-10 rounded-lg border border-line px-3 text-xs font-semibold">{t("Edit")}</button>}{canDelete && <button type="button" onClick={onDelete} aria-label={t("Delete category")} className="grid h-10 w-10 place-items-center rounded-lg border border-line text-slate-500 hover:text-red-600"><Trash2 size={16}/></button>}</div>;
}

function CategoryForm({ mode, item, plants, onClose, onSaved }: { mode: "add" | "edit"; item: CategoryMasterRecord | null; plants: CategoryMasterPlant[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const existingPlant = item ? plantOf(item) : null;
  const initialPlantId = item && typeof item.plantId !== "string" ? item.plantId._id : "";
  const [plantId, setPlantId] = useState(initialPlantId);
  const [rows, setRows] = useState<CategoryRow[]>([{ id: "1", value: item?.categoryName || "" }]);
  const [formError, setFormError] = useState("");
  const [errorRows, setErrorRows] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const nextRowId = useRef(2);
  const pendingFocus = useRef<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const dirty = plantId !== initialPlantId || rows.length !== 1 || rows[0].value.trim() !== (item?.categoryName || "");

  useEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    inputRefs.current[id]?.focus();
    pendingFocus.current = null;
  }, [rows]);

  function requestClose() {
    if (dirty && !window.confirm(t("Discard your unsaved category changes?"))) return;
    onClose();
  }

  function addRow() {
    const id = String(nextRowId.current++);
    pendingFocus.current = id;
    setRows(current => [...current, { id, value: "" }]);
  }

  function setRowValue(id: string, value: string) {
    setRows(current => current.map(row => row.id === id ? { ...row, value } : row));
    setFormError("");
    setErrorRows([]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const names = rows.map(row => row.value.normalize("NFKC").trim());
    const emptyIds = rows.filter((_, index) => !names[index]).map(row => row.id);
    if (mode === "add" && !plantId) {
      setFormError(t("Select a plant before saving."));
      return;
    }
    if (emptyIds.length) {
      setErrorRows(emptyIds);
      setFormError(t("Enter a category name in every row or remove the empty row."));
      return;
    }

    const normalized = names.map(normalizeDuplicateValue);
    const duplicates = rows.filter((row, index) => normalized.indexOf(normalized[index]) !== normalized.lastIndexOf(normalized[index])).map(row => row.id);
    if (duplicates.length) {
      setErrorRows(duplicates);
      setFormError(t("Duplicate category names are not allowed for the same plant."));
      return;
    }

    if (mode === "edit" && !window.confirm(t("Save changes to this category?"))) return;

    setBusy(true);
    setFormError("");
    setErrorRows([]);
    try {
      if (mode === "add") {
        await api("/api/category-master", "POST", { plantId, categoryNames: names });
        toast.success(t(names.length === 1 ? "One category created." : "{count} categories created.", { count: names.length }));
      } else if (item) {
        await api(`/api/category-master/${encodeURIComponent(item._id)}`, "PATCH", { categoryName: names[0] });
        toast.success(t("Category updated."));
      }
      onSaved();
    } catch (error) {
      const message = error instanceof Error ? error.message : t("Could not save categories.");
      const existingName = message.match(/^Already exists:\s*(.+)$/i)?.[1];
      if (existingName) {
        const duplicateId = rows.find((row, index) => normalizeDuplicateValue(names[index]) === normalizeDuplicateValue(existingName))?.id;
        if (duplicateId) setErrorRows([duplicateId]);
      }
      setFormError(message);
    } finally {
      setBusy(false);
    }
  }

  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={requestClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="category-master-form" disabled={busy} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white shadow-sm disabled:opacity-50">{busy ? t("Saving…") : t("Save")}</button></div>;

  return <Modal title={mode === "add" ? "Add Category" : "Edit Category"} subtitle={mode === "add" ? "Add one or more category names for an active plant." : "Update the category name for this plant."} onClose={requestClose} footer={footer} wide>
    <form id="category-master-form" onSubmit={save} className="space-y-4">
      {mode === "add" ? <Field label="Plant" required><select value={plantId} onChange={event => setPlantId(event.target.value)} className={selectClass}><option value="">{t("Select Plant")}</option>{plants.map(plant => <option key={plant._id} value={plant._id}>{plant.plantCode} · {plant.companyName}</option>)}</select></Field>
        : <Field label="Plant" required><input readOnly value={`${existingPlant?.plantCode || "—"} · ${existingPlant?.companyName || "—"}`} className={`${inputClass} bg-slate-50`}/></Field>}
      {mode === "add" && !plants.length && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("No active plants are available for your account.")}</p>}
      <section aria-label="Category names" className="rounded-xl border border-line p-3 sm:p-4">
        <h3 className="text-xs font-semibold">{t(mode === "add" ? "Categories" : "Category")} <span className="text-red-500">*</span></h3>
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
          {rows.map((row, index) => {
            const invalid = errorRows.includes(row.id);
            return <div key={row.id} className={`grid grid-cols-[2rem_minmax(0,1fr)_2.5rem] items-center gap-2 rounded-lg border p-2 ${invalid ? "border-red-400 bg-red-50" : "border-line"}`}>
              <span className="text-center text-xs font-semibold text-slate-500">{index + 1}</span>
              <input ref={element => { inputRefs.current[row.id] = element; }} aria-label={t("Category {number}", { number: index + 1 })} maxLength={80} value={row.value} onChange={event => setRowValue(row.id, event.target.value)} className={`${inputClass} ${invalid ? "border-red-400 focus:border-red-500" : ""}`} placeholder={t("Enter category name")}/>
              {mode === "add" && index > 0 ? <button type="button" aria-label={t("Remove Category {number}", { number: index + 1 })} onClick={() => { setRows(current => current.filter(value => value.id !== row.id)); setErrorRows(current => current.filter(value => value !== row.id)); setFormError(""); }} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 hover:bg-red-100 hover:text-red-600">×</button> : <span/>}
            </div>;
          })}
        </div>
        {mode === "add" && <button type="button" onClick={addRow} className="mt-3 flex min-h-10 items-center gap-2 rounded-lg border border-forest/30 px-3 text-xs font-semibold text-forest hover:bg-mint"><Plus size={15}/>{t("Add More Category")}</button>}
        {formError && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</p>}
      </section>
    </form>
  </Modal>;
}

function DeleteCategoryDialog({ item, onClose, onDeleted }: { item: CategoryMasterRecord; onClose: () => void; onDeleted: (message: string, permanentlyDeleted: boolean) => void }) {
  const { t } = useI18n();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const plant = plantOf(item);

  async function remove() {
    if (confirmation !== "DELETE") return;
    setBusy(true);
    try {
      const result = await api(`/api/category-master/${encodeURIComponent(item._id)}`, "DELETE", { confirmation });
      onDeleted(typeof result.message === "string" ? result.message : t("Category deleted."), result.permanentlyDeleted === true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not delete category."));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={t("Delete Category")} subtitle={t("This action cannot be undone.")} onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button type="button" onClick={remove} disabled={confirmation !== "DELETE" || busy} className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-40">{busy ? t("Deleting…") : t("Delete Permanently")}</button></div>}>
    <div className="mb-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm leading-6 text-red-800"><b>{t("Warning")}:</b> {t("Are you sure you want to delete this category?")} {t("This action may affect inventory transactions associated with this category.")}</div>
    <p className="mb-4 rounded-lg bg-canvas p-3 text-xs text-slate-600"><b>{plant?.plantCode || "—"} · {plant?.companyName || "—"}</b><span className="mt-1 block">{t("Category")}: {item.categoryName}</span></p>
    <Field label="Type DELETE to confirm" required><input autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} className={inputClass} placeholder="DELETE"/></Field>
  </Modal>;
}
