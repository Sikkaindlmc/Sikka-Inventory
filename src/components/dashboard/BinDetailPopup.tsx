"use client";
import useSWR from "swr";
import { DashboardRow } from "@/types";
import { fetcher, fmt } from "@/lib/client";
import Modal from "@/components/common/Modal";
import Loader from "@/components/common/Loader";
import EmptyState from "@/components/common/EmptyState";
import { useI18n } from "@/i18n";
type Detail = { rows: { binNo: string; balance: number; date: string }[]; total: number };
export default function BinDetailPopup({ row, category, date, onClose }: { row: DashboardRow; category: string; date: string; onClose: () => void }) {
  const { t } = useI18n();
  const materialIds = row.materialIds.length ? row.materialIds.join(",") : row.materialId;
  const key = `/api/dashboard/bin-detail?plantCode=${encodeURIComponent(row.plantCode)}&materialIds=${encodeURIComponent(materialIds)}&category=${encodeURIComponent(category)}&date=${encodeURIComponent(date)}&timezoneOffset=${new Date().getTimezoneOffset()}`;
  const { data, isLoading } = useSWR<Detail>(key, fetcher);
  return <Modal title={`${category} stock`} subtitle={`${row.materialCode} · ${row.materialName}`} onClose={onClose} footer={<div className="flex items-center justify-between"><span className="text-xs text-slate-500">{t("Total balance")}</span><strong className="text-lg">{fmt(data?.total || 0)} {row.qtyType}</strong></div>}>
    {isLoading ? <Loader/> : !data?.rows.length ? <EmptyState title="No BIN balances" note="There is no balance for this category on the selected date."/> : <div className="overflow-hidden rounded-xl border border-line"><div className="grid grid-cols-[1fr_1fr_1.2fr] bg-canvas px-3 py-3 text-[10px] font-bold uppercase text-slate-500"><span>{t("BIN No.")}</span><span>{t("Date")}</span><span className="text-right">{t("Balance Qty")}</span></div>{data.rows.map(item => <div key={item.binNo} className="grid grid-cols-[1fr_1fr_1.2fr] items-center border-t border-line px-3 py-3 text-xs"><span className="font-semibold">{item.binNo}</span><span>{new Date(date + "T12:00: 00").toLocaleDateString("en-IN")}</span><span className="text-right font-semibold">{fmt(item.balance)} {row.qtyType}</span></div>)}</div>}
  </Modal>;
}
