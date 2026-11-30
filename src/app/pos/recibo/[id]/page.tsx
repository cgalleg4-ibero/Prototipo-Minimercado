import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { formatCOP, formatDate, toNumber } from "@/lib/format";
import { getSaleDetail } from "@/lib/reports";
import { paymentMethodLabel } from "@/lib/sales-calc";

export default async function ReciboPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = await getSaleDetail(id);
  if (!detail) notFound();

  const { sale, items } = detail;

  const computedItemsSubtotal = items.reduce(
    (sum, item) => sum + toNumber(item.unitPrice) * item.qty,
    0,
  );
  const subtotal =
    toNumber(sale.subtotal) > 0
      ? toNumber(sale.subtotal)
      : computedItemsSubtotal;
  const discountAmount = toNumber(sale.discountAmount);
  const taxRate = toNumber(sale.taxRate);
  const taxAmount = toNumber(sale.taxAmount);
  const amountReceived =
    sale.amountReceived !== null ? toNumber(sale.amountReceived) : null;
  const changeAmount =
    sale.changeAmount !== null ? toNumber(sale.changeAmount) : null;

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="flex gap-3 print:hidden">
        <Link
          href="/pos"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Nueva venta
        </Link>
        <PrintButton />
      </div>

      <article className="rounded-2xl border border-dashed border-slate-400 bg-white p-6 font-mono text-sm shadow-sm">
        <header className="border-b border-slate-200 pb-4 text-center">
          <p className="text-base font-bold tracking-wide">MINIMERCADO</p>
          <p className="text-xs text-slate-500">
            Comprobante de venta — Recibo interno
          </p>
          <p className="mt-2 font-semibold">{sale.receiptNumber}</p>
          <p className="text-xs text-slate-600">{formatDate(sale.createdAt)}</p>
          <p className="text-xs text-slate-600">Atendió: {sale.userName}</p>
          <p className="mt-1 inline-block rounded-full border border-slate-300 bg-slate-50 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
            Medio de pago: {paymentMethodLabel(sale.paymentMethod)}
          </p>
        </header>

        <ul className="space-y-2 border-b border-slate-200 py-4">
          {items.map((item) => {
            const lineSubtotal = toNumber(item.unitPrice) * item.qty;
            const itemDiscountRate = toNumber(item.discountRate);
            const itemDiscountAmount = toNumber(item.discountAmount);
            const itemTaxRate = toNumber(item.taxRate);
            const itemTaxAmount = toNumber(item.taxAmount);
            const lineTotal = lineSubtotal - itemDiscountAmount + itemTaxAmount;

            return (
              <li key={item.id} className="flex justify-between gap-2">
                <div>
                  <p>{item.productName}</p>
                  <p className="text-xs text-slate-500">
                    {item.sku} · {item.qty} x {formatCOP(item.unitPrice)}
                  </p>
                  {itemDiscountAmount > 0 || itemTaxAmount > 0 ? (
                    <p className="text-[11px] text-slate-500">
                      {itemDiscountAmount > 0
                        ? `Desc. ${itemDiscountRate}% (−${formatCOP(itemDiscountAmount)})`
                        : ""}
                      {itemDiscountAmount > 0 && itemTaxAmount > 0 ? " · " : ""}
                      {itemTaxAmount > 0
                        ? `IVA ${itemTaxRate}% (+${formatCOP(itemTaxAmount)})`
                        : ""}
                    </p>
                  ) : null}
                </div>
                <p>{formatCOP(lineTotal)}</p>
              </li>
            );
          })}
        </ul>

        <div className="space-y-1.5 border-b border-slate-200 py-3 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span>{formatCOP(subtotal)}</span>
          </div>
          {discountAmount > 0 ? (
            <div className="flex justify-between text-emerald-700">
              <span>Descuentos</span>
              <span>−{formatCOP(discountAmount)}</span>
            </div>
          ) : null}
          {taxAmount > 0 ? (
            <div className="flex justify-between text-slate-600">
              <span>
                Impuestos{taxRate > 0 ? ` (IVA prom. ${taxRate}%)` : ""}
              </span>
              <span>+{formatCOP(taxAmount)}</span>
            </div>
          ) : null}
        </div>

        <div className="flex justify-between pt-3 text-base font-bold">
          <span>TOTAL A PAGAR</span>
          <span>{formatCOP(sale.total)}</span>
        </div>

        {sale.paymentMethod === "efectivo" && amountReceived !== null ? (
          <div className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Efectivo recibido</span>
              <span>{formatCOP(amountReceived)}</span>
            </div>
            {changeAmount !== null ? (
              <div className="flex justify-between font-semibold text-slate-900">
                <span>Cambio</span>
                <span>{formatCOP(changeAmount)}</span>
              </div>
            ) : null}
          </div>
        ) : null}

        <p className="mt-4 text-center text-[10px] text-slate-500">
          Documento de control interno. No constituye factura electrónica ni
          documento equivalente ante la DIAN.
        </p>
      </article>
    </div>
  );
}
