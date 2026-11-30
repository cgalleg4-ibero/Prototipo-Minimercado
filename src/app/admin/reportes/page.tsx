import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/lib/db";
import { products } from "@/lib/db/schema";
import {
  expiryBadgeClass,
  expiryLabel,
  getExpiryStatus,
} from "@/lib/expiry";
import { formatCOP, formatDate, formatDateOnly } from "@/lib/format";
import {
  type TopProductsSort,
  buildEmptySalesMessage,
  buildPaymentBreakdown,
  getBogotaMonthStartIso,
  getBogotaTodayIso,
  resolveReportDateRange,
  shiftIsoDate,
} from "@/lib/report-utils";
import {
  getMovementsInRange,
  getPaymentMethodBreakdown,
  getReportSummary,
  getSalesInRange,
  getTopProductsInRange,
} from "@/lib/reports";
import { paymentMethodLabel } from "@/lib/sales-calc";
import {
  getStockStatus,
  movementReasonLabel,
  stockStatusBadgeClass,
  stockStatusLabel,
} from "@/lib/stock";

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; sort?: string }>;
}) {
  const params = await searchParams;
  const todayIso = getBogotaTodayIso();
  const yesterdayIso = shiftIsoDate(todayIso, -1);
  const last7Iso = shiftIsoDate(todayIso, -6);
  const monthStartIso = getBogotaMonthStartIso();

  const sortBy: TopProductsSort =
    params.sort === "revenue" ? "revenue" : "units";

  const dateRange = resolveReportDateRange(params.from, params.to);
  const { from, to } = dateRange;

  const [summary, paymentBreakdown, topProducts, salesRows, movements, stock] =
    dateRange.ok
      ? await Promise.all([
          getReportSummary(from, to),
          getPaymentMethodBreakdown(from, to),
          getTopProductsInRange(from, to, sortBy, 10),
          getSalesInRange(from, to),
          getMovementsInRange(from, to),
          db
            .select()
            .from(products)
            .where(eq(products.active, true))
            .orderBy(asc(products.name)),
        ])
      : [
          {
            start: dateRange.start,
            end: dateRange.end,
            ingresos: 0,
            subtotal: 0,
            descuentos: 0,
            impuestos: 0,
            cogs: 0,
            egresos: 0,
            gananciaBruta: 0,
            gananciaNeta: 0,
            ventasCount: 0,
            ticketPromedio: 0,
          },
          buildPaymentBreakdown([]),
          [],
          [],
          [],
          await db
            .select()
            .from(products)
            .where(eq(products.active, true))
            .orderBy(asc(products.name)),
        ];

  const hasSales = dateRange.ok && summary.ventasCount > 0;
  const emptySalesMessage = buildEmptySalesMessage(from, to);

  const salesCsv = [
    "recibo,fecha,cajero,medio_pago,subtotal,descuento,impuesto,total,costo,ganancia",
    ...salesRows.map((s) =>
      [
        s.receiptNumber,
        s.createdAt.toISOString(),
        s.userName,
        paymentMethodLabel(s.paymentMethod),
        s.subtotal,
        s.discountAmount,
        s.taxAmount,
        s.total,
        s.costTotal,
        Number(s.total) - Number(s.costTotal),
      ].join(","),
    ),
  ].join("\n");

  const gainsCsv = [
    "desde,hasta,ingresos,transacciones,cogs,egresos,ganancia_bruta,ganancia_neta",
    [
      from,
      to,
      summary.ingresos,
      summary.ventasCount,
      summary.cogs,
      summary.egresos,
      summary.gananciaBruta,
      summary.gananciaNeta,
    ].join(","),
  ].join("\n");

  const presets = [
    { label: "Hoy (cierre diario)", from: todayIso, to: todayIso },
    { label: "Ayer", from: yesterdayIso, to: yesterdayIso },
    { label: "Últimos 7 días", from: last7Iso, to: todayIso },
    { label: "Este mes", from: monthStartIso, to: todayIso },
  ];

  return (
    <div className="space-y-6 sm:space-y-8">
      <header>
        <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
          Reporte diario de ventas y caja
        </h1>
        <p className="mt-1 text-sm text-slate-600 sm:text-base">
          Consulta ingresos por fecha o rango, valida el cierre de caja por
          medio de pago y revisa los productos con mayor rotación o monto de
          venta.
        </p>
      </header>

      {/* Filtros de fecha y accesos rápidos */}
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Periodos rápidos:
          </span>
          {presets.map((preset) => {
            const active =
              dateRange.ok && from === preset.from && to === preset.to;
            return (
              <Link
                key={preset.label}
                href={`/admin/reportes?from=${preset.from}&to=${preset.to}&sort=${sortBy}`}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {preset.label}
              </Link>
            );
          })}
        </div>

        <form className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <input type="hidden" name="sort" value={sortBy} />
          <label className="text-xs font-semibold text-slate-700">
            Fecha desde
            <input
              type="date"
              name="from"
              defaultValue={from}
              className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Fecha hasta
            <input
              type="date"
              name="to"
              defaultValue={to}
              className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800"
          >
            Consultar reporte
          </button>
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(salesCsv)}`}
            download={`ventas-${from}-${to}.csv`}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-center text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Exportar ventas CSV
          </a>
          <a
            href={`data:text/csv;charset=utf-8,${encodeURIComponent(gainsCsv)}`}
            download={`ganancias-${from}-${to}.csv`}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-center text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Exportar ganancias CSV
          </a>
        </form>

        <p className="text-xs text-slate-500">
          {dateRange.isSingleDay
            ? `Mostrando reporte diario del ${from}`
            : `Mostrando reporte del periodo ${from} al ${to}`}
        </p>
      </section>

      {!dateRange.ok ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800"
        >
          <strong className="font-semibold">Rango inválido: </strong>
          {dateRange.error}
        </div>
      ) : null}

      {dateRange.ok && !hasSales ? (
        <div
          role="status"
          className="rounded-2xl border border-amber-200 bg-amber-50/80 px-5 py-4 text-sm text-amber-950"
        >
          <p className="font-semibold">{emptySalesMessage}</p>
          <p className="mt-1 text-xs text-amber-900/80">
            No se encontraron transacciones de venta en el periodo consultado.
            Puedes elegir otra fecha o ampliar el rango para revisar cierres
            anteriores.
          </p>
        </div>
      ) : null}

      {/* KPIs principales de ventas y caja */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi
          label="Total vendido"
          value={formatCOP(summary.ingresos)}
          sub={
            summary.descuentos > 0 || summary.impuestos > 0
              ? `Desc. −${formatCOP(summary.descuentos)} · IVA +${formatCOP(summary.impuestos)}`
              : undefined
          }
          highlight
        />
        <Kpi
          label="Transacciones"
          value={String(summary.ventasCount)}
          sub={
            summary.ventasCount > 0
              ? `Ticket prom. ${formatCOP(summary.ticketPromedio)}`
              : "Sin ventas"
          }
        />
        <Kpi
          label="Egresos"
          value={formatCOP(summary.egresos)}
          sub={`COGS ${formatCOP(summary.cogs)}`}
        />
        <Kpi label="Ganancia bruta" value={formatCOP(summary.gananciaBruta)} />
        <Kpi label="Ganancia neta" value={formatCOP(summary.gananciaNeta)} />
      </section>

      {/* Desglose por medio de pago (cierre de caja) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Desglose por medio de pago (cierre de caja)
            </h2>
            <p className="text-xs text-slate-500">
              Totales recaudados y cantidad de transacciones por cada medio de
              pago en el periodo consultado.
            </p>
          </div>
          <p className="text-xs font-semibold text-slate-700">
            Total recaudado:{" "}
            <span className="text-emerald-800">
              {formatCOP(paymentBreakdown.grandTotal)}
            </span>{" "}
            ({paymentBreakdown.totalTransactions}{" "}
            {paymentBreakdown.totalTransactions === 1
              ? "transacción"
              : "transacciones"}
            )
          </p>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {paymentBreakdown.methods.map((item) => (
            <div
              key={item.method}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900">
                  {item.label}
                </p>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                  {item.percentage}%
                </span>
              </div>
              <p className="mt-2 text-xl font-bold tabular-nums text-emerald-800">
                {formatCOP(item.total)}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                {item.transactions}{" "}
                {item.transactions === 1 ? "transacción" : "transacciones"}
              </p>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-emerald-600"
                  style={{ width: `${Math.min(100, item.percentage)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Productos más vendidos del periodo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Productos más vendidos del periodo
            </h2>
            <p className="text-xs text-slate-500">
              Artículos con mayor rotación (unidades) o mayor monto de venta en
              el rango seleccionado.
            </p>
          </div>
          <div className="inline-flex overflow-hidden rounded-lg border border-slate-300 bg-white text-xs font-semibold">
            <Link
              href={`/admin/reportes?from=${from}&to=${to}&sort=units`}
              className={`px-3 py-1.5 transition ${
                sortBy === "units"
                  ? "bg-emerald-700 text-white"
                  : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              Por rotación (unidades)
            </Link>
            <Link
              href={`/admin/reportes?from=${from}&to=${to}&sort=revenue`}
              className={`px-3 py-1.5 transition ${
                sortBy === "revenue"
                  ? "bg-emerald-700 text-white"
                  : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              Por monto vendido ($)
            </Link>
          </div>
        </div>

        {!topProducts.length ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            No hay productos vendidos registrados en el periodo consultado.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Producto</th>
                  <th className="px-3 py-2.5">Categoría</th>
                  <th className="px-3 py-2.5 text-right">Unidades vendidas</th>
                  <th className="px-3 py-2.5 text-right">Transacciones</th>
                  <th className="px-3 py-2.5 text-right">Monto vendido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topProducts.map((item, idx) => (
                  <tr key={item.productId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                          idx === 0
                            ? "bg-emerald-700 text-white"
                            : idx < 3
                              ? "bg-emerald-100 text-emerald-900"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {idx + 1}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-900">
                        {item.productName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {item.sku}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {item.category}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      {item.unitsSold}{" "}
                      {item.unitsSold === 1 ? "unidad" : "unidades"}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">
                      {item.transactionsCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-emerald-800">
                      {formatCOP(item.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Detalle de ventas del periodo */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">
            Ventas del periodo
          </h2>
          <p className="text-xs text-slate-500">
            {salesRows.length}{" "}
            {salesRows.length === 1 ? "comprobante" : "comprobantes"}
          </p>
        </div>

        {!salesRows.length ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            {emptySalesMessage}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Recibo</th>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Cajero</th>
                  <th className="px-3 py-2.5">Medio de pago</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-3 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesRows.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold text-slate-800">
                      {sale.receiptNumber}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {formatDate(sale.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 text-slate-800">
                      {sale.userName}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {paymentMethodLabel(sale.paymentMethod)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      {formatCOP(sale.total)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        href={`/pos/recibo/${sale.id}`}
                        className="text-xs font-semibold text-emerald-700 hover:underline"
                      >
                        Ver comprobante
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Stock actual y movimientos del periodo */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">Stock actual</h2>
          {!stock.length ? (
            <p className="mt-4 text-sm text-slate-500">
              No hay productos activos en inventario.
            </p>
          ) : (
            <ul className="mt-4 max-h-96 space-y-2 overflow-y-auto">
              {stock.map((p) => {
                const status = getExpiryStatus(p.expiresAt);
                const stockStatus = getStockStatus(p.stock, p.minStock);
                return (
                  <li
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium text-slate-900">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {p.stock} und (mín. {p.minStock}) · vence{" "}
                        {formatDateOnly(p.expiresAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {stockStatus !== "ok" ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${stockStatusBadgeClass(stockStatus)}`}
                        >
                          {stockStatusLabel(stockStatus)}
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs ${expiryBadgeClass(status)}`}
                      >
                        {expiryLabel(status)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Movimiento de productos
          </h2>
          {!movements.length ? (
            <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
              No hay movimientos de inventario registrados en el periodo
              consultado.
            </p>
          ) : (
            <ul className="mt-4 max-h-96 space-y-2 overflow-y-auto">
              {movements.map((m) => (
                <li
                  key={m.id}
                  className="rounded-lg border border-slate-100 px-3 py-2 text-sm"
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-medium text-slate-900">
                      {m.productName}
                    </span>
                    <span
                      className={
                        m.delta >= 0
                          ? "font-semibold text-emerald-700"
                          : "font-semibold text-red-700"
                      }
                    >
                      {m.delta > 0 ? `+${m.delta}` : m.delta}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {movementReasonLabel(m.reason)} · {m.userName} ·{" "}
                    {formatDate(m.createdAt)}
                    {m.note ? ` · ${m.note}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

function Kpi({
  label,
  value,
  sub,
  highlight = false,
}: {
  label: string;
  value: string;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm ${
        highlight
          ? "border-emerald-300 bg-emerald-50/60"
          : "border-emerald-100 bg-white"
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-2 text-xl font-bold tabular-nums text-slate-900">
        {value}
      </p>
      {sub ? <p className="mt-1 text-xs text-slate-500">{sub}</p> : null}
    </div>
  );
}
