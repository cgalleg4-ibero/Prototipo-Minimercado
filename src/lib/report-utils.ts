import {
  PAYMENT_METHODS,
  paymentMethodLabel,
  roundMoney,
} from "@/lib/sales-calc";

const BOGOTA_TZ = "America/Bogota";

export type ReportDateResolution = {
  ok: boolean;
  error?: string;
  from: string;
  to: string;
  isSingleDay: boolean;
  start: Date;
  end: Date;
};

export type PaymentMethodBreakdownItem = {
  method: string;
  label: string;
  transactions: number;
  total: number;
  percentage: number;
};

export type PaymentBreakdownResult = {
  methods: PaymentMethodBreakdownItem[];
  totalTransactions: number;
  grandTotal: number;
};

export type TopProductMetric = {
  productId: string;
  sku: string;
  productName: string;
  category: string;
  unitsSold: number;
  revenue: number;
  transactionsCount: number;
};

export type TopProductsSort = "units" | "revenue";

export function isValidIsoDate(value?: string): value is string {
  if (!value) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function getBogotaTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BOGOTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getBogotaMonthStartIso(now: Date = new Date()): string {
  const today = getBogotaTodayIso(now);
  return `${today.slice(0, 8)}01`;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function resolveReportDateRange(
  rawFrom?: string,
  rawTo?: string,
  now: Date = new Date(),
): ReportDateResolution {
  const defaultFrom = getBogotaMonthStartIso(now);
  const defaultTo = getBogotaTodayIso(now);

  const trimmedFrom = rawFrom?.trim() || "";
  const trimmedTo = rawTo?.trim() || "";

  // Si solo se indica una fecha, se interpreta como reporte diario de esa fecha
  const candidateFrom = trimmedFrom || trimmedTo || defaultFrom;
  const candidateTo = trimmedTo || trimmedFrom || defaultTo;

  if (!isValidIsoDate(candidateFrom) || !isValidIsoDate(candidateTo)) {
    const start = new Date(`${defaultTo}T00:00:00.000-05:00`);
    const end = new Date(`${defaultTo}T23:59:59.999-05:00`);
    return {
      ok: false,
      error:
        "El formato de fecha no es válido. Selecciona una fecha o rango válido (AAAA-MM-DD).",
      from: defaultTo,
      to: defaultTo,
      isSingleDay: true,
      start,
      end,
    };
  }

  if (candidateFrom > candidateTo) {
    const start = new Date(`${candidateTo}T00:00:00.000-05:00`);
    const end = new Date(`${candidateFrom}T23:59:59.999-05:00`);
    return {
      ok: false,
      error:
        "El rango de fechas no es válido: la fecha inicial no puede ser posterior a la fecha final.",
      from: candidateFrom,
      to: candidateTo,
      isSingleDay: false,
      start,
      end,
    };
  }

  return {
    ok: true,
    from: candidateFrom,
    to: candidateTo,
    isSingleDay: candidateFrom === candidateTo,
    start: new Date(`${candidateFrom}T00:00:00.000-05:00`),
    end: new Date(`${candidateTo}T23:59:59.999-05:00`),
  };
}

export function buildPaymentBreakdown(
  rows: { paymentMethod: string; transactions: number; total: number }[],
): PaymentBreakdownResult {
  const byMethod = new Map<string, { transactions: number; total: number }>();

  for (const method of PAYMENT_METHODS) {
    byMethod.set(method, { transactions: 0, total: 0 });
  }

  for (const row of rows) {
    const key = String(row.paymentMethod || "efectivo").toLowerCase();
    const current = byMethod.get(key) ?? { transactions: 0, total: 0 };
    byMethod.set(key, {
      transactions: current.transactions + Math.max(0, Number(row.transactions) || 0),
      total: roundMoney(current.total + (Number(row.total) || 0)),
    });
  }

  let totalTransactions = 0;
  let grandTotal = 0;
  for (const entry of byMethod.values()) {
    totalTransactions += entry.transactions;
    grandTotal += entry.total;
  }
  grandTotal = roundMoney(grandTotal);

  const methods: PaymentMethodBreakdownItem[] = Array.from(
    byMethod.entries(),
  ).map(([method, data]) => ({
    method,
    label: paymentMethodLabel(method),
    transactions: data.transactions,
    total: data.total,
    percentage:
      grandTotal > 0 ? roundMoney((data.total / grandTotal) * 100) : 0,
  }));

  return {
    methods,
    totalTransactions,
    grandTotal,
  };
}

export function rankTopProducts(
  items: TopProductMetric[],
  sortBy: TopProductsSort = "units",
  limit = 10,
): TopProductMetric[] {
  const sorted = [...items].sort((a, b) => {
    if (sortBy === "revenue") {
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
    } else {
      if (b.unitsSold !== a.unitsSold) return b.unitsSold - a.unitsSold;
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
    }
    return a.productName.localeCompare(b.productName, "es");
  });

  return sorted.slice(0, Math.max(1, limit));
}

export function buildEmptySalesMessage(from: string, to: string): string {
  if (from === to) {
    return `No hay movimientos de ventas registrados para la fecha ${from}.`;
  }
  return `No hay movimientos de ventas registrados en el periodo del ${from} al ${to}.`;
}
