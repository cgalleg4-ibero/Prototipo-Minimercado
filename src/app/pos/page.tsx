import { and, asc, eq, gt, gte, isNull, or } from "drizzle-orm";
import { PosClient } from "@/components/PosClient";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";

export default async function PosPage() {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const catalog = await db
    .select({
      id: products.id,
      sku: products.sku,
      name: products.name,
      category: products.category,
      salePrice: products.salePrice,
      discountRate: products.discountRate,
      taxRate: products.taxRate,
      stock: products.stock,
    })
    .from(products)
    .where(
      and(
        eq(products.active, true),
        gt(products.stock, 0),
        or(isNull(products.expiresAt), gte(products.expiresAt, startOfToday)),
      ),
    )
    .orderBy(asc(products.name));

  return <PosClient products={catalog} />;
}
