import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractCategories,
  filterCatalogProducts,
  normalizeCatalogText,
  validateProductInput,
} from "../src/lib/catalog";
import { canAccessCatalog } from "../src/lib/permissions";

describe("Permisos del módulo de catálogo", () => {
  it("permite acceso tanto a administrador como a cajero", () => {
    assert.equal(canAccessCatalog("admin"), true);
    assert.equal(canAccessCatalog("cajero"), true);
    assert.equal(canAccessCatalog(undefined), false);
  });
});

describe("Validación de registro y edición de productos", () => {
  it("acepta un producto válido con código, nombre, categoría, precio positivo y cantidad inicial", () => {
    const result = validateProductInput({
      sku: "  LAC-010  ",
      name: "  Leche deslactosada 1L ",
      category: " Lácteos ",
      salePrice: "4500",
      costPrice: "",
      stock: "25",
      expiresAt: "2027-01-15",
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.sku, "LAC-010");
      assert.equal(result.data.name, "Leche deslactosada 1L");
      assert.equal(result.data.category, "Lácteos");
      assert.equal(result.data.salePrice, "4500.00");
      assert.equal(result.data.costPrice, "0.00");
      assert.equal(result.data.stock, 25);
      assert.ok(result.data.expiresAt instanceof Date);
    }
  });

  it("bloquea campos obligatorios vacíos indicando los errores", () => {
    const result = validateProductInput({
      sku: "   ",
      name: "",
      category: "",
      salePrice: "",
      stock: "",
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.fieldErrors.sku);
      assert.ok(result.fieldErrors.name);
      assert.ok(result.fieldErrors.category);
      assert.ok(result.fieldErrors.salePrice);
      assert.ok(result.fieldErrors.stock);
      assert.match(result.error, /obligatorio/i);
    }
  });

  it("bloquea precio unitario negativo o igual a cero", () => {
    const negative = validateProductInput({
      sku: "BEB-100",
      name: "Jugo natural",
      category: "Bebidas",
      salePrice: "-1500",
      stock: "10",
    });

    assert.equal(negative.ok, false);
    if (!negative.ok) {
      assert.match(negative.fieldErrors.salePrice ?? "", /negativo/i);
    }

    const zero = validateProductInput({
      sku: "BEB-100",
      name: "Jugo natural",
      category: "Bebidas",
      salePrice: "0",
      stock: "10",
    });

    assert.equal(zero.ok, false);
    if (!zero.ok) {
      assert.match(zero.fieldErrors.salePrice ?? "", /mayor a 0/i);
    }
  });

  it("bloquea precio de costo negativo y stock negativo o decimal", () => {
    const negCost = validateProductInput({
      sku: "GRA-050",
      name: "Lenteja 500g",
      category: "Granos",
      salePrice: "3900",
      costPrice: "-200",
      stock: "12",
    });
    assert.equal(negCost.ok, false);
    if (!negCost.ok) {
      assert.match(negCost.fieldErrors.costPrice ?? "", /negativo/i);
    }

    const negStock = validateProductInput({
      sku: "GRA-050",
      name: "Lenteja 500g",
      category: "Granos",
      salePrice: "3900",
      stock: "-3",
    });
    assert.equal(negStock.ok, false);
    if (!negStock.ok) {
      assert.match(negStock.fieldErrors.stock ?? "", /negativo/i);
    }

    const decimalStock = validateProductInput({
      sku: "GRA-050",
      name: "Lenteja 500g",
      category: "Granos",
      salePrice: "3900",
      stock: "4.5",
    });
    assert.equal(decimalStock.ok, false);
    if (!decimalStock.ok) {
      assert.match(decimalStock.fieldErrors.stock ?? "", /entero/i);
    }
  });

  it("bloquea porcentajes de descuento o impuesto fuera de 0%–100%", () => {
    const negDiscount = validateProductInput({
      sku: "BEB-200",
      name: "Agua saborizada",
      category: "Bebidas",
      salePrice: "2500",
      discountRate: "-5",
      taxRate: "19",
      stock: "10",
    });
    assert.equal(negDiscount.ok, false);
    if (!negDiscount.ok) {
      assert.match(negDiscount.fieldErrors.discountRate ?? "", /negativo/i);
    }

    const highTax = validateProductInput({
      sku: "BEB-200",
      name: "Agua saborizada",
      category: "Bebidas",
      salePrice: "2500",
      discountRate: "10",
      taxRate: "120",
      stock: "10",
    });
    assert.equal(highTax.ok, false);
    if (!highTax.ok) {
      assert.match(highTax.fieldErrors.taxRate ?? "", /100%/i);
    }

    const validRates = validateProductInput({
      sku: "BEB-200",
      name: "Agua saborizada",
      category: "Bebidas",
      salePrice: "2500",
      discountRate: "10",
      taxRate: "19",
      stock: "10",
    });
    assert.equal(validRates.ok, true);
    if (validRates.ok) {
      assert.equal(validRates.data.discountRate, "10.00");
      assert.equal(validRates.data.taxRate, "19.00");
    }
  });

  it("normaliza códigos de forma insensible a mayúsculas/tildes para detectar duplicados", () => {
    assert.equal(
      normalizeCatalogText("  lac-001 "),
      normalizeCatalogText("LAC-001"),
    );
  });
});

describe("Búsqueda y filtrado del catálogo", () => {
  const sampleCatalog = [
    {
      id: "1",
      sku: "LAC-001",
      name: "Leche entera 1L",
      category: "Lácteos",
      stock: 40,
    },
    {
      id: "2",
      sku: "GRA-001",
      name: "Arroz Diana 1kg",
      category: "Granos",
      stock: 60,
    },
    {
      id: "3",
      sku: "BEB-001",
      name: "Agua 600ml",
      category: "Bebidas",
      stock: 80,
    },
    {
      id: "4",
      sku: "LAC-002",
      name: "Queso campesino 500g",
      category: "Lácteos",
      stock: 12,
    },
  ];

  it("filtra únicamente los productos coincidentes por nombre con su stock actual", () => {
    const matches = filterCatalogProducts(sampleCatalog, { query: "arroz" });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].sku, "GRA-001");
    assert.equal(matches[0].stock, 60);
  });

  it("filtra únicamente los productos coincidentes por código", () => {
    const matches = filterCatalogProducts(sampleCatalog, { query: "beb-001" });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].name, "Agua 600ml");
    assert.equal(matches[0].stock, 80);
  });

  it("filtra por categoría mediante búsqueda libre (sin importar tildes) y selector", () => {
    const byQuery = filterCatalogProducts(sampleCatalog, { query: "lacteos" });
    assert.deepEqual(
      byQuery.map((p) => ({ sku: p.sku, stock: p.stock })),
      [
        { sku: "LAC-001", stock: 40 },
        { sku: "LAC-002", stock: 12 },
      ],
    );

    const byCategory = filterCatalogProducts(sampleCatalog, {
      category: "Lácteos",
      query: "queso",
    });
    assert.equal(byCategory.length, 1);
    assert.equal(byCategory[0].sku, "LAC-002");
    assert.equal(byCategory[0].stock, 12);
  });

  it("extrae categorías únicas ordenadas alfabéticamente", () => {
    assert.deepEqual(extractCategories(sampleCatalog), [
      "Bebidas",
      "Granos",
      "Lácteos",
    ]);
  });
});
