"use client";
import { useState } from "react";
import { toast } from "sonner";
import { MasterItem, Plant } from "@/types";
import { useMasterRecords } from "@/hooks/useMasterRecords";
import PageTitle from "@/components/common/PageTitle";
import MasterList from "@/components/data-master/MasterList";
import PlantForm from "@/components/data-master/PlantForm";
import { useI18n } from "@/i18n";
export default function PlantMaster({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const { items, isLoading, error, mutate, page, pages, total, setPage } = useMasterRecords("plants");
  const [form, setForm] = useState<Partial<Plant> | null>(null);
  return <><PageTitle eyebrow="Setup and configuration" title="Data Master" description="Manage the plants, materials and warehouse BIN ranges."/>
    <MasterList title="Plant Master" items={items} loading={isLoading} error={error} canEdit={canEdit} kind="plants" page={page} pages={pages} total={total} onPage={setPage} onAdd={() => setForm({})} onEdit={item => setForm(item as Plant)} onReload={() => { void mutate(); }}/>
    {form && <PlantForm item={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); void mutate(); toast.success(t("Plant list refreshed.")); }}/>}
  </>;
}
