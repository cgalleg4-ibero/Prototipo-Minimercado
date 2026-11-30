import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type SupplierRecord,
  filterSuppliers,
  normalizeTaxId,
  validateSupplierInput,
  validateSupplyOrderInput,
} from "../src/lib/suppliers";

describe("HU-04: Validación de registro y edición de proveedores", () => {
  it("acepta un proveedor válido con nombre, NIT, teléfono y productos suministrados", () => {
    const result = validateSupplierInput({
      name: "  Distribuidora Lácteos del Valle S.A.S. ",
      taxId: " 900123456-7 ",
      phone: " +57 300 456 7890 ",
      email: "pedidos@lacteosvalle.co",
      contactPerson: "Carlos Mendoza",
      address: "Cra 15 #24-30",
      productIds: ["prod-1", "prod-2", "prod-1"],
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.name, "Distribuidora Lácteos del Valle S.A.S.");
      assert.equal(result.data.taxId, "900123456-7");
      assert.equal(result.data.phone, "+57 300 456 7890");
      assert.deepEqual(result.data.productIds, ["prod-1", "prod-2"]);
    }
  });

  it("bloquea el guardado si faltan datos obligatorios (nombre, NIT, teléfono o productos)", () => {
    const result = validateSupplierInput({
      name: "   ",
      taxId: "",
      phone: "",
      productIds: [],
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.fieldErrors.name);
      assert.ok(result.fieldErrors.taxId);
      assert.ok(result.fieldErrors.phone);
      assert.ok(result.fieldErrors.productIds);
    }
  });

  it("bloquea formatos inválidos de NIT, teléfono o correo electrónico", () => {
    const result = validateSupplierInput({
      name: "Comercializadora Norte",
      taxId: "ABC-1",
      phone: "tel-123",
      email: "correo-invalido",
      productIds: ["prod-1"],
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.fieldErrors.taxId ?? "", /formato inválido/i);
      assert.match(result.fieldErrors.phone ?? "", /formato válido/i);
      assert.match(result.fieldErrors.email ?? "", /correo electrónico válido/i);
    }
  });

  it("normaliza NIT/identificación para evitar duplicados con distintos separadores", () => {
    assert.equal(normalizeTaxId("900.123.456-7"), normalizeTaxId("9001234567"));
  });
});

describe("HU-04: Consulta de ficha, búsqueda y órdenes de abastecimiento", () => {
  const sampleSuppliers: SupplierRecord[] = [
    {
      id: "sup-1",
      name: "Lácteos del Valle",
      taxId: "900123456-7",
      phone: "300 111 2233",
      email: "ventas@lacteos.co",
      address: "Calle 10 #5-20",
      contactPerson: "Ana Ruiz",
      notes: null,
      active: true,
      createdAt: new Date().toISOString(),
      products: [
        {
          id: "p1",
          sku: "LAC-001",
          name: "Leche entera 1L",
          category: "Lácteos",
          costPrice: "2800",
          stock: 4,
          minStock: 6,
          active: true,
        },
      ],
    },
    {
      id: "sup-2",
      name: "Granos de Colombia",
      taxId: "800555444-1",
      phone: "310 999 8877",
      email: null,
      address: null,
      contactPerson: "Luis Torres",
      notes: null,
      active: true,
      createdAt: new Date().toISOString(),
      products: [
        {
          id: "p2",
          sku: "GRA-001",
          name: "Arroz Diana 1kg",
          category: "Granos",
          costPrice: "3200",
          stock: 50,
          minStock: 10,
          active: true,
        },
      ],
    },
  ];

  it("permite consultar proveedores por nombre, NIT o producto suministrado", () => {
    assert.equal(filterSuppliers(sampleSuppliers, "lacteos").length, 1);
    assert.equal(filterSuppliers(sampleSuppliers, "800555444").length, 1);
    const byProduct = filterSuppliers(sampleSuppliers, "arroz");
    assert.equal(byProduct.length, 1);
    assert.equal(byProduct[0].id, "sup-2");
  });

  it("valida las órdenes de abastecimiento antes de crearlas", () => {
    const valid = validateSupplyOrderInput({
      supplierId: "sup-1",
      items: [{ productId: "p1", qty: 20, unitCost: 2800 }],
    });
    assert.equal(valid.ok, true);

    const empty = validateSupplyOrderInput({
      supplierId: "sup-1",
      items: [],
    });
    assert.equal(empty.ok, false);

    const badQty = validateSupplyOrderInput({
      supplierId: "sup-1",
      items: [{ productId: "p1", qty: 0, unitCost: 2800 }],
    });
    assert.equal(badQty.ok, false);
  });
});
