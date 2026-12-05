"use client";

import { Plant } from "@/types";
import { selectClass } from "@/components/common/Field";
import { useI18n } from "@/i18n";
export default function PlantSelect({ plants, value, onChange, allowAll = false }: { plants: Plant[]; value: string; onChange: (value: string) => void; allowAll?: boolean }) {
  const { t } = useI18n();
  return <select value={value} onChange={event => onChange(event.target.value)} className={selectClass}>
    {allowAll && <option value="">{t("All Plants")}</option>}
    {!value && !allowAll && <option value="">{t("Select plant")}</option>}
    {plants.map(plant => <option key={plant._id} value={plant.plantCode}>{plant.plantCode} · {plant.companyName}</option>)}
  </select>;
}
