import { normalizeCatalogText } from "@/lib/catalog";

export type SupplierOption = {
  id: string;
  name: string;
  taxId: string;
  phone: string;
  active: boolean;
};

export type SupplierLinkedProduct = {
  id: string;
  sku: string;
  name: string;
  category: string;
  costPrice: string;
  stock: number;
  minStock: number;
  active: boolean;
};

export type SupplierRecord = {
  id: string;
  name: string;
  taxId: string;
  phone: string;
  email: string | null;
  address: string | null;
  contactPerson: string | null;
  notes: string | null;
  active: boolean;
  createdAt: string;
  products: SupplierLinkedProduct[];
};

export type SupplyOrderItemRecord = {
  id: string;
  productId: string;
  sku: string;
  productName: string;
  qty: number;
  unitCost: string;
};

export type SupplyOrderRecord = {
  id: string;
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  status: string;
  notes: string | null;
  userName: string;
  createdAt: string;
  receivedAt: string | null;
  items: SupplyOrderItemRecord[];
};

export type SupplierFieldName =
  | "name"
  | "taxId"
  | "phone"
  | "email"
  | "address"
  | "contactPerson"
  | "notes"
  | "productIds";

export type SupplierFieldErrors = Partial<Record<SupplierFieldName, string>>;

export type SupplierValidationInput = {
  name: string;
  taxId: string;
  phone: string;
  email?: string;
  address?: string;
  contactPerson?: string;
  notes?: string;
  productIds: string[];
  active?: boolean;
};

export type ValidatedSupplierData = {
  name: string;
  taxId: string;
  phone: string;
  email: string | null;
  address: string | null;
  contactPerson: string | null;
  notes: string | null;
  productIds: string[];
  active: boolean;
};

export type SupplierValidationResult =
  | { ok: true; data: ValidatedSupplierData }
  | { ok: false; error: string; fieldErrors: SupplierFieldErrors };

export type SupplierActionState = {
  ok: boolean;
  error?: string;
  fieldErrors?: SupplierFieldErrors;
  message?: string;
  supplierId?: string;
  orderId?: string;
};

export function normalizeTaxId(value: string): string {
  return value.replace(/[\s.-]/g, "").toLowerCase().trim();
}

export function validateSupplierInput(
  input: SupplierValidationInput,
): SupplierValidationResult {
  const fieldErrors: SupplierFieldErrors = {};

  const name = input.name.trim();
  const taxId = input.taxId.trim();
  const phone = input.phone.trim();
  const emailRaw = (input.email ?? "").trim();
  const addressRaw = (input.address ?? "").trim();
  const contactPersonRaw = (input.contactPerson ?? "").trim();
  const notesRaw = (input.notes ?? "").trim();
  const productIds = Array.from(
    new Set(
      (input.productIds ?? [])
        .map((id) => String(id).trim())
        .filter(Boolean),
    ),
  );

  if (!name) {
    fieldErrors.name = "El nombre o razón social es obligatorio.";
  } else if (name.length < 2) {
    fieldErrors.name =
      "El nombre o razón social debe tener al menos 2 caracteres.";
  }

  if (!taxId) {
    fieldErrors.taxId = "El NIT o identificación es obligatorio.";
  } else {
    const validChars = /^[A-Za-z0-9.-]{5,20}$/.test(taxId);
    const digitCount = (taxId.match(/\d/g) ?? []).length;
    if (!validChars || digitCount < 5) {
      fieldErrors.taxId =
        "El NIT o identificación tiene un formato inválido (usa entre 5 y 20 caracteres con al menos 5 dígitos, ej. 900123456-7).";
    }
  }

  if (!phone) {
    fieldErrors.phone = "El teléfono de contacto es obligatorio.";
  } else {
    const validChars = /^[+\d\s()-]{7,20}$/.test(phone);
    const digitCount = (phone.match(/\d/g) ?? []).length;
    if (!validChars || digitCount < 7 || digitCount > 15) {
      fieldErrors.phone =
        "Ingresa un teléfono con formato válido (entre 7 y 15 dígitos, ej. 300 123 4567).";
    }
  }

  if (emailRaw) {
    const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw);
    if (!validEmail) {
      fieldErrors.email = "Ingresa un correo electrónico válido.";
    }
  }

  if (productIds.length === 0) {
    fieldErrors.productIds =
      "Selecciona al menos un producto suministrado por este proveedor.";
  }

  const messages = Object.values(fieldErrors).filter(Boolean) as string[];
  if (messages.length > 0) {
    return {
      ok: false,
      error:
        messages.length === 1
          ? messages[0]
          : `Corrige los siguientes errores: ${messages.join(" ")}`,
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      name,
      taxId,
      phone,
      email: emailRaw || null,
      address: addressRaw || null,
      contactPerson: contactPersonRaw || null,
      notes: notesRaw || null,
      productIds,
      active: input.active ?? true,
    },
  };
}

