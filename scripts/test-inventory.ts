import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterCatalogProducts,
  validateProductInput,
} from "../src/lib/catalog";
import {
  DEFAULT_MIN_STOCK,
  getStockStatus,
  isCriticalStock,
  parseStockStatusFilter,
  sortByReplenishmentPriority,
  stockStatusLabel,
} from "../src/lib/stock";

describe("HU-03: Clasificación visual de Stock bajo y Agotado según umbral mínimo", () => {
  it("identifica Agotado cuando stock es 0 y Stock bajo cuando stock <= umbral mínimo", () => {
    assert.equal(getStockStatus(0, 5), "out");
    assert.equal(stockStatusLabel(getStockStatus(0, 5)), "Agotado");

    assert.equal(getStockStatus(5, 5), "low");
    assert.equal(stockStatusLabel(getStockStatus(5, 5)), "Stock bajo");

    assert.equal(getStockStatus(3, 10), "low");
    assert.equal(isCriticalStock(3, 10), true);

    assert.equal(getStockStatus(11, 10), "ok");
    assert.equal(stockStatusLabel(getStockStatus(11, 10)), "Disponible");
    assert.equal(isCriticalStock(11, 10), false);
  });

  it("valida el umbral mínimo (minStock) al registrar o editar productos", () => {
    const withDefault = validateProductInput({
      sku: "INV-001",
      name: "Aceite 1L",
      category: "Abarrotes",
      salePrice: "9500",
      stock: "12",
    });
    assert.equal(withDefault.ok, true);
    if (withDefault.ok) {
      assert.equal(withDefault.data.minStock, DEFAULT_MIN_STOCK);
    }

    const customThreshold = validateProductInput({
      sku: "INV-002",
      name: "Pan tajado",
      category: "Panadería",
      salePrice: "4800",
      stock: "8",
      minStock: "10",
    });
    assert.equal(customThreshold.ok, true);
    if (customThreshold.ok) {
      assert.equal(customThreshold.data.minStock, 10);
    }

    const negativeThreshold = validateProductInput({
      sku: "INV-003",
      name: "Sal 500g",
      category: "Abarrotes",
      salePrice: "1800",
      stock: "10",
      minStock: "-2",
    });
    assert.equal(negativeThreshold.ok, false);
    if (!negativeThreshold.ok) {
      assert.match(negativeThreshold.fieldErrors.minStock ?? "", /negativo/i);
    }

    const decimalThreshold = validateProductInput({
      sku: "INV-004",
      name: "Sal 500g",
      category: "Abarrotes",
      salePrice: "1800",
      stock: "10",
      minStock: "2.5",
    });
    assert.equal(decimalThreshold.ok, false);
    if (!decimalThreshold.ok) {
      assert.match(decimalThreshold.fieldErrors.minStock ?? "", /entero/i);
    }
  });
});

describe("HU-03: Filtro de inventario por estado de stock y reposición prioritaria", () => {
  const inventory = [
    {
      id: "1",
      sku: "LAC-001",
      name: "Leche entera 1L",
      category: "Lácteos",
      stock: 4,
      minStock: 6,
    },
    {
      id: "2",
      sku: "PAN-001",
      name: "Pan tajado",
      category: "Panadería",
      stock: 0,
      minStock: 5,
    },
    {
      id: "3",
      sku: "GRA-001",
      name: "Arroz 1kg",
      category: "Granos",
      stock: 40,
      minStock: 10,
    },
    {
      id: "4",
      sku: "BEB-001",
      name: "Agua 600ml",
      category: "Bebidas",
      stock: 2,
      minStock: 5,
    },
  ];

  it("al seleccionar 'Stock crítico/agotado' lista únicamente los artículos que requieren reposición prioritaria", () => {
    const critical = sortByReplenishmentPriority(
      filterCatalogProducts(inventory, { stockStatus: "critical" }),
    );

    assert.deepEqual(
      critical.map((item) => ({ sku: item.sku, stock: item.stock })),
      [
        { sku: "PAN-001", stock: 0 },
        { sku: "BEB-001", stock: 2 },
        { sku: "LAC-001", stock: 4 },
      ],
    );
  });

  it("filtra específicamente agotados, stock bajo y disponibles, y parsea filtros URL", () => {
    const outOnly = filterCatalogProducts(inventory, { stockStatus: "out" });
    assert.deepEqual(
      outOnly.map((i) => i.sku),
      ["PAN-001"],
    );

    const lowOnly = filterCatalogProducts(inventory, { stockStatus: "low" });
    assert.deepEqual(
      lowOnly.map((i) => i.sku),
      ["LAC-001", "BEB-001"],
    );

    const okOnly = filterCatalogProducts(inventory, { stockStatus: "ok" });
    assert.deepEqual(
      okOnly.map((i) => i.sku),
      ["GRA-001"],
    );

    assert.equal(parseStockStatusFilter("critical"), "critical");
    assert.equal(parseStockStatusFilter("invalido"), "all");
  });
});
