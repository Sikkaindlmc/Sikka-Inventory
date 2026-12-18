"use client";
import useSWR from "swr";
import { FormEvent, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, fetcher } from "@/lib/client";
import { Material, Plant, TransitTypeRecord } from "@/types";
import { inputClass, selectClass } from "@/components/common/Field";
import Loader from "@/components/common/Loader";
import EmptyState from "@/components/common/EmptyState";
import Modal from "@/components/common/Modal";
import Field from "@/components/common/Field";
import { CONVERSION_OUTWARD_ONLY_MESSAGE, normalizeTransitType } from "@/lib/transitType";
import { useI18n } from "@/i18n";

type TransitTypeGroup = { key: string; records: TransitTypeRecord[] };
type TransitTypeResult = { items: TransitTypeGroup[]; page: number; pages: number; total: number };
type TransitFields = { plantCode: string; materialId: string; inventoryType: "INWARD" | "OUTWARD" };
type TransitRow = { id: string; recordId?: string; value: string };

function materialOf(record: TransitTypeRecord) {
  return typeof record.materialId === "object" ? record.materialId as Material : null;
}

export default function TransitTypeMaster({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [plantCode, setPlantCode] = useState("");
  const [inventoryType, setInventoryType] = useState("");
  const [editing, setEditing] = useState<TransitTypeGroup | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<TransitTypeGroup | null>(null);
  const params = new URLSearchParams({ page: String(page), limit: "50" });
  if (search.trim()) params.set("search", search.trim());
  if (plantCode) params.set("plantCode", plantCode);
  if (inventoryType) params.set("inventoryType", inventoryType);
  const { data, error, isLoading, mutate } = useSWR<TransitTypeResult>(`/api/transit-types?${params}`, fetcher);
  const { data: plantData } = useSWR<{ items: Plant[] }>("/api/plants?limit=100", fetcher);
  const plants = plantData?.items || [];
  const records = data?.items || [];

  function openNew() { setEditing(null); setAdding(true); }
  function closeForm() { setEditing(null); setAdding(false); }
  function onSaved(close = true) { if (close) closeForm(); void mutate(); }

  return <section className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm">
    <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div><h2 className="text-sm font-semibold">{t("Transit Type")}</h2><p className="mt-1 text-xs text-slate-500">{data?.total || 0} {t("records")}{!canEdit ? ` · ${t("View only")}` : ""}</p></div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="transit-search">{t("Search Transit Types")}</label>
        <div className="relative"><Search size={16} className="absolute left-3 top-3 text-slate-400"/><input type="search" id="transit-search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className={`${inputClass} pl-9`} placeholder={t("Search Transit Types")}/></div>
        <select aria-label={t("Filter by Plant")} value={plantCode} onChange={event => { setPlantCode(event.target.value); setPage(1); }} className={selectClass}><option value="">{t("All Plants")}</option>{plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode}</option>)}</select>
        <select aria-label={t("Filter by Inventory Type")} value={inventoryType} onChange={event => { setInventoryType(event.target.value); setPage(1); }} className={selectClass}><option value="">{t("All Inventory Types")}</option><option value="INWARD">{t("Inward")}</option><option value="OUTWARD">{t("Outward")}</option></select>
        {canEdit && <button onClick={openNew} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-forest px-4 text-xs font-semibold text-white"><Plus size={16}/>{t("Add Transit Type")}</button>}
      </div>
    </div>
    {error ? <div role="alert" className="p-5 text-sm text-red-600">{error.message}</div> : isLoading ? <Loader/> : !records.length ? <EmptyState title="No Transit Types found" note={search || plantCode || inventoryType ? "Adjust the search or filters." : "Use Add Transit Type to create a record."}/> : <>
      <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">{t("Plant")}</th><th className="px-4 py-3">{t("Material Code")}</th><th className="px-4 py-3">{t("Material Name")}</th><th className="px-4 py-3">{t("Inventory Type")}</th><th className="px-4 py-3">{t("Transit Type")}</th>{canEdit && <th className="px-5 py-3 text-right">{t("Actions")}</th>}</tr></thead><tbody className="divide-y divide-line">{records.map(group => <RecordRow key={group.key} group={group} canEdit={canEdit} onEdit={() => { setEditing(group); setAdding(false); }} onDelete={() => setDeleting(group)}/>)}</tbody></table></div>
      <div className="divide-y divide-line md:hidden">{records.map(group => {
        const record = group.records[0];
        const transitTypes = group.records.map(item => item.transitType).join(", ");
        return <article key={group.key} className="space-y-2 p-4 text-xs"><p className="font-semibold">{record.plantCode} · {materialOf(record)?.materialCode || "—"}</p><p className="text-slate-500">{materialOf(record)?.materialName || "—"}</p><p>{t(record.inventoryType === "INWARD" ? "Inward" : "Outward")}</p><p className="truncate whitespace-nowrap" title={transitTypes}>{transitTypes}</p>{canEdit && <div className="flex gap-2"><button onClick={() => { setEditing(group); setAdding(false); }} className="min-h-10 rounded-lg border border-line px-3 font-semibold">{t("Edit")}</button><button onClick={() => setDeleting(group)} aria-label={t("Delete Transit Type group")} className="grid h-10 w-10 place-items-center rounded-lg border border-line text-red-600"><Trash2 size={16}/></button></div>}</article>;
      })}</div>
      {data && data.pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages: data.pages })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => setPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
    </>}
    {(adding || editing) && <TransitTypeForm item={editing} plants={plants} onClose={closeForm} onSaved={onSaved}/>}
    {deleting && <DeleteTransitTypeDialog item={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); void mutate(); }}/>}
  </section>;
}

