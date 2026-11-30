import { asc, desc, eq } from "drizzle-orm";
import { SuppliersManager } from "@/components/SuppliersManager";
import { db } from "@/lib/db";
import {
  products,
  supplierProducts,
  suppliers,
  supplyOrderItems,
  supplyOrders,
  users,
} from "@/lib/db/schema";
import type {
  SupplierLinkedProduct,
  SupplierRecord,
  SupplyOrderItemRecord,
  SupplyOrderRecord,
} from "@/lib/suppliers";

export default async function ProveedoresPage() {
  const [
    supplierRows,
    productRows,
    linkRows,
    orderRows,
    orderItemRows,
  ] = await Promise.all([
    db.select().from(suppliers).orderBy(asc(suppliers.name)),
    db.select().from(products).orderBy(asc(products.name)),
    db
      .select({
        supplierId: supplierProducts.supplierId,
        productId: supplierProducts.productId,
      })
      .from(supplierProducts),
    db
      .select({
        id: supplyOrders.id,
        orderNumber: supplyOrders.orderNumber,
        supplierId: supplyOrders.supplierId,
        supplierName: suppliers.name,
        status: supplyOrders.status,
        notes: supplyOrders.notes,
        userName: users.name,
        createdAt: supplyOrders.createdAt,
        receivedAt: supplyOrders.receivedAt,
      })
      .from(supplyOrders)
      .innerJoin(suppliers, eq(supplyOrders.supplierId, suppliers.id))
      .innerJoin(users, eq(supplyOrders.userId, users.id))
      .orderBy(desc(supplyOrders.createdAt))
      .limit(30),
    db
      .select({
        id: supplyOrderItems.id,
        orderId: supplyOrderItems.orderId,
        productId: supplyOrderItems.productId,
        qty: supplyOrderItems.qty,
        unitCost: supplyOrderItems.unitCost,
        sku: products.sku,
        productName: products.name,
      })
      .from(supplyOrderItems)
      .innerJoin(products, eq(supplyOrderItems.productId, products.id)),
  ]);

  const productMap = new Map<string, SupplierLinkedProduct>();
  const catalogProducts: SupplierLinkedProduct[] = productRows.map((p) => {
    const item: SupplierLinkedProduct = {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      costPrice: p.costPrice,
      stock: p.stock,
      minStock: p.minStock,
      active: p.active,
    };
    productMap.set(p.id, item);
    return item;
  });

  const productsBySupplier = new Map<string, SupplierLinkedProduct[]>();
  for (const link of linkRows) {
    const product = productMap.get(link.productId);
    if (!product) continue;
    const list = productsBySupplier.get(link.supplierId) ?? [];
    list.push(product);
    productsBySupplier.set(link.supplierId, list);
  }

  const supplierRecords: SupplierRecord[] = supplierRows.map((s) => ({
    id: s.id,
    name: s.name,
    taxId: s.taxId,
    phone: s.phone,
    email: s.email,
    address: s.address,
    contactPerson: s.contactPerson,
    notes: s.notes,
    active: s.active,
    createdAt: s.createdAt.toISOString(),
    products: (productsBySupplier.get(s.id) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name, "es"),
    ),
  }));

  const itemsByOrder = new Map<string, SupplyOrderItemRecord[]>();
  for (const row of orderItemRows) {
    const list = itemsByOrder.get(row.orderId) ?? [];
    list.push({
      id: row.id,
      productId: row.productId,
      sku: row.sku,
      productName: row.productName,
      qty: row.qty,
      unitCost: row.unitCost,
    });
    itemsByOrder.set(row.orderId, list);
  }

  const orderRecords: SupplyOrderRecord[] = orderRows.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    supplierId: o.supplierId,
    supplierName: o.supplierName,
    status: o.status,
    notes: o.notes,
    userName: o.userName,
    createdAt: o.createdAt.toISOString(),
    receivedAt: o.receivedAt ? o.receivedAt.toISOString() : null,
    items: itemsByOrder.get(o.id) ?? [],
  }));

  return (
    <SuppliersManager
      suppliers={supplierRecords}
      products={catalogProducts}
      orders={orderRecords}
    />
  );
}
