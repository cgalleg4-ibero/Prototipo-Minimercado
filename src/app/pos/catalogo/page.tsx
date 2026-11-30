import { asc } from "drizzle-orm";
import { CatalogManager } from "@/components/CatalogManager";
import type { CatalogProduct, StockMovementEntry } from "@/lib/catalog";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import { getRecentStockMovements } from "@/lib/reports";
import { parseStockStatusFilter } from "@/lib/stock";

export default async function PosCatalogoPage({
  searchParams,
}: {
  searchParams: Promise<{ stockStatus?: string }>;
}) {
  const params = await searchParams;
  const initialStockFilter = parseStockStatusFilter(params.stockStatus);

  const [rows, recentMovements] = await Promise.all([
    db.select().from(products).orderBy(asc(products.name)),
    getRecentStockMovements(50),
  ]);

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
    minStock: row.minStock,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    active: row.active,
  }));

  const movements: StockMovementEntry[] = recentMovements.map((mov) => ({
    id: mov.id,
    productId: mov.productId,
    productName: mov.productName,
    sku: mov.sku,
    delta: mov.delta,
    reason: mov.reason,
    note: mov.note,
    userName: mov.userName,
    createdAt: mov.createdAt.toISOString(),
  }));

  return (
    <CatalogManager
      products={catalogProducts}
      movements={movements}
      isAdmin={false}
      initialStockFilter={initialStockFilter}
    />
  );
}
