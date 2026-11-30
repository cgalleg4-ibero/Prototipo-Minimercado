export const PAYMENT_METHODS = ["efectivo", "tarjeta", "transferencia"] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type SaleCalcItem = {
  unitPrice: number;
  qty: number;
  discountRate?: number;
  taxRate?: number;
};

export type SaleLineTotals = {
  subtotal: number;
  discountRate: number;
  discountAmount: number;
  taxableBase: number;
  taxRate: number;
  taxAmount: number;
  total: number;
};

export type SaleTotals = {
  subtotal: number;
  discountAmount: number;
  taxableBase: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  itemCount: number;
  lines: SaleLineTotals[];
};

export type SaleInputValidationResult =
  | {
      ok: true;
      data: {
        paymentMethod: PaymentMethod;
        amountReceived: number | null;
      };
    }
  | {
      ok: false;
      error: string;
    };

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isValidPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(value);
}

export function paymentMethodLabel(method: string): string {
  switch (method) {
    case "efectivo":
      return "Efectivo";
    case "tarjeta":
      return "Tarjeta";
    case "transferencia":
      return "Transferencia";
    default:
      return method;
  }
}

export function calculateLineTotals(item: SaleCalcItem): SaleLineTotals {
  const qty = Math.max(0, Math.floor(Number(item.qty) || 0));
  const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
  const discountRate = Number.isFinite(item.discountRate)
    ? Math.min(100, Math.max(0, Number(item.discountRate)))
    : 0;
  const taxRate = Number.isFinite(item.taxRate)
    ? Math.min(100, Math.max(0, Number(item.taxRate)))
    : 0;

  const subtotal = roundMoney(unitPrice * qty);
  const discountAmount = roundMoney((subtotal * discountRate) / 100);
  const taxableBase = Math.max(0, roundMoney(subtotal - discountAmount));
  const taxAmount = roundMoney((taxableBase * taxRate) / 100);
  const total = roundMoney(taxableBase + taxAmount);

  return {
    subtotal,
    discountRate,
    discountAmount,
    taxableBase,
    taxRate,
    taxAmount,
    total,
  };
}

export function calculateSaleTotals(items: SaleCalcItem[]): SaleTotals {
  let subtotal = 0;
  let discountAmount = 0;
  let taxableBase = 0;
  let taxAmount = 0;
  let total = 0;
  let itemCount = 0;
  const lines: SaleLineTotals[] = [];

  for (const item of items) {
    const qty = Math.max(0, Math.floor(Number(item.qty) || 0));
    const line = calculateLineTotals(item);
    lines.push(line);
    itemCount += qty;
    subtotal += line.subtotal;
    discountAmount += line.discountAmount;
    taxableBase += line.taxableBase;
    taxAmount += line.taxAmount;
    total += line.total;
  }

  subtotal = roundMoney(subtotal);
  discountAmount = roundMoney(discountAmount);
  taxableBase = roundMoney(taxableBase);
  taxAmount = roundMoney(taxAmount);
  total = roundMoney(total);

  const effectiveTaxRate =
    taxableBase > 0 && taxAmount > 0
      ? roundMoney((taxAmount / taxableBase) * 100)
      : 0;

  return {
    subtotal,
    discountAmount,
    taxableBase,
    taxRate: effectiveTaxRate,
    taxAmount,
    total,
    itemCount,
    lines,
  };
}

export function validateSaleCheckoutMeta(input: {
  paymentMethod?: string;
  amountReceived?: number | null;
}): SaleInputValidationResult {
  const paymentMethodRaw = String(input.paymentMethod ?? "").trim();
  if (!isValidPaymentMethod(paymentMethodRaw)) {
    return {
      ok: false,
      error:
        "Selecciona un medio de pago válido (efectivo, tarjeta o transferencia).",
    };
  }

  let amountReceived: number | null = null;
  if (
    paymentMethodRaw === "efectivo" &&
    input.amountReceived !== undefined &&
    input.amountReceived !== null
  ) {
    const parsedReceived = Number(input.amountReceived);
    if (!Number.isFinite(parsedReceived) || parsedReceived < 0) {
      return {
        ok: false,
        error: "El monto recibido en efectivo no es válido.",
      };
    }
    amountReceived = roundMoney(parsedReceived);
  }

  return {
    ok: true,
    data: {
      paymentMethod: paymentMethodRaw,
      amountReceived,
    },
  };
}

export function checkStockLimit(params: {
  productName: string;
  availableStock: number;
  currentQtyInCart: number;
  requestedDelta: number;
}): { ok: true; nextQty: number } | { ok: false; error: string; maxStock: number } {
  const { productName, availableStock, currentQtyInCart, requestedDelta } = params;
  const maxStock = Math.max(0, Math.floor(availableStock));

  if (maxStock <= 0) {
    return {
      ok: false,
      maxStock: 0,
      error: `Sin stock disponible para "${productName}".`,
    };
  }

  const normalizedDelta = Math.floor(requestedDelta);
  if (!Number.isFinite(normalizedDelta) || normalizedDelta <= 0) {
    return {
      ok: false,
      maxStock,
      error: "Ingresa una cantidad entera mayor a 0.",
    };
  }

  const nextQty = currentQtyInCart + normalizedDelta;
  if (nextQty > maxStock) {
    const remaining = Math.max(0, maxStock - currentQtyInCart);
    const detail =
      currentQtyInCart > 0
        ? ` Stock máximo disponible: ${maxStock} ${maxStock === 1 ? "unidad" : "unidades"} (ya tienes ${currentQtyInCart} en la venta; puedes agregar hasta ${remaining} más).`
        : ` Stock máximo disponible: ${maxStock} ${maxStock === 1 ? "unidad" : "unidades"}.`;
    return {
      ok: false,
      maxStock,
      error: `No puedes superar el stock disponible de "${productName}".${detail}`,
    };
  }

  return { ok: true, nextQty };
}

export function validateDirectCartQty(params: {
  productName: string;
  availableStock: number;
  requestedQty: number;
}):
  | { ok: true; nextQty: number }
  | { ok: false; error: string; cappedQty: number } {
  const { productName, availableStock, requestedQty } = params;
  const maxStock = Math.max(0, Math.floor(availableStock));

  if (!Number.isFinite(requestedQty)) {
    return {
      ok: false,
      cappedQty: Math.min(1, maxStock),
      error: "Ingresa una cantidad válida.",
    };
  }

  const floorQty = Math.floor(requestedQty);
  if (floorQty > maxStock) {
    return {
      ok: false,
      cappedQty: maxStock,
      error: `No puedes superar el stock disponible de "${productName}". Stock máximo disponible: ${maxStock} ${maxStock === 1 ? "unidad" : "unidades"}.`,
    };
  }

  return { ok: true, nextQty: Math.max(0, floorQty) };
}
