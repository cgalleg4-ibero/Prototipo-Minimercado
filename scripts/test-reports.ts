import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildEmptySalesMessage,
  buildPaymentBreakdown,
  rankTopProducts,
  resolveReportDateRange,
  shiftIsoDate,
} from "../src/lib/report-utils";

describe("HU-05: Selección y validación de fechas o rangos de reporte", () => {
  it("resuelve una fecha única (cierre diario) y un rango de fechas válido en zona horaria Colombia", () => {
    const singleDay = resolveReportDateRange("2026-11-29", "2026-11-29");
    assert.equal(singleDay.ok, true);
    assert.equal(singleDay.isSingleDay, true);
    assert.equal(singleDay.from, "2026-11-29");
    assert.equal(singleDay.to, "2026-11-29");
    assert.ok(singleDay.end.getTime() > singleDay.start.getTime());

    const onlyOneDate = resolveReportDateRange("2026-11-25", undefined);
    assert.equal(onlyOneDate.ok, true);
    assert.equal(onlyOneDate.isSingleDay, true);
    assert.equal(onlyOneDate.from, "2026-11-25");
    assert.equal(onlyOneDate.to, "2026-11-25");

    const range = resolveReportDateRange("2026-11-01", "2026-11-29");
    assert.equal(range.ok, true);
    assert.equal(range.isSingleDay, false);
    assert.equal(shiftIsoDate("2026-11-29", -1), "2026-11-28");
  });

  it("detecta rangos invertidos o fechas inválidas sin lanzar excepciones", () => {
    const inverted = resolveReportDateRange("2026-11-30", "2026-11-01");
    assert.equal(inverted.ok, false);
    assert.match(inverted.error ?? "", /no puede ser posterior/i);

    const invalidDate = resolveReportDateRange("2026-02-31", "2026-03-01");
    assert.equal(invalidDate.ok, false);
    assert.match(invalidDate.error ?? "", /formato de fecha no es válido/i);
  });
});

describe("HU-05: Desglose por medio de pago, productos más vendidos y periodo sin ventas", () => {
  it("calcula total vendido, número de transacciones y desglose porcentual por efectivo, tarjeta y transferencia", () => {
    const breakdown = buildPaymentBreakdown([
      { paymentMethod: "efectivo", transactions: 4, total: 50000 },
      { paymentMethod: "tarjeta", transactions: 2, total: 30000 },
      { paymentMethod: "transferencia", transactions: 1, total: 20000 },
    ]);

    assert.equal(breakdown.grandTotal, 100000);
    assert.equal(breakdown.totalTransactions, 7);
    assert.deepEqual(
      breakdown.methods.map((m) => ({
        method: m.method,
        transactions: m.transactions,
        total: m.total,
        percentage: m.percentage,
      })),
      [
        { method: "efectivo", transactions: 4, total: 50000, percentage: 50 },
        { method: "tarjeta", transactions: 2, total: 30000, percentage: 30 },
        {
          method: "transferencia",
          transactions: 1,
          total: 20000,
          percentage: 20,
        },
      ],
    );
  });

  it("ordena productos más vendidos tanto por rotación (unidades) como por monto de venta", () => {
    const metrics = [
      {
        productId: "p1",
        sku: "BEB-001",
        productName: "Agua 600ml",
        category: "Bebidas",
        unitsSold: 30,
        revenue: 45000,
        transactionsCount: 10,
      },
      {
        productId: "p2",
        sku: "CAF-001",
        productName: "Café molido 250g",
        category: "Abarrotes",
        unitsSold: 8,
        revenue: 87200,
        transactionsCount: 6,
      },
      {
        productId: "p3",
        sku: "LAC-001",
        productName: "Leche entera 1L",
        category: "Lácteos",
        unitsSold: 15,
        revenue: 57000,
        transactionsCount: 9,
      },
    ];

    const byUnits = rankTopProducts(metrics, "units");
    assert.deepEqual(
      byUnits.map((i) => i.sku),
      ["BEB-001", "LAC-001", "CAF-001"],
    );

    const byRevenue = rankTopProducts(metrics, "revenue");
    assert.deepEqual(
      byRevenue.map((i) => i.sku),
      ["CAF-001", "LAC-001", "BEB-001"],
    );
  });

  it("maneja fechas sin ventas sin errores (porcentajes en 0 y mensaje informativo)", () => {
    const emptyBreakdown = buildPaymentBreakdown([]);
    assert.equal(emptyBreakdown.grandTotal, 0);
    assert.equal(emptyBreakdown.totalTransactions, 0);
    assert.equal(emptyBreakdown.methods.length, 3);
    assert.ok(emptyBreakdown.methods.every((m) => m.percentage === 0));

    const singleMsg = buildEmptySalesMessage("2026-11-29", "2026-11-29");
    assert.match(singleMsg, /no hay movimientos/i);
    assert.match(singleMsg, /2026-11-29/);

    const rangeMsg = buildEmptySalesMessage("2026-11-01", "2026-11-05");
    assert.match(rangeMsg, /no hay movimientos/i);
    assert.match(rangeMsg, /2026-11-01/);
    assert.match(rangeMsg, /2026-11-05/);
  });
});
