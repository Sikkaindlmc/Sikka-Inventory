import UserList from "@/components/users/UserList";
import { ensurePageAccess } from "@/lib/pageAccess";

export default async function UserManagementPage() {
  if (!await ensurePageAccess("users")) return null;
  return <UserList/>;
}