function RecordRow({ group, canEdit, onEdit, onDelete }: { group: TransitTypeGroup; canEdit: boolean; onEdit: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const record = group.records[0];
  const material = materialOf(record);
  const transitTypes = group.records.map(item => item.transitType).join(", ");
  return <tr><td className="px-5 py-4 font-semibold">{record.plantCode}</td><td className="px-4 py-4">{material?.materialCode || "—"}</td><td className="px-4 py-4">{material?.materialName || "—"}</td><td className="px-4 py-4">{t(record.inventoryType === "INWARD" ? "Inward" : "Outward")}</td><td className="px-4 py-4 font-medium"><span className="block max-w-[320px] truncate whitespace-nowrap" title={transitTypes}>{transitTypes}</span></td>{canEdit && <td className="px-5 py-3"><div className="flex justify-end gap-2"><button onClick={onEdit} className="min-h-10 rounded-lg border border-line px-3 text-xs font-semibold">{t("Edit")}</button><button onClick={onDelete} aria-label={t("Delete Transit Type group")} className="grid h-10 w-10 place-items-center rounded-lg border border-line text-red-600"><Trash2 size={16}/></button></div></td>}</tr>;
}

function TransitTypeForm({ item, plants, onClose, onSaved }: { item: TransitTypeGroup | null; plants: Plant[]; onClose: () => void; onSaved: (close?: boolean) => void }) {
  const { t } = useI18n();
  const existingRecord = item?.records[0];
  const existingMaterial = existingRecord && typeof existingRecord.materialId === "object" ? existingRecord.materialId as Material : null;
  const originalMaterialId = existingMaterial?._id || (typeof existingRecord?.materialId === "string" ? existingRecord.materialId : "");
  const [form, setForm] = useState<TransitFields>({
    plantCode: existingRecord?.plantCode || "", materialId: originalMaterialId,
    inventoryType: existingRecord?.inventoryType || "INWARD"
  });
  const [selectedMaterialIds, setSelectedMaterialIds] = useState<string[]>(originalMaterialId ? [originalMaterialId] : []);
  const [rows, setRows] = useState<TransitRow[]>(item
    ? item.records.map((record, index) => ({ id: String(index + 1), recordId: record._id, value: record.transitType }))
    : [{ id: "1", value: "" }]);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const conversionTypeRequiresOutward = form.inventoryType !== "OUTWARD" &&
    rows.some(row => normalizeTransitType(row.value) === "CONVERSION");
  const nextRowId = useRef(item ? item.records.length + 1 : 2);
  const pendingFocus = useRef<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const plantSelectRef = useRef<HTMLSelectElement | null>(null);
  const inventoryTypeSelectRef = useRef<HTMLSelectElement | null>(null);
  useEffect(() => {
    const rowId = pendingFocus.current;
    if (!rowId) return;
    inputRefs.current[rowId]?.focus();
    pendingFocus.current = null;
  }, [rows]);
  const { data: materialData, error: materialError, isLoading: materialsLoading } = useSWR<{ items: Material[] }>(
    form.plantCode ? `/api/transit-types/material-options?plantCode=${encodeURIComponent(form.plantCode)}` : null,
    fetcher
  );
  const materials = materialData?.items || [];
  const availableMaterials = existingMaterial && !materials.some(material => material._id === originalMaterialId)
    ? [existingMaterial, ...materials]
    : materials;

  function addRow() {
    const id = String(nextRowId.current++);
    pendingFocus.current = id;
    setRows(current => [...current, { id, value: "" }]);
    setFormError("");
  }

  function updateRow(id: string, value: string) {
    setRows(current => current.map(row => row.id === id ? { ...row, value } : row));
    setFormError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (conversionTypeRequiresOutward) {
      return;
    }
    if (!selectedMaterialIds.length) {
      setFormError(t("Select at least one material."));
      return;
    }
    const entries = rows.filter(row => row.value.trim()).map(row => ({
      ...(row.recordId ? { id: row.recordId } : {}),
      transitType: row.value.trim()
    }));
    if (!entries.length) {
      setFormError(t("Enter at least one Transit Type."));
      return;
    }
    const normalizedNames = entries.map(entry => normalizeTransitType(entry.transitType));
    if (new Set(normalizedNames).size !== normalizedNames.length) {
      setFormError(t("Duplicate Transit Types in this list. Update the highlighted rows."));
      return;
    }
    if (item && !originalMaterialId) {
      setFormError(t("The original material could not be identified. Refresh and try again."));
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      let result;
      if (item) {
        result = await api("/api/transit-types", "PATCH", {
          ids: item.records.map(record => record._id),
          data: form,
          additionalMaterialIds: selectedMaterialIds.filter(id => id !== originalMaterialId),
          transitTypes: entries
        });
      } else {
        result = await api("/api/transit-types", "POST", {
          plantCode: form.plantCode,
          materialIds: selectedMaterialIds,
          inventoryType: form.inventoryType,
          transitTypes: entries.map(entry => entry.transitType)
        });
      }

      const addedCount = typeof result.addedCount === "number" ? result.addedCount : 0;
      const skipped = Array.isArray(result.skipped)
        ? result.skipped.filter((entry): entry is { materialCode: string; transitType: string } =>
          typeof entry === "object" && entry !== null &&
          "materialCode" in entry && typeof entry.materialCode === "string" &&
          "transitType" in entry && typeof entry.transitType === "string"
        )
        : [];
      const skippedDetails = skipped.map(entry => `${entry.materialCode} · ${entry.transitType}`).join("; ");

      if (!item && addedCount === 0) {
        toast.info(t("All selected Transit Types already exist"), skippedDetails ? { description: skippedDetails } : undefined);
        onSaved(false);
        return;
      }

      if (skipped.length) {
        toast.success(t("{added} added, {skipped} already existed (skipped)", {
          added: addedCount, skipped: skipped.length
        }), { description: skippedDetails });
      } else if (item) {
        toast.success(t("Transit Types updated."));
      } else {
        toast.success(t("{added} added, {skipped} already existed (skipped)", {
          added: addedCount, skipped: 0
        }));
      }
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not save Transit Type."));
    } finally { setBusy(false); }
  }

  const duplicateRows = new Set<string>();
  const rowCounts = new Map<string, number>();
  rows.forEach(row => {
    const normalized = normalizeTransitType(row.value);
    if (normalized) rowCounts.set(normalized, (rowCounts.get(normalized) || 0) + 1);
  });
  rows.forEach(row => {
    const normalized = normalizeTransitType(row.value);
    if (normalized && (rowCounts.get(normalized) || 0) > 1) duplicateRows.add(row.id);
  });
  const footer = <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button form="transit-type-form" disabled={busy || conversionTypeRequiresOutward} className="min-h-11 rounded-xl bg-forest px-6 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Saving…") : t(item ? "Update" : "Save")}</button></div>;
  return <Modal title={item ? "Edit Transit Types" : "Add Transit Type"} onClose={onClose} footer={footer} wide>
    <form id="transit-type-form" onSubmit={save} className="space-y-4">
      <Field label="Plant" required><select ref={plantSelectRef} required value={form.plantCode} onChange={event => {
        const nextPlantCode = event.target.value;
        setForm(current => ({ ...current, plantCode: nextPlantCode, materialId: item ? originalMaterialId : "" }));
        setSelectedMaterialIds(item && originalMaterialId ? [originalMaterialId] : []);
      }} className={selectClass}><option value="">{t("Select Plant")}</option>{plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}</select></Field>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-slate-700">{t("Material Code")} <span className="text-red-500">*</span></label>
        <MaterialMultiSelect
          materials={availableMaterials}
          selectedIds={selectedMaterialIds}
          lockedIds={item && originalMaterialId ? [originalMaterialId] : []}
          disabled={!form.plantCode || materialsLoading}
          placeholder={!form.plantCode ? "Select plant first" : materialsLoading ? "Loading materials…" : "Select materials"}
          onChange={setSelectedMaterialIds}
          onTab={backward => (backward ? plantSelectRef : inventoryTypeSelectRef).current?.focus()}
        />
      </div>
      {materialError && <p role="alert" className="text-xs text-red-600">{materialError.message}</p>}
      {!materialsLoading && form.plantCode && !materials.length && <p role="status" className="text-xs text-amber-700">{t("No active materials are assigned to this plant.")}</p>}
      <Field label="Inventory Type" required><select ref={inventoryTypeSelectRef} required value={form.inventoryType} onChange={event => setForm(current => ({ ...current, inventoryType: event.target.value as TransitFields["inventoryType"] }))} className={selectClass}><option value="INWARD">{t("Inward")}</option><option value="OUTWARD">{t("Outward")}</option></select></Field>
      {conversionTypeRequiresOutward && <p role="alert" className="-mt-3 text-xs text-red-600">{t(CONVERSION_OUTWARD_ONLY_MESSAGE)}</p>}
      <section aria-label={t("Transit Types")} className="rounded-xl border border-line p-3 sm:p-4">
        <h3 className="text-xs font-semibold">{t("Transit Types")} <span className="text-red-500">*</span></h3>
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
          {rows.map((row, index) => {
            const duplicate = duplicateRows.has(row.id);
            return <div key={row.id} className={`grid grid-cols-[2rem_minmax(0,1fr)_2.5rem] items-center gap-2 rounded-lg border p-2 ${duplicate ? "border-red-400 bg-red-50" : "border-line"}`}>
              <span className="text-center text-xs font-semibold text-slate-500">{index + 1}</span>
              <input ref={element => { inputRefs.current[row.id] = element; }} aria-label={t("Transit Type {number}", { number: index + 1 })} maxLength={100} value={row.value} onChange={event => updateRow(row.id, event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addRow(); } }} className={`${inputClass} ${duplicate ? "border-red-400 focus:border-red-500" : ""}`} placeholder={t("e.g. Plant to Warehouse")}/>
              {item || index > 0 ? <button type="button" aria-label={t("Remove Transit Type {number}", { number: index + 1 })} onClick={() => { setRows(current => current.filter(value => value.id !== row.id)); setFormError(""); }} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 hover:bg-red-100 hover:text-red-600">×</button> : <span/>}
            </div>;
          })}
        </div>
        <button type="button" onClick={addRow} className="mt-3 min-h-10 rounded-lg border border-forest/30 px-3 text-xs font-semibold text-forest hover:bg-mint">+ {t("Add more")}</button>
        {formError && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</p>}
      </section>
    </form>
  </Modal>;
}

