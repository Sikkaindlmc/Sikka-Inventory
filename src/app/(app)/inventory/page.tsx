import InventoryPage from "@/components/inventory/InventoryPage";
import { ensurePageAccess } from "@/lib/pageAccess";

export default async function InventoryRoute() {
  if (!await ensurePageAccess("inventory")) return null;
  return <InventoryPage/>;
}
