"use client";
import useSWR from "swr";
import { useState } from "react";
import { toast } from "sonner";
import { fetcher } from "@/lib/client";
import { Material, Plant } from "@/types";
import { useMasterRecords } from "@/hooks/useMasterRecords";
import PageTitle from "@/components/common/PageTitle";
import MasterList from "@/components/data-master/MasterList";
import MaterialForm from "@/components/data-master/MaterialForm";
import { useI18n } from "@/i18n";
export default function MaterialMaster({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const { items, isLoading, error, mutate, page, pages, total, setPage } = useMasterRecords("materials");
  const { data: plantData } = useSWR<{ items: Plant[] }>("/api/plants?limit=100", fetcher);
  const [form, setForm] = useState<Partial<Material> | null>(null);
  return <><PageTitle eyebrow="Setup and configuration" title="Data Master" description="Manage the plants, materials and warehouse BIN ranges."/>
    <MasterList title="Material Master" items={items} loading={isLoading} error={error} canEdit={canEdit} kind="materials" page={page} pages={pages} total={total} onPage={setPage} onAdd={() => setForm({})} onEdit={item => setForm(item as Material)} onReload={() => { void mutate(); }}/>
    {form && <MaterialForm item={form} plants={plantData?.items || []} onClose={() => setForm(null)} onSaved={() => { setForm(null); void mutate(); toast.success(t("Material list refreshed.")); }}/>}
  </>;
}
