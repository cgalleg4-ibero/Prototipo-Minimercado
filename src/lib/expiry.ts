export type ExpiryStatus = "ok" | "warning" | "expired" | "none";

const MS_DAY = 24 * 60 * 60 * 1000;
const BOGOTA_TZ = "America/Bogota";

function toBogotaDayUtcMs(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BOGOTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value ?? "1970");
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1");
  const day = Number(parts.find((p) => p.type === "day")?.value ?? "1");

  return Date.UTC(year, month - 1, day);
}

export function getExpiryStatus(
  expiresAt: Date | string | null | undefined,
  warningDays = 7,
): ExpiryStatus {
  if (!expiresAt) return "none";
  const date = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  if (Number.isNaN(date.getTime())) return "none";

  const startOfToday = toBogotaDayUtcMs(new Date());
  const startOfExpiry = toBogotaDayUtcMs(date);
  const diffDays = Math.floor((startOfExpiry - startOfToday) / MS_DAY);
  if (diffDays < 0) return "expired";
  if (diffDays <= warningDays) return "warning";
  return "ok";
}

export function expiryLabel(status: ExpiryStatus) {
  switch (status) {
    case "expired":
      return "Vencido";
    case "warning":
      return "Por vencer";
    case "ok":
      return "Vigente";
    default:
      return "Sin fecha";
  }
}

export function expiryBadgeClass(status: ExpiryStatus) {
  switch (status) {
    case "expired":
      return "bg-red-100 text-red-800 border-red-300";
    case "warning":
      return "bg-amber-100 text-amber-900 border-amber-300";
    case "ok":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}
