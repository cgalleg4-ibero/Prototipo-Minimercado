"use server";

import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { products, saleItems, sales, stockMovements } from "@/lib/db/schema";
import { canAccessPos } from "@/lib/permissions";
import {
  type PaymentMethod,
  calculateLineTotals,
  calculateSaleTotals,
  roundMoney,
  validateSaleCheckoutMeta,
} from "@/lib/sales-calc";
import { requireSession } from "@/lib/session";

export type CartItemInput = {
  productId: string;
  qty: number;
};

export type CheckoutSaleInput = {
  items: CartItemInput[];
  paymentMethod: PaymentMethod;
  amountReceived?: number | null;
};

export async function checkoutSale(input: CheckoutSaleInput) {
  const session = await requireSession();
  if (!session || !canAccessPos(session.role)) {
    return { error: "Sesión no válida o sin permisos para registrar ventas." };
  }

  const items = Array.isArray(input?.items) ? input.items : [];
  if (!items.length) {
    return { error: "El carrito está vacío." };
  }

  const metaValidation = validateSaleCheckoutMeta({
    paymentMethod: input.paymentMethod,
    amountReceived: input.amountReceived,
  });

  if (!metaValidation.ok) {
    return { error: metaValidation.error };
  }

  const mergedByProduct = new Map<string, number>();
  for (const item of items) {
    const productId = String(item.productId || "").trim();
    const qty = Math.floor(Number(item.qty));
    if (!productId || !Number.isFinite(qty) || qty <= 0) {
      return { error: "Todas las cantidades deben ser enteros mayores a 0." };
    }
    mergedByProduct.set(
      productId,
      (mergedByProduct.get(productId) ?? 0) + qty,
    );
  }

  const normalized = Array.from(mergedByProduct.entries()).map(
    ([productId, qty]) => ({ productId, qty }),
  );

  if (!normalized.length) {
    return { error: "Cantidades inválidas." };
  }

  const { paymentMethod, amountReceived } = metaValidation.data;

  try {
    const saleId = await db.transaction(async (tx) => {
      let costTotal = 0;
      const lines: {
        productId: string;
        qty: number;
        unitPrice: string;
        unitCost: string;
        unitPriceNum: number;
        discountRateNum: number;
        taxRateNum: number;
        discountAmount: string;
        taxAmount: string;
      }[] = [];

      for (const item of normalized) {
        const [product] = await tx
          .select()
          .from(products)
          .where(eq(products.id, item.productId))
          .limit(1);

        if (!product || !product.active) {
          throw new Error("Producto no disponible.");
        }

        if (item.qty > product.stock) {
          throw new Error(
            `No puedes superar el stock disponible de "${product.name}". Stock máximo disponible: ${product.stock} ${product.stock === 1 ? "unidad" : "unidades"}.`,
          );
        }

        const result = await tx.execute(sql`
          UPDATE products
          SET stock = stock - ${item.qty}
          WHERE id = ${item.productId} AND stock >= ${item.qty} AND active = true
          RETURNING id
        `);

        if (!result.count && !(Array.isArray(result) && result.length)) {
          throw new Error(
            `Stock insuficiente para "${product.name}". Stock máximo disponible: ${product.stock}.`,
          );
        }

        const unitPriceNum = Number(product.salePrice);
        const unitCostNum = Number(product.costPrice);
        const discountRateNum = Number(product.discountRate ?? 0);
        const taxRateNum = Number(product.taxRate ?? 0);
        const lineCalc = calculateLineTotals({
          unitPrice: unitPriceNum,
          qty: item.qty,
          discountRate: discountRateNum,
          taxRate: taxRateNum,
        });

        costTotal += unitCostNum * item.qty;

        lines.push({
          productId: product.id,
          qty: item.qty,
          unitPrice: product.salePrice,
          unitCost: product.costPrice,
          unitPriceNum,
          discountRateNum: lineCalc.discountRate,
          taxRateNum: lineCalc.taxRate,
          discountAmount: lineCalc.discountAmount.toFixed(2),
          taxAmount: lineCalc.taxAmount.toFixed(2),
        });

        await tx.insert(stockMovements).values({
          id: nanoid(),
          productId: product.id,
          delta: -item.qty,
          reason: "venta",
          userId: session.userId,
        });
      }

      const totals = calculateSaleTotals(
        lines.map((line) => ({
          unitPrice: line.unitPriceNum,
          qty: line.qty,
          discountRate: line.discountRateNum,
          taxRate: line.taxRateNum,
        })),
      );

      let changeAmount: number | null = null;
      if (paymentMethod === "efectivo" && amountReceived !== null) {
        if (amountReceived < totals.total) {
          throw new Error(
            "El monto recibido en efectivo debe ser mayor o igual al total a pagar.",
          );
        }
        changeAmount = roundMoney(amountReceived - totals.total);
      }

      const id = nanoid();
      const receiptNumber = `RC-${Date.now().toString().slice(-8)}`;

      await tx.insert(sales).values({
        id,
        userId: session.userId,
        subtotal: totals.subtotal.toFixed(2),
        discountAmount: totals.discountAmount.toFixed(2),
        taxRate: totals.taxRate.toFixed(2),
        taxAmount: totals.taxAmount.toFixed(2),
        total: totals.total.toFixed(2),
        costTotal: roundMoney(costTotal).toFixed(2),
        paymentMethod,
        amountReceived:
          amountReceived !== null ? amountReceived.toFixed(2) : null,
        changeAmount: changeAmount !== null ? changeAmount.toFixed(2) : null,
        receiptNumber,
      });

      await tx.insert(saleItems).values(
        lines.map((line) => ({
          id: nanoid(),
          saleId: id,
          productId: line.productId,
          qty: line.qty,
          unitPrice: line.unitPrice,
          unitCost: line.unitCost,
          discountRate: line.discountRateNum.toFixed(2),
          discountAmount: line.discountAmount,
          taxRate: line.taxRateNum.toFixed(2),
          taxAmount: line.taxAmount,
        })),
      );

      return id;
    });

    revalidatePath("/pos");
    revalidatePath("/pos/catalogo");
    revalidatePath("/catalogo");
    revalidatePath("/admin");
    revalidatePath("/admin/inventario");
    revalidatePath("/admin/reportes");
    return { ok: true, saleId };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "Error al registrar la venta.",
    };
  }
}
