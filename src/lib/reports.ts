import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  expenses,
  products,
  saleItems,
  sales,
  stockMovements,
  users,
} from "@/lib/db/schema";
import { toNumber } from "@/lib/format";
import {
  type TopProductMetric,
  type TopProductsSort,
  buildPaymentBreakdown,
  rankTopProducts,
  resolveReportDateRange,
} from "@/lib/report-utils";
import { roundMoney } from "@/lib/sales-calc";

export function parseDateRange(from?: string, to?: string) {
  const resolved = resolveReportDateRange(from, to);
  return { start: resolved.start, end: resolved.end };
}

export async function getReportSummary(from?: string, to?: string) {
  const { start, end } = parseDateRange(from, to);

  const [salesAgg] = await db
    .select({
      ingresos: sql<string>`coalesce(sum(${sales.total}), 0)`,
      subtotal: sql<string>`coalesce(sum(${sales.subtotal}), 0)`,
      descuentos: sql<string>`coalesce(sum(${sales.discountAmount}), 0)`,
      impuestos: sql<string>`coalesce(sum(${sales.taxAmount}), 0)`,
      cogs: sql<string>`coalesce(sum(${sales.costTotal}), 0)`,
      count: sql<number>`count(*)::int`,
    })
    .from(sales)
    .where(and(gte(sales.createdAt, start), lte(sales.createdAt, end)));

  const [expenseAgg] = await db
    .select({
      egresos: sql<string>`coalesce(sum(${expenses.amount}), 0)`,
    })
    .from(expenses)
    .where(and(gte(expenses.createdAt, start), lte(expenses.createdAt, end)));

  const ingresos = toNumber(salesAgg?.ingresos);
  const subtotal = toNumber(salesAgg?.subtotal);
  const descuentos = toNumber(salesAgg?.descuentos);
  const impuestos = toNumber(salesAgg?.impuestos);
  const cogs = toNumber(salesAgg?.cogs);
  const egresos = toNumber(expenseAgg?.egresos);
  const ventasCount = Number(salesAgg?.count || 0);
  const ticketPromedio =
    ventasCount > 0 ? roundMoney(ingresos / ventasCount) : 0;
  const gananciaBruta = ingresos - cogs;
  const gananciaNeta = gananciaBruta - egresos;

  return {
    start,
    end,
    ingresos,
    subtotal,
    descuentos,
    impuestos,
    cogs,
    egresos,
    gananciaBruta,
    gananciaNeta,
    ventasCount,
    ticketPromedio,
  };
}

export async function getPaymentMethodBreakdown(from?: string, to?: string) {
  const { start, end } = parseDateRange(from, to);

  const rows = await db
    .select({
      paymentMethod: sales.paymentMethod,
      transactions: sql<number>`count(*)::int`,
      total: sql<string>`coalesce(sum(${sales.total}), 0)`,
    })
    .from(sales)
    .where(and(gte(sales.createdAt, start), lte(sales.createdAt, end)))
    .groupBy(sales.paymentMethod);

  return buildPaymentBreakdown(
    rows.map((r) => ({
      paymentMethod: r.paymentMethod,
      transactions: Number(r.transactions || 0),
      total: toNumber(r.total),
    })),
  );
}

export async function getTopProductsInRange(
  from?: string,
  to?: string,
  sortBy: TopProductsSort = "units",
  limit = 10,
): Promise<TopProductMetric[]> {
  const { start, end } = parseDateRange(from, to);

  const rows = await db
    .select({
      productId: products.id,
      sku: products.sku,
      productName: products.name,
      category: products.category,
      unitsSold: sql<number>`coalesce(sum(${saleItems.qty}), 0)::int`,
      revenue: sql<string>`coalesce(sum((${saleItems.unitPrice} * ${saleItems.qty}) - ${saleItems.discountAmount} + ${saleItems.taxAmount}), 0)`,
      transactionsCount: sql<number>`count(distinct ${saleItems.saleId})::int`,
    })
    .from(saleItems)
    .innerJoin(sales, eq(saleItems.saleId, sales.id))
    .innerJoin(products, eq(saleItems.productId, products.id))
    .where(and(gte(sales.createdAt, start), lte(sales.createdAt, end)))
    .groupBy(products.id, products.sku, products.name, products.category);

  return rankTopProducts(
    rows.map((r) => ({
      productId: r.productId,
      sku: r.sku,
      productName: r.productName,
      category: r.category,
      unitsSold: Number(r.unitsSold || 0),
      revenue: roundMoney(toNumber(r.revenue)),
      transactionsCount: Number(r.transactionsCount || 0),
    })),
    sortBy,
    limit,
  );
}

