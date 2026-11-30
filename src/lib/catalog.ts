import {
  DEFAULT_MIN_STOCK,
  type StockStatusFilter,
  matchesStockStatusFilter,
} from "@/lib/stock";

export type CatalogProduct = {
  id: string;
  sku: string;
  name: string;
  category: string;
  costPrice: string;
  salePrice: string;
  discountRate: string;
  taxRate: string;
  stock: number;
  minStock: number;
  expiresAt: string | null;
  active: boolean;
  supplierIds?: string[];
  supplierNames?: string[];
};

export type StockMovementEntry = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  delta: number;
  reason: string;
  note: string | null;
  userName: string;
  createdAt: string;
};

export type ProductFieldName =
  | "sku"
  | "name"
  | "category"
  | "salePrice"
  | "costPrice"
  | "discountRate"
  | "taxRate"
  | "stock"
  | "minStock"
  | "expiresAt";

export type ProductFieldErrors = Partial<Record<ProductFieldName, string>>;

export type ProductValidationInput = {
  sku: string;
  name: string;
  category: string;
  salePrice: string;
  costPrice?: string;
  discountRate?: string;
  taxRate?: string;
  stock: string;
  minStock?: string;
  expiresAt?: string;
  active?: boolean;
};

export type ValidatedProductData = {
  sku: string;
  name: string;
  category: string;
  salePrice: string;
  costPrice: string;
  discountRate: string;
  taxRate: string;
  stock: number;
  minStock: number;
  expiresAt: Date | null;
  active: boolean;
};

export type ProductValidationResult =
  | {
      ok: true;
      data: ValidatedProductData;
    }
  | {
      ok: false;
      error: string;
      fieldErrors: ProductFieldErrors;
    };

export type ProductActionState = {
  ok: boolean;
  error?: string;
  fieldErrors?: ProductFieldErrors;
  message?: string;
  productId?: string;
};

