const BOGOTA_TZ = "America/Bogota";

const MONTHS_ES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
] as const;

function getBogotaDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BOGOTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const hour24 = Number(get("hour")) % 24;
  const minute = get("minute");

  return { year, month, day, hour24, minute };
}

export function formatCOP(value: number | string) {
  const amount = typeof value === "string" ? Number(value) : value;
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? "-" : "";
  const formatted = Math.abs(safe)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}$ ${formatted}`;
}

export function formatDate(value: Date | string | null | undefined) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";

  const { year, month, day, hour24, minute } = getBogotaDateParts(date);
  const period = hour24 >= 12 ? "p. m." : "a. m.";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  return `${day}/${month}/${year}, ${hour12}:${minute} ${period}`;
}

export function formatDateOnly(value: Date | string | null | undefined) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";

  const { year, month, day } = getBogotaDateParts(date);
  const monthIndex = Number(month) - 1;
  const monthLabel = MONTHS_ES[monthIndex] ?? month;

  return `${Number(day)} ${monthLabel} ${year}`;
}

export function toNumber(value: string | number | null | undefined) {
  if (value == null) return 0;
  return typeof value === "number" ? value : Number(value);
}