export function filterSuppliers(
  list: SupplierRecord[],
  query: string,
): SupplierRecord[] {
  const q = normalizeCatalogText(query);
  if (!q) return list;

  return list.filter((supplier) => {
    if (
      normalizeCatalogText(supplier.name).includes(q) ||
      normalizeCatalogText(supplier.taxId).includes(q) ||
      normalizeCatalogText(supplier.phone).includes(q) ||
      normalizeCatalogText(supplier.contactPerson ?? "").includes(q) ||
      normalizeCatalogText(supplier.email ?? "").includes(q)
    ) {
      return true;
    }

    return supplier.products.some(
      (product) =>
        normalizeCatalogText(product.name).includes(q) ||
        normalizeCatalogText(product.sku).includes(q) ||
        normalizeCatalogText(product.category).includes(q),
    );
  });
}

export type SupplyOrderLineInput = {
  productId: string;
  qty: number;
  unitCost?: number;
};

export function validateSupplyOrderInput(input: {
  supplierId: string;
  items: SupplyOrderLineInput[];
}):
  | {
      ok: true;
      data: {
        supplierId: string;
        items: { productId: string; qty: number; unitCost: number }[];
      };
    }
  | { ok: false; error: string } {
  const supplierId = String(input.supplierId ?? "").trim();
  if (!supplierId) {
    return { ok: false, error: "Selecciona un proveedor para la orden." };
  }

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length === 0) {
    return {
      ok: false,
      error: "Agrega al menos un producto a la orden de abastecimiento.",
    };
  }

  const merged = new Map<string, { qty: number; unitCost: number }>();
  for (const item of rawItems) {
    const productId = String(item.productId ?? "").trim();
    const qty = Number(item.qty);
    const unitCost = Number(item.unitCost ?? 0);

    if (!productId) {
      return { ok: false, error: "Todos los ítems deben tener un producto válido." };
    }
    if (!Number.isFinite(qty) || !Number.isInteger(qty) || qty <= 0) {
      return {
        ok: false,
        error: "Todas las cantidades solicitadas deben ser enteros mayores a 0.",
      };
    }
    if (!Number.isFinite(unitCost) || unitCost < 0) {
      return {
        ok: false,
        error: "El costo unitario no puede ser negativo.",
      };
    }

    const prev = merged.get(productId);
    merged.set(productId, {
      qty: (prev?.qty ?? 0) + qty,
      unitCost,
    });
  }

  return {
    ok: true,
    data: {
      supplierId,
      items: Array.from(merged.entries()).map(([productId, value]) => ({
        productId,
        qty: value.qty,
        unitCost: value.unitCost,
      })),
    },
  };
}

export function supplyOrderStatusLabel(status: string): string {
  switch (status) {
    case "pendiente":
      return "Pendiente";
    case "recibida":
      return "Recibida";
    case "cancelada":
      return "Cancelada";
    default:
      return status;
  }
}

export function supplyOrderStatusBadgeClass(status: string): string {
  switch (status) {
    case "pendiente":
      return "border-amber-300 bg-amber-50 text-amber-900";
    case "recibida":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "cancelada":
      return "border-slate-300 bg-slate-100 text-slate-600";
    default:
      return "border-slate-200 bg-slate-50 text-slate-700";
  }
}
