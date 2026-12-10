"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { MasterItem } from "@/types";
import Panel from "@/components/common/Panel";
import EmptyState from "@/components/common/EmptyState";
import Loader from "@/components/common/Loader";
import { inputClass } from "@/components/common/Field";
import ConfirmDeleteDialog from "@/components/common/ConfirmDeleteDialog";
import DataTable from "@/components/common/DataTable";
import { useI18n } from "@/i18n";
type Props = { title: string; items: MasterItem[]; loading: boolean; error?: Error; canEdit: boolean; kind: string; page: number; pages: number; total: number; onPage: (page: number) => void; onAdd: () => void; onEdit: (item: MasterItem) => void; onReload: () => void };
function details(item: MasterItem, t: (key: string) => string) {
  if ("plantCode" in item && "companyName" in item) return { primary: item.plantCode, secondary: item.companyName, detail: item.plantAddress };
  if ("materialCode" in item) {
    const plants = item.plantCodes?.length ? item.plantCodes : [item.plantCode];
    return { primary: item.materialCode, secondary: item.materialName, detail: `${t("Plants")}: ${plants.join(", ")} · ${item.qtyType} · ${t("Pack Weight")}: ${item.packWeight > 0 ? `${item.packWeight} KG` : t("Missing — manual update required")} · ${item.category.join(", ")}` };
  }
  if ("from" in item) return { primary: `${item.from} – ${item.to}`, secondary: item.plantCode, detail: t("Registered BIN range") };
  if ("categoryName" in item) {
    const plant = typeof item.plantId === "string" ? null : item.plantId;
    return { primary: item.categoryName, secondary: plant?.plantCode || "", detail: plant?.companyName || "" };
  }
  return { primary: item.name, secondary: "", detail: "" };
}
function isArchived(item: MasterItem) {
  return "status" in item ? item.status !== "Active" : item.active === false;
}
export default function MasterList({ title, items, loading, error, canEdit, kind, page, pages, total, onPage, onAdd, onEdit, onReload }: Props) {
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<MasterItem | null>(null);
  const { t } = useI18n();
  const filtered = items.filter(item => JSON.stringify(item).toLowerCase().includes(search.toLowerCase()));
  return <Panel>
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="text-sm font-semibold">{t(title)}</h2><p className="mt-1 text-xs text-slate-500">{total} {t("records")}{!canEdit ? ` · ${t("View only")}` : ""}</p></div><div className="flex gap-2"><div className="relative w-full sm:max-w-[270px]"><Search size={16} className="absolute left-3 top-3 text-slate-400"/><input type="search" value={search} onChange={event => setSearch(event.target.value)} className={`${inputClass} pl-9`} placeholder={t("Search records")}/></div>{canEdit && <button onClick={onAdd} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-forest px-3 text-xs font-semibold text-white"><Plus size={16}/>{t("Add")}</button>}</div></div>
    {error ? <div className="p-5 text-sm text-red-600">{error.message}</div> : loading ? <Loader/> : !filtered.length ? <EmptyState title="No matching records" note={search ? "Try a different search term." : "Use Add to create your first entry."}/> : <>
      <DataTable className="hidden md:block"><table className="w-full text-left text-xs"><thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">{t("Record")}</th><th className="px-4 py-3">{t("Details")}</th><th className="px-4 py-3">{t("Status")}</th>{canEdit && <th className="px-5 py-3 text-right">{t("Actions")}</th>}</tr></thead><tbody className="divide-y divide-line">{filtered.map(item => { const d = details(item, t); return <tr key={item._id}><td className="px-5 py-4"><b>{d.primary}</b>{d.secondary && <span className="mt-1 block text-slate-500">{d.secondary}</span>}</td><td className="px-4 py-4 text-slate-500">{d.detail}</td><td className="px-4 py-4"><Status archived={isArchived(item)}/></td>{canEdit && <td className="px-5 py-3"><Actions edit={() => onEdit(item)} remove={() => setDeleting(item)}/></td>}</tr>; })}</tbody></table></DataTable>
      <div className="divide-y divide-line md:hidden">{filtered.map(item => { const d = details(item, t); return <article key={item._id} className="flex items-start justify-between gap-3 p-4"><div className="min-w-0 text-sm"><b>{d.primary}</b>{d.secondary && <span className="mt-1 block text-xs text-slate-500">{d.secondary}</span>}<p className="mt-2 text-xs leading-5 text-slate-500">{d.detail}</p><Status archived={isArchived(item)}/></div>{canEdit && <Actions edit={() => onEdit(item)} remove={() => setDeleting(item)}/>}</article>; })}</div>
    </>}
    {pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => onPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= pages} onClick={() => onPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
    {deleting && <ConfirmDeleteDialog title="Delete master record" description={t("Delete {record}?", { record: details(deleting, t).primary })} endpoint={`${kind === "plants" ? "/api/plants" : kind === "materials" ? "/api/materials" : kind === "categories" ? "/api/category-master" : "/api/bins"}/${deleting._id}`} id={deleting._id} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); onReload(); }}/> }
  </Panel>;
}
function Status({ archived }: { archived: boolean }) { const { t } = useI18n(); return <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-semibold ${archived ? "bg-slate-100 text-slate-500" : "bg-mint text-forest"}`}>{t(archived ? "Archived" : "Active")}</span>; }
function Actions({ edit, remove }: { edit: () => void; remove: () => void }) { const { t } = useI18n(); return <div className="flex shrink-0 gap-2"><button onClick={edit} className="min-h-10 rounded-lg border border-line px-3 text-xs font-semibold">{t("Edit")}</button><button onClick={remove} aria-label={t("Delete record")} className="grid h-10 w-10 place-items-center rounded-lg border border-line text-slate-500 hover:text-red-600"><Trash2 size={16}/></button></div>; }
