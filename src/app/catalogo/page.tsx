import { redirect } from "next/navigation";
import { requireSession } from "@/lib/session";

export default async function CatalogoRedirectPage() {
  const session = await requireSession();
  if (!session) {
    redirect("/");
  }

  if (session.role === "admin") {
    redirect("/admin/inventario");
  }

  redirect("/pos/catalogo");
}
