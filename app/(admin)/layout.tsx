import { redirect } from "next/navigation";
import { AdminShell } from "@/components/admin/AdminShell";
import { isAdminSessionValid } from "@/lib/admin-auth";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const authenticated = await isAdminSessionValid();
  if (!authenticated) {
    redirect("/acesso?next=/dashboard");
  }
  return <AdminShell>{children}</AdminShell>;
}
