"use client";
import { useState } from "react";
import { useSWRConfig } from "swr";
import { useAuth } from "@/hooks/useAuth";
import { useStockOptions } from "@/hooks/useStock";
import { selectClass } from "@/components/common/Field";
import PageTitle from "@/components/common/PageTitle";
import InventoryActions, { InventoryActionType } from "@/components/inventory/InventoryActions";
import InventoryHistory from "@/components/inventory/InventoryHistory";
import InwardModal from "@/components/inventory/InwardModal";
import OutwardModal from "@/components/inventory/OutwardModal";
import AddStackCardModal from "@/components/inventory/AddStackCardModal";
import EntryUpdateDialog from "@/components/inventory/EntryUpdateDialog";
import StackCardList from "@/components/inventory/StackCardList";
import StackCardPreviewModal from "@/components/report/StackCardPreviewModal";
import StackCardPreviewErrorBoundary from "@/components/report/StackCardPreviewErrorBoundary";
import StackCardEditModal from "@/components/inventory/StackCardEditModal";
import StackCardDeleteDialog from "@/components/inventory/StackCardDeleteDialog";
import StackCardDetailsModal from "@/components/inventory/StackCardDetailsModal";
import { StackCard } from "@/types";
import { useI18n } from "@/i18n";
import { FinancialYearSelector, useFinancialYear } from "@/components/common/FinancialYearProvider";
export default function InventoryPage() {
  const [dialog, setDialog] = useState<InventoryActionType | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [plantCode, setPlantCode] = useState("");
  const [previewCardId, setPreviewCardId] = useState("");
  const [detailsCardId, setDetailsCardId] = useState("");
  const [editCard, setEditCard] = useState<StackCard | null>(null);
  const [deleteCard, setDeleteCard] = useState<StackCard | null>(null);
  const { user } = useAuth();
  const { t } = useI18n();
  const { selected: financialYear } = useFinancialYear();
  const { data: options } = useStockOptions("inventory");
  const { mutate: mutateAll } = useSWRConfig();
  function refreshEntryData() {
    setRefreshKey(value => value + 1);
    void mutateAll(key => typeof key === "string" && (
      key.startsWith("/api/dashboard") ||
      key.startsWith("/api/reports") ||
      key.startsWith("/api/stock") ||
      key.startsWith("/api/stack-cards") ||
      key.startsWith("/api/inventory/history")
    ));
  }
  return <>
    <PageTitle eyebrow="Warehouse operations" title="Inventory" description="Record and review every warehouse movement." action={<FinancialYearSelector/>}/>
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-line bg-white p-4 shadow-card sm:flex-row sm:items-end">
      <label className="block w-full sm:max-w-xs"><span className="mb-1.5 block text-xs font-semibold text-slate-600">{t("Plant Code")}</span><select value={plantCode} onChange={event => setPlantCode(event.target.value)} className={selectClass}><option value="">{t("All")}</option>{(options?.plants || []).map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode}</option>)}</select></label>
      <button type="button" disabled={!plantCode} onClick={() => setPlantCode("")} className="min-h-11 rounded-xl border border-line px-4 text-xs font-semibold text-slate-600 transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-45">{t("Clear Filter")}</button>
    </div>
    <InventoryActions onSelect={setDialog}/>{user && <StackCardList user={user} plants={options?.plants || []} plantCode={plantCode} financialYear={financialYear} refreshKey={refreshKey} onPreview={setPreviewCardId} onDetails={setDetailsCardId} onEdit={setEditCard} onDelete={setDeleteCard}/>}<InventoryHistory refreshKey={refreshKey} user={user || null} plantCode={plantCode} financialYear={financialYear} options={options} onChanged={refreshEntryData}/>
    {user && dialog === "INWARD" && <InwardModal user={user} options={options} financialYear={financialYear} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setRefreshKey(value => value + 1); }}/>}
    {user && dialog === "OUTWARD" && <OutwardModal user={user} options={options} financialYear={financialYear} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); setRefreshKey(value => value + 1); }}/>}
    {user && dialog === "ENTRY_UPDATE" && <EntryUpdateDialog user={user} options={options} financialYear={financialYear} onClose={() => setDialog(null)} onChanged={refreshEntryData}/>}
    {user && dialog === "OPENING" && <AddStackCardModal user={user} options={options} financialYear={financialYear} onClose={() => setDialog(null)} onSaved={id => { setDialog(null); setRefreshKey(value => value + 1); if (id) setPreviewCardId(id); }}/>}
    {editCard && user?.role === "admin" && <StackCardEditModal card={editCard} onClose={() => setEditCard(null)} onSaved={() => { setEditCard(null); setRefreshKey(value => value + 1); }}/>}
    {deleteCard && user?.role === "admin" && <StackCardDeleteDialog card={deleteCard} onClose={() => setDeleteCard(null)} onDeleted={() => { setDeleteCard(null); setRefreshKey(value => value + 1); }}/>}
    {detailsCardId && <StackCardDetailsModal stackCardId={detailsCardId} onClose={() => setDetailsCardId("")}/>}
    {previewCardId && <StackCardPreviewErrorBoundary onClose={() => setPreviewCardId("")}><StackCardPreviewModal stackCardId={previewCardId} onClose={() => setPreviewCardId("")}/></StackCardPreviewErrorBoundary>}
  </>;
}
