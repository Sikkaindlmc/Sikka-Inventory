"use client";
import useSWR from "swr";
import { useState } from "react";
import { toast } from "sonner";
import { fetcher } from "@/lib/client";
import { BinRange, Plant } from "@/types";
import { useMasterRecords } from "@/hooks/useMasterRecords";
import PageTitle from "@/components/common/PageTitle";
import MasterList from "@/components/data-master/MasterList";
import BinForm from "@/components/data-master/BinForm";
import { useI18n } from "@/i18n";
export default function BinMaster({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const { items, isLoading, error, mutate, page, pages, total, setPage } = useMasterRecords("bin-ranges");
  const { data: plantData } = useSWR<{ items: Plant[] }>("/api/plants?limit=100", fetcher);
  const [form, setForm] = useState<Partial<BinRange> | null>(null);
  return <><PageTitle eyebrow="Setup and configuration" title="Data Master" description="Manage the plants, materials and warehouse BIN ranges."/>
    <MasterList title="BIN Master" items={items} loading={isLoading} error={error} canEdit={canEdit} kind="bin-ranges" page={page} pages={pages} total={total} onPage={setPage} onAdd={() => setForm({})} onEdit={item => setForm(item as BinRange)} onReload={() => { void mutate(); }}/>
    {form && <BinForm item={form} plants={plantData?.items || []} onClose={() => setForm(null)} onSaved={() => { setForm(null); void mutate(); toast.success(t("BIN ranges refreshed.")); }}/>}
  </>;
}
