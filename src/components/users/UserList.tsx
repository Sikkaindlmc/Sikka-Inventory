"use client";
import { useState } from "react";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import { fetcher } from "@/lib/client";
import { Plant } from "@/types";
import PageTitle from "@/components/common/PageTitle";
import Panel from "@/components/common/Panel";
import Loader from "@/components/common/Loader";
import EmptyState from "@/components/common/EmptyState";
import { inputClass } from "@/components/common/Field";
import UserForm, { SubUser } from "@/components/users/UserForm";
import TypeToDeleteDialog from "@/components/common/TypeToDeleteDialog";
import { useI18n } from "@/i18n";
export default function UserList() {
  const [form, setForm] = useState<SubUser | null | "new">(null); const [deleting, setDeleting] = useState<SubUser | null>(null); const [search, setSearch] = useState(""); const [page, setPage] = useState(1);
  const { data, error, isLoading, mutate } = useSWR<{ items: SubUser[]; pages: number; total: number }>(`/api/users?page=${page}&limit=25&q=${encodeURIComponent(search)}`, fetcher);
  const { data: plantData } = useSWR<{ items: Plant[] }>("/api/plants?limit=100", fetcher);
  const users = data?.items || [];
  const { t } = useI18n();
  return <>
    <PageTitle eyebrow="Administration" title="User Management" description="Create supervisor accounts and control their access." action={<button onClick={() => setForm("new")} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-white"><Plus size={17}/>{t("Add sub-user")}</button>}/>
    <div className="mb-5 grid gap-3 sm:grid-cols-3">{[["Sub-users", data?.total || 0], ["Active accounts", data?.total || 0], ["Plants available", plantData?.items.length || 0]].map(([label, amount]) => <Panel key={String(label)} className="p-4"><p className="text-xs text-slate-500">{t(String(label))}</p><p className="mt-1 text-2xl font-semibold">{amount}</p></Panel>)}</div>
    <Panel><div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"><div><h2 className="text-sm font-semibold">{t("Supervisor accounts")}</h2><p className="mt-1 text-xs text-slate-500">{data?.total || 0} {t("accounts · permissions are enforced by the server.")}</p></div><div className="relative w-full sm:max-w-[270px]"><Search size={16} className="absolute left-3 top-3 text-slate-400"/><input type="search" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className={`${inputClass} pl-9`} placeholder={t("Search users")}/></div></div>
      {error ? <div className="p-5 text-sm text-red-600">{error.message}</div> : isLoading ? <Loader/> : !users.length ? <EmptyState title="No users found" note={search ? "Try another name or username." : "Create a sub-user to give supervisors controlled access."}/> : <>
        <div className="hidden overflow-x-auto md:block"><table className="w-full text-left text-xs"><thead className="bg-canvas text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">{t("User")}</th><th className="px-4 py-3">{t("Pages")}</th><th className="px-4 py-3">{t("Category Master")}</th><th className="px-4 py-3">{t("Plants")}</th><th className="px-4 py-3">{t("Status")}</th><th className="px-5 py-3 text-right">{t("Actions")}</th></tr></thead><tbody className="divide-y divide-line">{users.map(item => <tr key={item._id}><td className="px-5 py-4"><b>{item.fullName}</b><span className="mt-1 block text-slate-500">@{item.username}</span></td><td className="px-4 py-4">{labels(item.accessPages, t)}</td><td className="px-4 py-4">{categoryLabels(item.categoryPermissions || [], t)}</td><td className="px-4 py-4">{item.accessPlants.join(", ") || t("None")}</td><td className="px-4 py-4"><Status/></td><td className="px-5 py-3"><Actions edit={() => setForm(item)} remove={() => setDeleting(item)}/></td></tr>)}</tbody></table></div>
        <div className="divide-y divide-line md:hidden">{users.map(item => <article key={item._id} className="p-4"><div className="flex items-start justify-between"><div><h3 className="font-semibold">{item.fullName}</h3><p className="mt-1 text-xs text-slate-500">@{item.username}</p></div><Status/></div><p className="mt-3 text-[10px] font-bold uppercase text-slate-400">{t("Access pages")}</p><p className="mt-1 text-xs leading-5">{labels(item.accessPages, t)}</p><p className="mt-3 text-[10px] font-bold uppercase text-slate-400">{t("Category Master")}</p><p className="mt-1 text-xs leading-5">{categoryLabels(item.categoryPermissions || [], t)}</p><p className="mt-3 text-[10px] font-bold uppercase text-slate-400">{t("Access plants")}</p><p className="mt-1 text-xs">{item.accessPlants.join(", ") || t("None")}</p><div className="mt-3"><Actions edit={() => setForm(item)} remove={() => setDeleting(item)}/></div></article>)}</div>
      </>}
      {Boolean(data?.pages && data.pages > 1) && <div className="flex items-center justify-between border-t border-line px-4 py-3"><span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages: data?.pages || 1 })}</span><div className="flex gap-2"><button aria-label={t("Previous page")} disabled={page <= 1} onClick={() => setPage(page - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button><button aria-label={t("Next page")} disabled={page >= (data?.pages || 1)} onClick={() => setPage(page + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button></div></div>}
    </Panel>
    {(form === "new" || form) && <UserForm item={form === "new" ? null : form} plants={plantData?.items.filter(plant => plant.active !== false) || []} onClose={() => setForm(null)} onSaved={() => { setForm(null); void mutate(); }}/>}
    {deleting && <TypeToDeleteDialog id={deleting._id} name={`${deleting.fullName} (@${deleting.username})`} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); void mutate(); }}/>}
  </>;
}
function labels(values: string[], t: (key: string) => string) { return values.map(value => t(({ dashboard: "Dashboard", masters: "Data Master", inventory: "Inventory", reports: "Reports" }[value] || value))).join(", ") || t("None"); }
function categoryLabels(values: string[], t: (key: string) => string) { return values.map(value => t(({ view: "View", add: "Add", edit: "Edit", delete: "Delete" }[value] || value))).join(", ") || t("None"); }
function Status() { const { t } = useI18n(); return <span className="rounded-full bg-mint px-2 py-1 text-[10px] font-semibold text-forest">{t("Active")}</span>; }
function Actions({ edit, remove }: { edit: () => void; remove: () => void }) { const { t } = useI18n(); return <div className="flex gap-2"><button onClick={edit} className="min-h-10 flex-1 rounded-lg border border-line px-3 text-xs font-semibold md:flex-none">{t("Edit / Reset password")}</button><button onClick={remove} aria-label={t("Delete user")} className="grid h-10 w-10 place-items-center rounded-lg border border-line text-slate-500 hover:text-red-600"><Trash2 size={16}/></button></div>; }
