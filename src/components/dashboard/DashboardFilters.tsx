"use client";
import { CalendarDays } from "lucide-react";
import { Plant } from "@/types";
import Field from "@/components/common/Field";
import PlantSelect from "@/components/common/PlantSelect";
import { inputClass } from "@/components/common/Field";
export default function DashboardFilters({ plants, plantCode, date, allPlants, onPlantChange, onDateChange }: { plants: Plant[]; plantCode: string; date: string; allPlants: boolean; onPlantChange: (value: string) => void; onDateChange: (value: string) => void }) {
  return <div className="mb-5 grid gap-3 sm:grid-cols-[minmax(220px,1fr)_190px]">
    <Field label="Plant"><PlantSelect plants={plants} value={plantCode} onChange={onPlantChange} allowAll={allPlants}/></Field>
    <Field label="Stock date"><span className="relative block"><CalendarDays className="pointer-events-none absolute left-3 top-3 text-slate-400" size={17}/><input type="date" value={date} onChange={e => onDateChange(e.target.value)} className={`${inputClass} pl-10`}/></span></Field>
  </div>;
}