export async function getSalesInRange(from?: string, to?: string) {
  const { start, end } = parseDateRange(from, to);
  return db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      subtotal: sales.subtotal,
      discountAmount: sales.discountAmount,
      taxRate: sales.taxRate,
      taxAmount: sales.taxAmount,
      total: sales.total,
      costTotal: sales.costTotal,
      paymentMethod: sales.paymentMethod,
      createdAt: sales.createdAt,
      userName: users.name,
    })
    .from(sales)
    .innerJoin(users, eq(sales.userId, users.id))
    .where(and(gte(sales.createdAt, start), lte(sales.createdAt, end)))
    .orderBy(desc(sales.createdAt));
}

export async function getMovementsInRange(from?: string, to?: string) {
  const { start, end } = parseDateRange(from, to);
  return db
    .select({
      id: stockMovements.id,
      productId: stockMovements.productId,
      delta: stockMovements.delta,
      reason: stockMovements.reason,
      note: stockMovements.note,
      createdAt: stockMovements.createdAt,
      productName: products.name,
      sku: products.sku,
      userName: users.name,
    })
    .from(stockMovements)
    .innerJoin(products, eq(stockMovements.productId, products.id))
    .innerJoin(users, eq(stockMovements.userId, users.id))
    .where(
      and(
        gte(stockMovements.createdAt, start),
        lte(stockMovements.createdAt, end),
      ),
    )
    .orderBy(desc(stockMovements.createdAt));
}

export async function getRecentStockMovements(limit = 50) {
  return db
    .select({
      id: stockMovements.id,
      productId: stockMovements.productId,
      delta: stockMovements.delta,
      reason: stockMovements.reason,
      note: stockMovements.note,
      createdAt: stockMovements.createdAt,
      productName: products.name,
      sku: products.sku,
      userName: users.name,
    })
    .from(stockMovements)
    .innerJoin(products, eq(stockMovements.productId, products.id))
    .innerJoin(users, eq(stockMovements.userId, users.id))
    .orderBy(desc(stockMovements.createdAt))
    .limit(limit);
}

export async function getSaleDetail(saleId: string) {
  const [sale] = await db
    .select({
      id: sales.id,
      receiptNumber: sales.receiptNumber,
      subtotal: sales.subtotal,
      discountAmount: sales.discountAmount,
      taxRate: sales.taxRate,
      taxAmount: sales.taxAmount,
      total: sales.total,
      costTotal: sales.costTotal,
      paymentMethod: sales.paymentMethod,
      amountReceived: sales.amountReceived,
      changeAmount: sales.changeAmount,
      createdAt: sales.createdAt,
      userName: users.name,
    })
    .from(sales)
    .innerJoin(users, eq(sales.userId, users.id))
    .where(eq(sales.id, saleId))
    .limit(1);

  if (!sale) return null;

  const items = await db
    .select({
      id: saleItems.id,
      qty: saleItems.qty,
      unitPrice: saleItems.unitPrice,
      unitCost: saleItems.unitCost,
      discountRate: saleItems.discountRate,
      discountAmount: saleItems.discountAmount,
      taxRate: saleItems.taxRate,
      taxAmount: saleItems.taxAmount,
      productName: products.name,
      sku: products.sku,
    })
    .from(saleItems)
    .innerJoin(products, eq(saleItems.productId, products.id))
    .where(eq(saleItems.saleId, saleId));

  return { sale, items };
}
