"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "@/hooks/useAuth";
import Panel from "@/components/common/Panel";
import { masterTabs } from "@/types";
import PlantMaster from "@/components/data-master/PlantMaster";
import MaterialMaster from "@/components/data-master/MaterialMaster";
import BinMaster from "@/components/data-master/BinMaster";
import TransitTypeMaster from "@/components/data-master/TransitTypeMaster";
import CategoryMaster from "@/components/data-master/CategoryMaster";
import { useI18n } from "@/i18n";
export default function MasterTabs() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const { t } = useI18n();
  const canManageMasters = user?.role === "admin" || Boolean(user?.accessPages.includes("masters"));
  const canUseCategoryMaster = user?.role === "admin" || Boolean(user?.categoryPermissions?.length);
  const tabs = masterTabs.filter(item => item.id === "category-master" ? canUseCategoryMaster : canManageMasters);
  const tab = params.get("tab");
  const requested = tab === "material" ? "materials" : tab === "bin" ? "bin-ranges" : tab === "transit" ? "transit-types" : tab === "category" ? "category-master" : "plants";
  const selected = !canManageMasters && canUseCategoryMaster ? "category-master" : requested;
  const defaultTab = canManageMasters ? "plant" : "category";
  useEffect(() => {
    if (!user) return;
    if (!tab || requested !== selected || !tabs.some(item => item.id === selected)) router.replace(`${pathname}?tab=${defaultTab}`, { scroll: false });
  }, [defaultTab, pathname, router, selected, tab, tabs, user]);
  function choose(id: string) {
    const urlTab = id === "materials" ? "material" : id === "bin-ranges" ? "bin" : id === "transit-types" ? "transit" : id === "category-master" ? "category" : "plant";
    router.replace(`${pathname}?tab=${urlTab}`, { scroll: false });
  }
  return <div><Panel className="mb-5"><div className="scrollbar-hide flex gap-1 overflow-x-auto px-3 pt-3 sm:px-5">{tabs.map(item => <button key={item.id} onClick={() => choose(item.id)} className={`min-h-11 shrink-0 rounded-t-lg border-b-2 px-4 text-xs font-semibold ${selected === item.id ? "border-forest text-forest" : "border-transparent text-slate-500"}`}>{t(item.label)}</button>)}</div></Panel>
    {selected === "plants" ? <PlantMaster canEdit={user?.role === "admin"}/> : selected === "materials" ? <MaterialMaster canEdit={user?.role === "admin"}/> : selected === "bin-ranges" ? <BinMaster canEdit={user?.role === "admin"}/> : selected === "transit-types" ? <TransitTypeMaster canEdit={user?.role === "admin"}/> : user ? <CategoryMaster user={user}/> : null}
  </div>;
}
