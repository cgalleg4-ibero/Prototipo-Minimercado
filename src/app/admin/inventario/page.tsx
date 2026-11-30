import { asc, eq } from "drizzle-orm";
import { CatalogManager } from "@/components/CatalogManager";
import type { CatalogProduct, StockMovementEntry } from "@/lib/catalog";
import { db } from "@/lib/db";
import { products, supplierProducts, suppliers } from "@/lib/db/schema";
import { getRecentStockMovements } from "@/lib/reports";
import { parseStockStatusFilter } from "@/lib/stock";
import type { SupplierOption } from "@/lib/suppliers";

export default async function InventarioPage({
  searchParams,
}: {
  searchParams: Promise<{ stockStatus?: string }>;
}) {
  const params = await searchParams;
  const initialStockFilter = parseStockStatusFilter(params.stockStatus);

  const [rows, recentMovements, supplierRows, linkRows] = await Promise.all([
    db.select().from(products).orderBy(asc(products.name)),
    getRecentStockMovements(50),
    db.select().from(suppliers).orderBy(asc(suppliers.name)),
    db
      .select({
        productId: supplierProducts.productId,
        supplierId: supplierProducts.supplierId,
        supplierName: suppliers.name,
      })
      .from(supplierProducts)
      .innerJoin(suppliers, eq(supplierProducts.supplierId, suppliers.id)),
  ]);

  const suppliersByProduct = new Map<
    string,
    { ids: string[]; names: string[] }
  >();
  for (const link of linkRows) {
    const entry = suppliersByProduct.get(link.productId) ?? {
      ids: [],
      names: [],
    };
    entry.ids.push(link.supplierId);
    entry.names.push(link.supplierName);
    suppliersByProduct.set(link.productId, entry);
  }

  const catalogProducts: CatalogProduct[] = rows.map((row) => {
    const assigned = suppliersByProduct.get(row.id);
    return {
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
      supplierIds: assigned?.ids ?? [],
      supplierNames: assigned?.names ?? [],
    };
  });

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

  const availableSuppliers: SupplierOption[] = supplierRows.map((s) => ({
    id: s.id,
    name: s.name,
    taxId: s.taxId,
    phone: s.phone,
    active: s.active,
  }));

  return (
    <CatalogManager
      products={catalogProducts}
      movements={movements}
      availableSuppliers={availableSuppliers}
      isAdmin
      initialStockFilter={initialStockFilter}
    />
  );
}
