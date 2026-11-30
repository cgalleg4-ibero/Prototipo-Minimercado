"use client";

import { FormEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { checkoutSale } from "@/actions/sales";
import { filterCatalogProducts } from "@/lib/catalog";
import { formatCOP } from "@/lib/format";
import {
  PAYMENT_METHODS,
  type PaymentMethod,
  calculateLineTotals,
  calculateSaleTotals,
  checkStockLimit,
  paymentMethodLabel,
  roundMoney,
  validateDirectCartQty,
} from "@/lib/sales-calc";

export type PosProduct = {
  id: string;
  sku: string;
  name: string;
  category: string;
  salePrice: string;
  discountRate: string;
  taxRate: string;
  stock: number;
};

type CartLine = {
  productId: string;
  name: string;
  sku: string;
  unitPrice: number;
  discountRate: number;
  taxRate: number;
  qty: number;
  stock: number;
};

export function PosClient({ products }: { products: PosProduct[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("efectivo");
  const [amountReceivedInput, setAmountReceivedInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(
    () => filterCatalogProducts(products, { query }),
    [products, query],
  );

  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.productId, line.qty);
    }
    return map;
  }, [cart]);

  const totals = useMemo(
    () =>
      calculateSaleTotals(
        cart.map((line) => ({
          unitPrice: line.unitPrice,
          qty: line.qty,
          discountRate: line.discountRate,
          taxRate: line.taxRate,
        })),
      ),
    [cart],
  );

  const amountReceivedNumber = useMemo(() => {
    if (paymentMethod !== "efectivo" || !amountReceivedInput.trim()) {
      return null;
    }
    const parsed = Number(amountReceivedInput.trim());
    return Number.isFinite(parsed) ? parsed : NaN;
  }, [paymentMethod, amountReceivedInput]);

  const cashChange = useMemo(() => {
    if (
      paymentMethod !== "efectivo" ||
      amountReceivedNumber === null ||
      !Number.isFinite(amountReceivedNumber)
    ) {
      return null;
    }
    return roundMoney(amountReceivedNumber - totals.total);
  }, [paymentMethod, amountReceivedNumber, totals.total]);

  function addProductWithQty(product: PosProduct, requestedQty: number) {
    setError(null);
    const currentQty = cartQtyByProduct.get(product.id) ?? 0;

    const check = checkStockLimit({
      productName: product.name,
      availableStock: product.stock,
      currentQtyInCart: currentQty,
      requestedDelta: requestedQty,
    });

    if (!check.ok) {
      setError(check.error);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((line) => line.productId === product.id);
      if (existing) {
        return prev.map((line) =>
          line.productId === product.id
            ? { ...line, qty: check.nextQty }
            : line,
        );
      }

      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          sku: product.sku,
          unitPrice: Number(product.salePrice),
          discountRate: Number(product.discountRate ?? 0),
          taxRate: Number(product.taxRate ?? 0),
          qty: check.nextQty,
          stock: product.stock,
        },
      ];
    });

    setQtyDrafts((prev) => ({ ...prev, [product.id]: "1" }));
  }

  function handleCardQtySubmit(
    event: FormEvent<HTMLFormElement>,
    product: PosProduct,
  ) {
    event.preventDefault();
    const raw = (qtyDrafts[product.id] ?? "1").trim();
    const parsed = Number(raw);
    if (
      !raw ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed <= 0
    ) {
      setError(
        `Ingresa una cantidad entera positiva para "${product.name}".`,
      );
      return;
    }
    addProductWithQty(product, parsed);
  }

  function setLineQty(productId: string, rawValue: string) {
    const line = cart.find((item) => item.productId === productId);
    if (!line) return;

    const trimmed = rawValue.trim();
    if (!trimmed) {
      setError("Ingresa una cantidad válida o quita el producto de la venta.");
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
      setError("La cantidad debe ser un número entero.");
      return;
    }

    const check = validateDirectCartQty({
      productName: line.name,
      availableStock: line.stock,
      requestedQty: parsed,
    });

    if (!check.ok) {
      setError(check.error);
      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId
            ? { ...item, qty: check.cappedQty }
            : item,
        ),
      );
      return;
    }

    setError(null);
    if (check.nextQty <= 0) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }

    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, qty: check.nextQty } : item,
      ),
    );
  }

  function changeLineQty(productId: string, delta: number) {
    const line = cart.find((item) => item.productId === productId);
    if (!line) return;

    if (delta > 0) {
      const check = checkStockLimit({
        productName: line.name,
        availableStock: line.stock,
        currentQtyInCart: line.qty,
        requestedDelta: delta,
      });
      if (!check.ok) {
        setError(check.error);
        return;
      }
      setError(null);
      setCart((prev) =>
        prev.map((item) =>
          item.productId === productId ? { ...item, qty: check.nextQty } : item,
        ),
      );
      return;
    }

    setError(null);
    const nextQty = line.qty + delta;
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, qty: nextQty } : item,
      ),
    );
  }

  function removeLine(productId: string) {
    setError(null);
    setCart((prev) => prev.filter((line) => line.productId !== productId));
  }

  function clearCart() {
    setCart([]);
    setAmountReceivedInput("");
    setError(null);
  }

  function pay() {
    setError(null);

    if (!cart.length) {
      setError("Agrega al menos un producto para registrar la venta.");
      return;
    }

    if (paymentMethod === "efectivo" && amountReceivedNumber !== null) {
      if (!Number.isFinite(amountReceivedNumber) || amountReceivedNumber < 0) {
        setError("Ingresa un monto recibido en efectivo válido.");
        return;
      }
      if (amountReceivedNumber < totals.total) {
        setError(
          `El efectivo recibido (${formatCOP(amountReceivedNumber)}) es menor al total a pagar (${formatCOP(totals.total)}).`,
        );
        return;
      }
    }

    startTransition(async () => {
      const result = await checkoutSale({
        items: cart.map((line) => ({
          productId: line.productId,
          qty: line.qty,
        })),
        paymentMethod,
        amountReceived:
          paymentMethod === "efectivo" ? amountReceivedNumber : null,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      if (result.saleId) {
        router.push(`/pos/recibo/${result.saleId}`);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 shadow-sm"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(23rem,0.95fr)] lg:items-start lg:gap-6">
        {/* Izquierda: catálogo */}
        <section className="space-y-3 sm:space-y-4">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre, código o categoría…"
            autoFocus
            className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none ring-emerald-600 focus:ring-2"
          />

          <div className="grid max-h-[min(75vh,48rem)] gap-2.5 overflow-y-auto pr-0.5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((product) => {
              const inCartQty = cartQtyByProduct.get(product.id) ?? 0;
              const remainingStock = Math.max(0, product.stock - inCartQty);
              const draftQty = qtyDrafts[product.id] ?? "1";
              const discountNum = Number(product.discountRate ?? 0);
              const taxNum = Number(product.taxRate ?? 0);

              return (
                <div
                  key={product.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 transition hover:border-emerald-500 hover:shadow-sm sm:p-4"
                >
                  <button
                    type="button"
                    onClick={() => addProductWithQty(product, 1)}
                    className="text-left"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-mono">{product.sku}</span>
                      <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                        {product.category}
                      </span>
                    </div>
                    <div className="mt-1 font-semibold leading-snug text-slate-900">
                      {product.name}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-emerald-800">
                        {formatCOP(product.salePrice)}
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          remainingStock === 0
                            ? "text-red-600"
                            : "text-slate-500"
                        }`}
                      >
                        Stock: {product.stock} und
                      </span>
                    </div>
                    {discountNum > 0 || taxNum > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {discountNum > 0 ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                            −{discountNum}% desc.
                          </span>
                        ) : null}
                        {taxNum > 0 ? (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 ring-1 ring-sky-200">
                            IVA {taxNum}%
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    {inCartQty > 0 ? (
                      <p className="mt-1 text-[11px] font-medium text-emerald-700">
                        En venta: {inCartQty} · Disponible adicional:{" "}
                        {remainingStock}
                      </p>
                    ) : null}
                  </button>

                  <form
                    onSubmit={(e) => handleCardQtySubmit(e, product)}
                    noValidate
                    className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-2.5"
                  >
                    <label
                      htmlFor={`pos-qty-${product.id}`}
                      className="sr-only"
                    >
                      Cantidad para {product.name}
                    </label>
                    <input
                      id={`pos-qty-${product.id}`}
                      type="number"
                      min={1}
                      step={1}
                      value={draftQty}
                      onChange={(e) =>
                        setQtyDrafts((prev) => ({
                          ...prev,
                          [product.id]: e.target.value,
                        }))
                      }
                      aria-label={`Cantidad para ${product.name}`}
                      className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-center text-xs font-medium text-slate-900 outline-none focus:border-emerald-600"
                    />
                    <button
                      type="submit"
                      className="flex-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      Agregar
                    </button>
                  </form>
                </div>
              );
            })}

            {!filtered.length ? (
              <p className="col-span-full rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
                No hay productos para esa búsqueda.
              </p>
            ) : null}
          </div>
        </section>

        {/* Derecha: detalle de la venta */}
        <aside className="lg:sticky lg:top-20">
          <section className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3.5">
              <div>
                <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
                  Detalle de la venta
                </h2>
                <p className="text-xs text-slate-500">
                  {totals.itemCount === 0
                    ? "Sin productos"
                    : `${cart.length} ${cart.length === 1 ? "producto" : "productos"} · ${totals.itemCount} ${totals.itemCount === 1 ? "unidad" : "unidades"}`}
                </p>
              </div>
              {cart.length ? (
                <button
                  type="button"
                  onClick={clearCart}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-red-50 hover:text-red-600"
                >
                  Vaciar
                </button>
              ) : null}
            </div>

            <div className="max-h-[26rem] space-y-2.5 overflow-y-auto bg-slate-50/40 p-3.5">
              {!cart.length ? (
                <div className="flex min-h-[8rem] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
                  Selecciona un producto e indica la cantidad para agregarlo a
                  la venta.
                </div>
              ) : (
                cart.map((line) => {
                  const atMaxStock = line.qty >= line.stock;
                  const lineCalc = calculateLineTotals({
                    unitPrice: line.unitPrice,
                    qty: line.qty,
                    discountRate: line.discountRate,
                    taxRate: line.taxRate,
                  });

                  return (
                    <div
                      key={line.productId}
                      className="rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold leading-snug text-slate-900">
                            {line.name}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-mono text-[11px] text-slate-400">
                              {line.sku}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {formatCOP(line.unitPrice)} c/u
                            </span>
                            <span>·</span>
                            <span
                              className={
                                atMaxStock
                                  ? "font-medium text-amber-700"
                                  : "text-slate-500"
                              }
                            >
                              Máx. {line.stock}
                            </span>
                          </div>
                          {line.discountRate > 0 || line.taxRate > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {line.discountRate > 0 ? (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  Desc. {line.discountRate}% (−
                                  {formatCOP(lineCalc.discountAmount)})
                                </span>
                              ) : null}
                              {line.taxRate > 0 ? (
                                <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800">
                                  IVA {line.taxRate}% (+
                                  {formatCOP(lineCalc.taxAmount)})
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLine(line.productId)}
                          className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                        >
                          Quitar
                        </button>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                            <button
                              type="button"
                              aria-label={`Restar ${line.name}`}
                              onClick={() => changeLineQty(line.productId, -1)}
                              className="flex h-8 w-8 items-center justify-center text-sm font-semibold text-slate-700 transition hover:bg-slate-200/70"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={line.qty}
                              aria-label={`Cantidad en venta de ${line.name}`}
                              onChange={(e) =>
                                setLineQty(line.productId, e.target.value)
                              }
                              className="h-8 w-12 border-x border-slate-200 bg-white text-center text-sm font-semibold tabular-nums text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              aria-label={`Sumar ${line.name}`}
                              onClick={() => changeLineQty(line.productId, 1)}
                              className="flex h-8 w-8 items-center justify-center text-sm font-semibold text-slate-700 transition hover:bg-slate-200/70"
                            >
                              +
                            </button>
                          </div>
                          {atMaxStock ? (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">
                              Stock máx.
                            </span>
                          ) : null}
                        </div>

                        <div className="text-right">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                            Importe
                          </p>
                          <p className="text-sm font-bold tabular-nums text-slate-900">
                            {formatCOP(lineCalc.total)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Totales calculados automáticamente y medio de pago */}
            <div className="space-y-3 border-t border-slate-200 bg-white px-4 py-4">
              <div className="space-y-1 text-sm">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="tabular-nums">
                    {formatCOP(totals.subtotal)}
                  </span>
                </div>
                {totals.discountAmount > 0 ? (
                  <div className="flex items-center justify-between text-emerald-700">
                    <span>Descuentos</span>
                    <span className="tabular-nums">
                      −{formatCOP(totals.discountAmount)}
                    </span>
                  </div>
                ) : null}
                {totals.taxAmount > 0 ? (
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Impuestos (IVA)</span>
                    <span className="tabular-nums">
                      +{formatCOP(totals.taxAmount)}
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-lg font-bold text-slate-900">
                  <span>Total a pagar</span>
                  <span className="tabular-nums">{formatCOP(totals.total)}</span>
                </div>
              </div>

              {/* Selección de medio de pago */}
              <fieldset className="space-y-1.5">
                <legend className="text-xs font-semibold text-slate-700">
                  Medio de pago
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {PAYMENT_METHODS.map((method) => {
                    const selected = paymentMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setPaymentMethod(method);
                          setError(null);
                        }}
                        className={`rounded-xl border px-2 py-2 text-xs font-semibold transition ${
                          selected
                            ? "border-emerald-700 bg-emerald-700 text-white shadow-sm"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        {paymentMethodLabel(method)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {paymentMethod === "efectivo" ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="pos-cash-received"
                      className="text-xs font-medium text-slate-700"
                    >
                      Efectivo recibido (opcional)
                    </label>
                    <input
                      id="pos-cash-received"
                      type="number"
                      min={0}
                      step="any"
                      value={amountReceivedInput}
                      onChange={(e) => {
                        setAmountReceivedInput(e.target.value);
                        setError(null);
                      }}
                      placeholder={String(Math.ceil(totals.total))}
                      className="w-32 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-sm tabular-nums text-slate-900 outline-none focus:border-emerald-600"
                    />
                  </div>
                  {cashChange !== null ? (
                    <div
                      className={`mt-1.5 flex items-center justify-between text-xs font-semibold ${
                        cashChange < 0 ? "text-red-600" : "text-emerald-800"
                      }`}
                    >
                      <span>
                        {cashChange < 0 ? "Faltante" : "Cambio / Vueltas"}
                      </span>
                      <span className="tabular-nums">
                        {formatCOP(Math.abs(cashChange))}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <button
                type="button"
                disabled={!cart.length || pending}
                onClick={pay}
                className="w-full rounded-xl bg-emerald-700 py-3.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pending
                  ? "Registrando venta…"
                  : `Confirmar venta · ${paymentMethodLabel(paymentMethod)}`}
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
