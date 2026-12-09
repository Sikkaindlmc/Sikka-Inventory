"use client";
import useSWR from "swr";
import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { ChevronLeft, ChevronRight, Cpu, Eye, Pencil, Trash2 } from "lucide-react";
import { fetcher, fmt, dateTime } from "@/lib/client";
import { isAndroidWebView, recordNativeStackCardTap } from "@/lib/nativeDownloads";
import { Material, Plant, StackCard, User } from "@/types";
import Panel from "@/components/common/Panel";
import Loader from "@/components/common/Loader";
import { useI18n } from "@/i18n";

function getMaterial(card: StackCard) {
  return typeof card.materialId === "object" ? card.materialId as Material : null;
}

type StackCardListResult = { items: StackCard[]; page?: number; pages?: number; total?: number };

export default function StackCardList({ user, plants, plantCode, refreshKey, onPreview, onDetails, onEdit, onDelete }: {
  user: User; plants: Plant[]; plantCode: string; refreshKey: number; onPreview: (id: string) => void; onDetails: (id: string) => void;
  onEdit: (card: StackCard) => void; onDelete: (card: StackCard) => void;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const isNative = Capacitor.isNativePlatform() || isAndroidWebView();
  const paginatedQuery = new URLSearchParams({
    ...(plantCode ? { plantCode } : {}),
    page: String(page),
    limit: "20"
  });
  const key = isNative
    ? `/api/stack-cards?${paginatedQuery}`
    : plantCode ? `/api/stack-cards?plantCode=${encodeURIComponent(plantCode)}` : "/api/stack-cards";
  const { data, error, isLoading, mutate } = useSWR<StackCardListResult>(key, fetcher);
  useEffect(() => { if (refreshKey) void mutate(); }, [refreshKey, mutate]);
  useEffect(() => { setPage(1); }, [plantCode]);
  useEffect(() => {
    if (isNative && data?.pages && page > data.pages) setPage(data.pages);
  }, [data, isNative, page]);
  function previewCard(card: StackCard, material: Material | null) {
    recordNativeStackCardTap({
      _id: card._id,
      plantCode: card.plantCode,
      binNo: card.binNo,
      materialCode: material?.materialCode || ""
    });
    onPreview(card._id);
  }
  return <Panel className="mb-3">
    <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
      <div><h2 className="text-sm font-semibold">{t("Stack Cards")}</h2><p className="mt-1 text-xs text-slate-500">{data?.total ?? data?.items.length ?? 0} {t("records")} · {t("select a balance to view full history")}</p></div>
    </div>
    {error ? <div role="alert" className="p-5 text-sm text-red-600">{error.message}</div>
      : isLoading ? <Loader/>
        : !data?.items.length ? <p role="status" className="px-4 py-3 text-sm text-slate-500">{t("No Stack Cards found")}</p>
          : <>
          <div className="stack-card-grid grid items-start gap-3 p-3 sm:gap-4 sm:p-4">{data.items.map(card => {
            const material = getMaterial(card);
            const plant = plants.find(item => item.plantCode === card.plantCode);
            const tone = cardTone(card.category);
            const quantity = fmt(card.balance || 0);
            const unit = material?.qtyType || card.qtyType;
            const createdDate = card.createdAt ? new Date(card.createdAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";
            const lastEdit = card.editHistory?.[card.editHistory.length - 1];
            const lastEditor = card.editedBy?.name || card.editedBy?.fullName ||
              lastEdit?.editedBy?.name || lastEdit?.editedBy?.fullName || lastEdit?.editedBy?.username;
            const lastEditedAt = card.editedAt || lastEdit?.editedAt;
            return <article key={card._id} className={`group/card relative h-[184px] min-w-0 overflow-hidden rounded-[18px] text-white shadow-[0_12px_28px_rgba(16,54,39,0.2)] transition duration-200 hover:-translate-y-1 hover:rotate-[-0.4deg] hover:shadow-[0_18px_36px_rgba(16,54,39,0.25)] ${tone}`}>
              <button type="button" onClick={() => previewCard(card, material)} aria-label={t("Open printable Stack Card for {plant} BIN {bin}, {material}", { plant: card.plantCode, bin: card.binNo, material: material?.materialName || t("Material") })} className="absolute inset-0 z-0 rounded-[18px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-forest focus-visible:ring-offset-2"/>
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1] overflow-hidden rounded-[18px]">
                <span className="absolute -right-12 -top-16 h-48 w-48 rounded-full border-[26px] border-white/10"/>
                <span className="absolute -bottom-24 left-1/3 h-44 w-44 rounded-full border-[22px] border-white/10"/>
                <span className="absolute inset-0 bg-gradient-to-br from-white/20 via-transparent to-black/10"/>
              </div>
              <div className="pointer-events-none absolute inset-0 z-[2] flex flex-col p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <img src="/logo.jpg" alt="" className="h-7 w-7 rounded-full border border-white/30 bg-white object-contain p-0.5"/>
                    <div className="min-w-0"><p className="text-[9px] font-bold uppercase tracking-[0.2em] text-white/75">SIKKA</p><p className="truncate text-[10px] font-bold tracking-[0.16em]">{t("STACK CARD")}</p></div>
                  </div>
                  <div className="pointer-events-auto flex shrink-0 gap-1">
                    {user.role === "admin" && <>
                      <ActionButton label={t("Edit {bin} Stack Card", { bin: card.binNo })} onClick={() => onEdit(card)}><Pencil size={13}/></ActionButton>
                      <ActionButton label={t("Delete {bin} Stack Card", { bin: card.binNo })} onClick={() => onDelete(card)}><Trash2 size={13}/></ActionButton>
                    </>}
                    <ActionButton label={t("Open PDF preview for {bin}", { bin: card.binNo })} onClick={() => previewCard(card, material)}><Eye size={13}/></ActionButton>
                  </div>
                </div>
                <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2"><Cpu size={20} strokeWidth={1.6} className="shrink-0 text-amber-100"/><p className="truncate font-mono text-base font-semibold tracking-[0.25em]" title={card.binNo}>{formatBin(card.binNo)}</p></div>
                  <span title={plant?.companyName || card.plantCode} className="shrink-0 rounded-full border border-white/25 bg-white/15 px-2 py-1 text-[9px] font-bold tracking-wider">{card.plantCode}</span>
                </div>
                <div className="mt-1 min-w-0">
                  <p className="stack-card-tile-material text-xs font-semibold" title={material?.materialName || ""}>{material?.materialName || t("Material")}</p>
                  <p className="mt-0.5 truncate font-mono text-[9px] tracking-wide text-white/65">{material?.materialCode || ""} · ID {card._id.toUpperCase()}</p>
                </div>
                <div className="mt-auto flex min-w-0 items-end justify-between gap-3 border-t border-white/20 pt-2">
                  <div className="min-w-0 flex-1"><p className="truncate text-[10px] font-semibold uppercase tracking-wide text-white/80" title={card.category}>{card.category}</p><p className="mt-0.5 text-[9px] text-white/65">{createdDate}</p>{lastEditor && lastEditedAt && <p className="mt-0.5 truncate text-[8px] text-white/75" title={`${t("Last edited by {name} on {date}", { name: lastEditor, date: dateTime(lastEditedAt) })}`}>{t("Last edited by {name} on {date}", { name: lastEditor, date: dateTime(lastEditedAt) })}</p>}</div>
                  <div className="min-w-0 max-w-[48%] text-right"><p className="text-[9px] font-semibold uppercase leading-3 tracking-wide text-white/70">{t("Balance Qty")}</p><p className="truncate text-lg font-bold tabular-nums tracking-tight">{quantity} <span className="text-xs font-semibold">{unit}</span></p></div>
              </div>
              </div>
              <button type="button" onClick={() => onDetails(card._id)} aria-label={t("View transaction history for {bin}, balance {quantity} {unit}", { bin: card.binNo, quantity, unit })} className="absolute bottom-3 right-3 z-10 h-12 w-36 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90"/>
            </article>;
          })}</div>
          {isNative && data.pages && data.pages > 1 && <div className="flex items-center justify-between border-t border-line px-4 py-3">
            <span className="text-xs text-slate-500">{t("Page {page} of {pages}", { page, pages: data.pages })}</span>
            <div className="flex gap-2">
              <button type="button" aria-label={t("Previous page")} disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronLeft size={17}/></button>
              <button type="button" aria-label={t("Next page")} disabled={page >= data.pages} onClick={() => setPage(value => value + 1)} className="grid h-10 w-10 place-items-center rounded-lg border border-line disabled:opacity-40"><ChevronRight size={17}/></button>
            </div>
          </div>}
          </>}
  </Panel>;
}

function formatBin(value: string) {
  return value.split("").join(" ");
}

function cardTone(category: string) {
  const normalized = category.toLowerCase();
  if (normalized.includes("damage") || normalized.includes("rejection")) return "bg-gradient-to-br from-[#873d35] via-[#b4543e] to-[#d57b40]";
  if (normalized.includes("hold")) return "bg-gradient-to-br from-[#36465e] via-[#536882] to-[#74869a]";
  return "bg-gradient-to-br from-[#145947] via-[#167866] to-[#23978d]";
}

function ActionButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={event => { event.stopPropagation(); onClick(); }} aria-label={label} className="grid h-7 w-7 place-items-center rounded-lg border border-white/25 bg-black/10 text-white backdrop-blur transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90">{children}</button>;
}
