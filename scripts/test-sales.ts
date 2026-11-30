import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateLineTotals,
  calculateSaleTotals,
  checkStockLimit,
  isValidPaymentMethod,
  paymentMethodLabel,
  validateDirectCartQty,
  validateSaleCheckoutMeta,
} from "../src/lib/sales-calc";

describe("HU-02: Cálculo automático con descuentos e impuestos parametrizados por producto", () => {
  it("recalcula subtotal y total al agregar productos sin descuento ni impuesto", () => {
    const totals = calculateSaleTotals([
      { unitPrice: 3800, qty: 2 },
      { unitPrice: 1500, qty: 3 },
    ]);

    assert.equal(totals.itemCount, 5);
    assert.equal(totals.subtotal, 12100);
    assert.equal(totals.discountAmount, 0);
    assert.equal(totals.taxAmount, 0);
    assert.equal(totals.total, 12100);
  });

  it("calcula descuento e IVA automáticamente por cada producto de la venta", () => {
    // Producto A: 2 x 5000 = 10000; desc 10% = 1000; base = 9000; IVA 19% = 1710; total = 10710
    // Producto B: 1 x 4000 = 4000; desc 0% = 0; base = 4000; IVA 5% = 200; total = 4200
    // Totales: subtotal = 14000; desc = 1000; IVA = 1910; total = 14910
    const lineA = calculateLineTotals({
      unitPrice: 5000,
      qty: 2,
      discountRate: 10,
      taxRate: 19,
    });
    assert.equal(lineA.discountAmount, 1000);
    assert.equal(lineA.taxAmount, 1710);
    assert.equal(lineA.total, 10710);

    const totals = calculateSaleTotals([
      { unitPrice: 5000, qty: 2, discountRate: 10, taxRate: 19 },
      { unitPrice: 4000, qty: 1, discountRate: 0, taxRate: 5 },
    ]);

    assert.equal(totals.subtotal, 14000);
    assert.equal(totals.discountAmount, 1000);
    assert.equal(totals.taxableBase, 13000);
    assert.equal(totals.taxAmount, 1910);
    assert.equal(totals.total, 14910);
  });

  it("respeta descuento 100% sin generar totales ni impuestos negativos", () => {
    const totals = calculateSaleTotals([
      { unitPrice: 4000, qty: 1, discountRate: 100, taxRate: 19 },
    ]);

    assert.equal(totals.subtotal, 4000);
    assert.equal(totals.discountAmount, 4000);
    assert.equal(totals.taxableBase, 0);
    assert.equal(totals.taxAmount, 0);
    assert.equal(totals.total, 0);
  });
});

describe("HU-02: Control de límite de stock disponible en caja", () => {
  it("permite agregar unidades dentro del stock disponible", () => {
    const check = checkStockLimit({
      productName: "Leche entera 1L",
      availableStock: 10,
      currentQtyInCart: 3,
      requestedDelta: 4,
    });

    assert.equal(check.ok, true);
    if (check.ok) {
      assert.equal(check.nextQty, 7);
    }
  });

  it("impide superar el stock disponible al agregar o aumentar y notifica el stock máximo", () => {
    const check = checkStockLimit({
      productName: "Leche entera 1L",
      availableStock: 10,
      currentQtyInCart: 8,
      requestedDelta: 5,
    });

    assert.equal(check.ok, false);
    if (!check.ok) {
      assert.equal(check.maxStock, 10);
      assert.match(check.error, /10/);
      assert.match(check.error, /stock máximo disponible/i);
    }
  });

  it("limita la edición directa de cantidad al stock máximo y notifica el error", () => {
    const check = validateDirectCartQty({
      productName: "Arroz Diana 1kg",
      availableStock: 15,
      requestedQty: 25,
    });

    assert.equal(check.ok, false);
    if (!check.ok) {
      assert.equal(check.cappedQty, 15);
      assert.match(check.error, /15/);
      assert.match(check.error, /stock máximo disponible/i);
    }
  });
});

describe("HU-02: Medios de pago y validación al confirmar venta", () => {
  it("acepta efectivo, tarjeta y transferencia y rechaza medios inválidos", () => {
    assert.equal(isValidPaymentMethod("efectivo"), true);
    assert.equal(isValidPaymentMethod("tarjeta"), true);
    assert.equal(isValidPaymentMethod("transferencia"), true);
    assert.equal(isValidPaymentMethod("cheque"), false);
    assert.equal(paymentMethodLabel("transferencia"), "Transferencia");
  });

  it("valida medio de pago y efectivo recibido antes de confirmar", () => {
    const valid = validateSaleCheckoutMeta({
      paymentMethod: "tarjeta",
    });
    assert.equal(valid.ok, true);

    const invalidMethod = validateSaleCheckoutMeta({
      paymentMethod: "cripto",
    });
    assert.equal(invalidMethod.ok, false);

    const invalidCash = validateSaleCheckoutMeta({
      paymentMethod: "efectivo",
      amountReceived: -100,
    });
    assert.equal(invalidCash.ok, false);
  });
});