function MaterialMultiSelect({
  materials, selectedIds, lockedIds = [], disabled, placeholder, onChange, onTab
}: {
  materials: Material[];
  selectedIds: string[];
  lockedIds?: string[];
  disabled: boolean;
  placeholder: string;
  onChange: (ids: string[]) => void;
  onTab: (backward: boolean) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const locked = new Set(lockedIds);
  const selected = new Set(selectedIds);
  const visibleSelected = selectedIds.slice(0, 5);
  const hiddenSelectedCount = Math.max(0, selectedIds.length - visibleSelected.length);
  const visibleMaterials = materials.filter(material =>
    `${material.materialCode} ${material.materialName}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );
  const allVisibleSelected = visibleMaterials.length > 0 && visibleMaterials.every(material => selected.has(material._id));

  function closeDropdown(returnFocus = false) {
    setOpen(false);
    if (returnFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
  }

  function openDropdown() {
    setSearch("");
    setOpen(true);
  }

  function toggleMaterial(id: string) {
    if (locked.has(id)) return;
    onChange(selected.has(id) ? selectedIds.filter(selectedId => selectedId !== id) : [...selectedIds, id]);
  }

  function toggleVisibleMaterials() {
    if (allVisibleSelected) {
      onChange(selectedIds.filter(id => locked.has(id) || !visibleMaterials.some(material => material._id === id)));
    } else {
      onChange(Array.from(new Set([...selectedIds, ...visibleMaterials.map(material => material._id)])));
    }
  }

  useEffect(() => {
    if (!open) return;
    const close = (returnFocus = false) => {
      setOpen(false);
      if (returnFocus) window.requestAnimationFrame(() => triggerRef.current?.focus());
    };
    const isInsideDropdown = (target: EventTarget | null) => {
      if (!(target instanceof Node)) return false;
      return Boolean(triggerRef.current?.contains(target) || popupRef.current?.contains(target));
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!isInsideDropdown(event.target)) close();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!isInsideDropdown(event.target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === "Tab") {
        event.preventDefault();
        close();
        onTab(event.shiftKey);
      }
    };
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !popupRef.current?.contains(event.target)) close();
    };
    const onResize = () => close();
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, onTab]);

  return <div>
    <button
      ref={triggerRef}
      type="button"
      disabled={disabled}
      aria-expanded={open}
      aria-controls="transit-material-dropdown"
      onClick={() => open ? closeDropdown() : openDropdown()}
      className={`${inputClass} flex items-center justify-between text-left disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400`}
    >
      <span className={selectedIds.length ? "text-slate-800" : "text-slate-400"}>{selectedIds.length ? t("{count} selected", { count: selectedIds.length }) : t(placeholder)}</span>
      <ChevronDown size={16} className="shrink-0 text-slate-400"/>
    </button>
    {open && <div
      ref={popupRef}
      id="transit-material-dropdown"
      role="group"
      aria-label={t("Material Code")}
      className="relative z-20 mt-1 rounded-xl border border-line bg-white p-2 shadow-xl"
    >
      <input type="search" autoFocus aria-label={t("Search materials")} value={search} onChange={event => setSearch(event.target.value)} className={`${inputClass} mb-2`} placeholder={t("Search materials")}/>
      <button type="button" aria-pressed={allVisibleSelected} onClick={toggleVisibleMaterials} disabled={!visibleMaterials.length} className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-xs font-semibold text-forest hover:bg-mint disabled:text-slate-400">
        <span aria-hidden="true" className="grid h-4 w-4 place-items-center rounded border border-slate-300 text-[10px]">{allVisibleSelected ? "✓" : ""}</span>
        {t("Select all")}
      </button>
      <div className="max-h-60 overflow-y-auto">
        {visibleMaterials.map(material => <label key={material._id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-2 text-xs hover:bg-canvas">
          <input type="checkbox" checked={selected.has(material._id)} disabled={locked.has(material._id)} onChange={() => toggleMaterial(material._id)} className="accent-forest"/>
          <span className="min-w-0 truncate" title={`${material.materialCode} · ${material.materialName}`}>{material.materialCode} · {material.materialName}</span>
        </label>)}
        {!visibleMaterials.length && <p className="px-2 py-3 text-xs text-slate-500">{t("No materials found")}</p>}
      </div>
      <div className="mt-2 flex min-h-10 items-center justify-between border-t border-line pt-2">
        <span className="text-xs font-medium text-slate-500">{t("{count} selected", { count: selectedIds.length })}</span>
        <button type="button" onClick={() => closeDropdown(true)} className="min-h-9 rounded-lg bg-forest px-3 text-xs font-semibold text-white">{t("Done")}</button>
      </div>
    </div>}
    {selectedIds.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {visibleSelected.map(id => {
        const material = materials.find(option => option._id === id);
        if (!material) return null;
        return <span key={id} title={material.materialName} className="inline-flex items-center gap-1 rounded-full bg-mint px-2.5 py-1 text-[11px] font-medium text-forest">
          {material.materialCode}
          <button type="button" aria-label={t("Remove material {code}", { code: material.materialCode })} disabled={locked.has(id)} onClick={() => toggleMaterial(id)} className="grid h-4 w-4 place-items-center rounded-full hover:bg-white/70 disabled:cursor-not-allowed disabled:opacity-50">×</button>
        </span>;
      })}
      {hiddenSelectedCount > 0 && <span className="rounded-full bg-canvas px-2.5 py-1 text-[11px] font-medium text-slate-600">{t("+{count} more", { count: hiddenSelectedCount })}</span>}
    </div>}
  </div>;
}

function DeleteTransitTypeDialog({ item, onClose, onDeleted }: { item: TransitTypeGroup; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await api("/api/transit-types", "DELETE", { ids: item.records.map(record => record._id), confirmation });
      toast.success(t("Transit Types deleted."));
      onDeleted();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not delete Transit Types."));
    } finally { setBusy(false); }
  }
  const record = item.records[0];
  const material = materialOf(record);
  return <Modal title="Delete Transit Types" subtitle="These Transit Types will be permanently deleted:" onClose={onClose} footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button onClick={onClose} className="min-h-11 rounded-xl border border-line px-5 text-sm font-semibold">{t("Cancel")}</button><button disabled={confirmation !== "Delete" || busy} onClick={remove} className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? t("Deleting…") : t("Delete")}</button></div>}>
    <p className="mb-3 text-xs text-slate-600">{record.plantCode} · {material?.materialCode || "—"} · {material?.materialName || "—"} · {t(record.inventoryType === "INWARD" ? "Inward" : "Outward")}</p>
    <ul className="mb-4 max-h-40 list-disc space-y-1 overflow-y-auto rounded-xl bg-red-50 px-8 py-3 text-sm text-red-800">
      {item.records.map(entry => <li key={entry._id}>{entry.transitType}</li>)}
    </ul>
    <Field label='Type "Delete" to confirm' required><input autoComplete="off" value={confirmation} onChange={event => setConfirmation(event.target.value)} className={inputClass}/></Field>
  </Modal>;
}
