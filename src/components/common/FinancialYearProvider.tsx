"use client";

import useSWR from "swr";
import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { fetcher } from "@/lib/client";
import { useAuth } from "@/hooks/useAuth";

type FinancialYearData = { items: string[]; current: string };
type FinancialYearContextValue = {
  current: string;
  selected: string;
  setSelected: (value: string) => void;
  items: string[];
};

const FinancialYearContext = createContext<FinancialYearContextValue | null>(null);

export function FinancialYearProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { data } = useSWR<FinancialYearData>("/api/financial-years", fetcher);
  const current = data?.current || "2026-27";
  const items = useMemo(() => user?.role === "sub-user" ? [current] : (data?.items || [current]), [current, data?.items, user?.role]);
  const [selected, setSelected] = useState(current);

  useEffect(() => {
    if (user?.role === "sub-user") {
      setSelected(current);
    } else if (!items.includes(selected)) {
      setSelected(current);
    }
  }, [current, items, selected, user?.role]);

  return (
    <FinancialYearContext.Provider value={{ current, selected, setSelected, items }}>
      {children}
    </FinancialYearContext.Provider>
  );
}

export function useFinancialYear() {
  const context = useContext(FinancialYearContext);
  if (!context) throw new Error("FinancialYearProvider is required.");
  return context;
}

export function FinancialYearSelector() {
  const { user } = useAuth();
  const { selected, setSelected, items, current } = useFinancialYear();
  if (!user) return null;
  if (user.role === "sub-user") {
    return <div className="mb-4 inline-flex min-h-10 items-center rounded-xl border border-line bg-white px-3 text-xs font-semibold text-forest">FY: {current}</div>;
  }
  return (
    <label className="mb-4 flex min-h-10 w-full items-center gap-2 rounded-xl border border-line bg-white px-3 text-xs font-semibold text-slate-600 sm:w-auto">
      <span>FY:</span>
      <select value={selected} onChange={event => setSelected(event.target.value)} className="min-w-[96px] bg-transparent font-semibold text-ink outline-none">
        {items.map(year => <option key={year} value={year}>{year}</option>)}
      </select>
    </label>
  );
}
