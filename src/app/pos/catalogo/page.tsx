import { asc } from "drizzle-orm";
import { CatalogManager } from "@/components/CatalogManager";
import type { CatalogProduct } from "@/lib/catalog";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";

export default async function PosCatalogoPage() {
  const rows = await db.select().from(products).orderBy(asc(products.name));

  const catalogProducts: CatalogProduct[] = rows.map((row) => ({
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    costPrice: row.costPrice,
    salePrice: row.salePrice,
    discountRate: row.discountRate,
    taxRate: row.taxRate,
    stock: row.stock,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    active: row.active,
  }));

  return <CatalogManager products={catalogProducts} isAdmin={false} />;
}
