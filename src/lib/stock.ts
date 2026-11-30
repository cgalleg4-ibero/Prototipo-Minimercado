export const DEFAULT_MIN_STOCK = 5;

export type StockStatus = "out" | "low" | "ok";

export type StockStatusFilter = "all" | "critical" | "out" | "low" | "ok";

export function normalizeMinStock(minStock?: number | null): number {
  if (minStock == null || !Number.isFinite(minStock)) {
    return DEFAULT_MIN_STOCK;
  }
  return Math.max(0, Math.floor(minStock));
}

export function getStockStatus(
  stock: number,
  minStock: number = DEFAULT_MIN_STOCK,
): StockStatus {
  const safeStock = Number.isFinite(stock) ? Math.floor(stock) : 0;
  const threshold = normalizeMinStock(minStock);

  if (safeStock <= 0) return "out";
  if (safeStock <= threshold) return "low";
  return "ok";
}

export function isCriticalStock(
  stock: number,
  minStock: number = DEFAULT_MIN_STOCK,
): boolean {
  const status = getStockStatus(stock, minStock);
  return status === "out" || status === "low";
}

export function stockStatusLabel(status: StockStatus): string {
  switch (status) {
    case "out":
      return "Agotado";
    case "low":
      return "Stock bajo";
    default:
      return "Disponible";
  }
}

export function stockStatusBadgeClass(status: StockStatus): string {
  switch (status) {
    case "out":
      return "border-red-300 bg-red-100 text-red-900";
    case "low":
      return "border-amber-300 bg-amber-100 text-amber-900";
    default:
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
}

export function stockCardHighlightClass(status: StockStatus): string {
  switch (status) {
    case "out":
      return "border-red-300 border-l-4 border-l-red-600 bg-red-50/35";
    case "low":
      return "border-amber-300 border-l-4 border-l-amber-500 bg-amber-50/35";
    default:
      return "border-slate-200 bg-white";
  }
}

export function matchesStockStatusFilter(
  product: { stock: number; minStock?: number | null },
  filter?: StockStatusFilter,
): boolean {
  if (!filter || filter === "all") return true;

  const status = getStockStatus(product.stock, normalizeMinStock(product.minStock));
  switch (filter) {
    case "critical":
      return status === "out" || status === "low";
    case "out":
      return status === "out";
    case "low":
      return status === "low";
    case "ok":
      return status === "ok";
    default:
      return true;
  }
}

export function movementReasonLabel(reason: string): string {
  switch (reason) {
    case "entrada":
      return "Entrada (reposición)";
    case "venta":
      return "Venta";
    case "ajuste":
      return "Ajuste";
    case "merma":
      return "Merma";
    default:
      return reason;
  }
}

export function movementReasonBadgeClass(reason: string): string {
  switch (reason) {
    case "entrada":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "venta":
      return "border-sky-200 bg-sky-50 text-sky-800";
    case "merma":
      return "border-red-200 bg-red-50 text-red-800";
    default:
      return "border-slate-200 bg-slate-100 text-slate-700";
  }
}

export function parseStockStatusFilter(value?: string): StockStatusFilter {
  if (
    value === "critical" ||
    value === "out" ||
    value === "low" ||
    value === "ok"
  ) {
    return value;
  }
  return "all";
}

export function sortByReplenishmentPriority<
  T extends { stock: number; minStock?: number | null; name: string },
>(items: T[]): T[] {
  const rank: Record<StockStatus, number> = {
    out: 0,
    low: 1,
    ok: 2,
  };
  return [...items].sort((a, b) => {
    const statusA = getStockStatus(a.stock, normalizeMinStock(a.minStock));
    const statusB = getStockStatus(b.stock, normalizeMinStock(b.minStock));
    if (rank[statusA] !== rank[statusB]) {
      return rank[statusA] - rank[statusB];
    }
    if (a.stock !== b.stock) {
      return a.stock - b.stock;
    }
    return a.name.localeCompare(b.name, "es");
  });
}