export function parseDateInput(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDateMatch) {
    const year = Number(isoDateMatch[1]);
    const month = Number(isoDateMatch[2]);
    const day = Number(isoDateMatch[3]);
    const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return null;
    }
    return date;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function validateProductInput(
  input: ProductValidationInput,
): ProductValidationResult {
  const fieldErrors: ProductFieldErrors = {};

  const sku = input.sku.trim();
  const name = input.name.trim();
  const category = input.category.trim();
  const salePriceRaw = input.salePrice.trim();
  const costPriceRaw = (input.costPrice ?? "").trim();
  const discountRateRaw = (input.discountRate ?? "").trim();
  const taxRateRaw = (input.taxRate ?? "").trim();
  const stockRaw = input.stock.trim();
  const minStockRaw = (input.minStock ?? "").trim();
  const expiresRaw = (input.expiresAt ?? "").trim();

  if (!sku) {
    fieldErrors.sku = "El código es obligatorio.";
  }

  if (!name) {
    fieldErrors.name = "El nombre es obligatorio.";
  }

  if (!category) {
    fieldErrors.category = "La categoría es obligatoria.";
  }

  let salePriceNum = NaN;
  if (!salePriceRaw) {
    fieldErrors.salePrice = "El precio unitario es obligatorio.";
  } else {
    salePriceNum = Number(salePriceRaw);
    if (!Number.isFinite(salePriceNum)) {
      fieldErrors.salePrice = "Ingresa un precio unitario válido.";
    } else if (salePriceNum < 0) {
      fieldErrors.salePrice = "El precio unitario no puede ser negativo.";
    } else if (salePriceNum === 0) {
      fieldErrors.salePrice = "El precio unitario debe ser mayor a 0.";
    }
  }

  let costPriceNum = 0;
  if (costPriceRaw) {
    costPriceNum = Number(costPriceRaw);
    if (!Number.isFinite(costPriceNum)) {
      fieldErrors.costPrice = "Ingresa un precio de costo válido.";
    } else if (costPriceNum < 0) {
      fieldErrors.costPrice = "El precio de costo no puede ser negativo.";
    }
  }

  let discountRateNum = 0;
  if (discountRateRaw) {
    discountRateNum = Number(discountRateRaw);
    if (!Number.isFinite(discountRateNum)) {
      fieldErrors.discountRate = "Ingresa un porcentaje de descuento válido.";
    } else if (discountRateNum < 0) {
      fieldErrors.discountRate = "El descuento no puede ser negativo.";
    } else if (discountRateNum > 100) {
      fieldErrors.discountRate = "El descuento no puede superar el 100%.";
    }
  }

  let taxRateNum = 0;
  if (taxRateRaw) {
    taxRateNum = Number(taxRateRaw);
    if (!Number.isFinite(taxRateNum)) {
      fieldErrors.taxRate = "Ingresa un porcentaje de impuesto válido.";
    } else if (taxRateNum < 0) {
      fieldErrors.taxRate = "El impuesto no puede ser negativo.";
    } else if (taxRateNum > 100) {
      fieldErrors.taxRate = "El impuesto no puede superar el 100%.";
    }
  }

  let stockNum = NaN;
  if (!stockRaw) {
    fieldErrors.stock = "La cantidad de stock es obligatoria.";
  } else {
    stockNum = Number(stockRaw);
    if (!Number.isFinite(stockNum)) {
      fieldErrors.stock = "Ingresa una cantidad de stock válida.";
    } else if (stockNum < 0) {
      fieldErrors.stock = "El stock no puede ser negativo.";
    } else if (!Number.isInteger(stockNum)) {
      fieldErrors.stock = "El stock debe ser un número entero.";
    }
  }

  let minStockNum = DEFAULT_MIN_STOCK;
  if (minStockRaw) {
    minStockNum = Number(minStockRaw);
    if (!Number.isFinite(minStockNum)) {
      fieldErrors.minStock = "Ingresa un umbral mínimo válido.";
    } else if (minStockNum < 0) {
      fieldErrors.minStock = "El umbral mínimo no puede ser negativo.";
    } else if (!Number.isInteger(minStockNum)) {
      fieldErrors.minStock = "El umbral mínimo debe ser un número entero.";
    }
  }

  let expiresAt: Date | null = null;
  if (expiresRaw) {
    expiresAt = parseDateInput(expiresRaw);
    if (!expiresAt) {
      fieldErrors.expiresAt = "La fecha de vencimiento no es válida.";
    }
  }

  const messages = Object.values(fieldErrors).filter(Boolean) as string[];
  if (messages.length > 0) {
    return {
      ok: false,
      error:
        messages.length === 1
          ? messages[0]
          : `Revisa los campos obligatorios o inválidos: ${messages.join(" ")}`,
      fieldErrors,
    };
  }

  return {
    ok: true,
    data: {
      sku,
      name,
      category,
      salePrice: salePriceNum.toFixed(2),
      costPrice: costPriceNum.toFixed(2),
      discountRate: discountRateNum.toFixed(2),
      taxRate: taxRateNum.toFixed(2),
      stock: stockNum,
      minStock: minStockNum,
      expiresAt,
      active: input.active ?? true,
    },
  };
}

export function normalizeCatalogText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export type CatalogFilters = {
  query?: string;
  category?: string;
  stockStatus?: StockStatusFilter;
};

export function filterCatalogProducts<
  T extends {
    sku: string;
    name: string;
    category: string;
    stock?: number;
    minStock?: number;
  },
>(items: T[], filters: CatalogFilters): T[] {
  const normalizedCategory = normalizeCatalogText(filters.category ?? "");
  const normalizedQuery = normalizeCatalogText(filters.query ?? "");
  const stockStatus = filters.stockStatus ?? "all";

  return items.filter((item) => {
    if (
      normalizedCategory &&
      normalizedCategory !== "all" &&
      normalizeCatalogText(item.category) !== normalizedCategory
    ) {
      return false;
    }

    if (stockStatus !== "all") {
      if (
        !matchesStockStatusFilter(
          { stock: item.stock ?? 0, minStock: item.minStock },
          stockStatus,
        )
      ) {
        return false;
      }
    }

    if (!normalizedQuery) {
      return true;
    }

    return (
      normalizeCatalogText(item.name).includes(normalizedQuery) ||
      normalizeCatalogText(item.sku).includes(normalizedQuery) ||
      normalizeCatalogText(item.category).includes(normalizedQuery)
    );
  });
}

export function extractCategories(items: { category: string }[]): string[] {
  const seen = new Map<string, string>();
  for (const item of items) {
    const trimmed = item.category.trim();
    if (!trimmed) continue;
    const key = normalizeCatalogText(trimmed);
    if (!seen.has(key)) {
      seen.set(key, trimmed);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "es"));
}
