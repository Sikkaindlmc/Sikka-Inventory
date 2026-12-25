"use client";
import dynamic from "next/dynamic";
import useSWR from "swr";
import { FormEvent, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { fetcher } from "@/lib/client";
import { enumerateBinRanges } from "@/lib/binCode";
import { usePlantAccess } from "@/hooks/usePlantAccess";
import { Material, StackCard } from "@/types";
import Panel from "@/components/common/Panel";
import Field, { selectClass } from "@/components/common/Field";
import PlantSelect from "@/components/common/PlantSelect";
import PageTitle from "@/components/common/PageTitle";
import EmptyState from "@/components/common/EmptyState";
import StackCardPreviewModal from "@/components/report/StackCardPreviewModal";
import StackCardPreviewErrorBoundary from "@/components/report/StackCardPreviewErrorBoundary";
import { useI18n } from "@/i18n";
import { useFinancialYear } from "@/components/common/FinancialYearProvider";

const StackCardDownloadButton = dynamic(() => import("@/components/report/StackCardDownloadButton"), { ssr: false });

export default function StackCardReport() {
  const { t } = useI18n();
  const { selected: financialYear } = useFinancialYear();
  const [plantCode, setPlantCode] = useState("");
  const [binNo, setBinNo] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const { options } = usePlantAccess("reports");
  useEffect(() => { if (!plantCode && options?.plants.length === 1) setPlantCode(options.plants[0].plantCode); }, [options, plantCode]);
  const ranges = (options?.bins || []).filter(range => range.plantCode === plantCode && range.active !== false);
  const bins = enumerateBinRanges(ranges);
  const cardsKey = plantCode && binNo
    ? `/api/stack-cards?purpose=reports&financialYear=${encodeURIComponent(financialYear)}&plantCode=${encodeURIComponent(plantCode)}&binNo=${encodeURIComponent(binNo)}`
    : null;
  const { data: cardData, error, isLoading } = useSWR<{ items: StackCard[] }>(cardsKey, fetcher);
  const cards = cardData?.items || [];
  const materials = cards.reduce<Material[]>((result, card) => {
    const material = card.materialId;
    if (typeof material !== "string" && !result.some(item => item._id === material._id)) result.push(material);
    return result;
  }, []);
  const selectedMaterial = materials.find(material => material._id === materialId);
  const firstSelectedCard = cards.find(card => {
    const cardMaterialId = typeof card.materialId === "string" ? card.materialId : card.materialId._id;
    return cardMaterialId === materialId;
  });
  const filtersComplete = Boolean(plantCode && binNo && materialId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filtersComplete) setPreviewOpen(true);
  }

  return <>
    <PageTitle eyebrow="Reports and exports" title="Reports" description="Generate a print-ready transaction stack card."/>
    <Panel className="mb-5"><form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
      <Field label="Plant Code" required>
        <PlantSelect plants={options?.plants || []} value={plantCode} onChange={value => { setPlantCode(value); setBinNo(""); setMaterialId(""); }}/>
      </Field>
      <Field label="BIN Number" required>
        {bins ? <select required value={binNo} onChange={event => { setBinNo(event.target.value); setMaterialId(""); }} className={selectClass}>
          <option value="">{t("Select BIN")}</option>{bins.map(bin => <option key={bin} value={bin}>{bin}</option>)}
        </select> : <input required type="text" inputMode="text" autoCapitalize="characters" maxLength={24} pattern="[A-Za-z]*[0-9]+" value={binNo} onChange={event => { setBinNo(event.target.value.toUpperCase()); setMaterialId(""); }} className={selectClass} placeholder={t("e.g. A01")}/>}
      </Field>
      <Field label="Material" required>
        <select required disabled={!plantCode || !binNo || isLoading || Boolean(error)} value={materialId} onChange={event => setMaterialId(event.target.value)} className={selectClass}>
          <option value="">{!plantCode || !binNo ? t("Select plant and BIN first") : isLoading ? t("Loading materials…") : t("Select material")}</option>
          {materials.map(material => <option key={material._id} value={material._id}>{material.materialCode} · {material.materialName}</option>)}
        </select>
      </Field>
      {error && <p role="alert" className="text-xs text-red-600 sm:col-span-2 lg:col-span-3">{error.message}</p>}
      {plantCode && binNo && !isLoading && !error && !cards.length && <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-3">{t("No Stack Card found for this BIN")}</p>}
      <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
        <button type="submit" disabled={!filtersComplete} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-forest px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-forest/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300">
          <Search size={16}/>{t("Preview Stack Card")}
        </button>
        <StackCardDownloadButton plantCode={plantCode} binNo={binNo} materialId={materialId} financialYear={financialYear} disabled={!filtersComplete}/>
      </div>
    </form></Panel>
    {!filtersComplete && <Panel><EmptyState title="Choose Stack Card filters" note="Choose a plant, BIN and material to find the Stack Card."/></Panel>}
    {previewOpen && plantCode && binNo && materialId && <StackCardPreviewErrorBoundary onClose={() => setPreviewOpen(false)}><StackCardPreviewModal plantCode={plantCode} binNo={binNo} materialId={materialId} financialYear={financialYear} purpose="reports" onClose={() => setPreviewOpen(false)}/></StackCardPreviewErrorBoundary>}
  </>;
}
