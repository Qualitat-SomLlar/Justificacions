import { redirect } from "next/navigation";

// Permissions now live in a tab of the Historial page; keep the old address working.
export default function PermisosPage() {
  redirect("/historial?tab=permisos");
}
