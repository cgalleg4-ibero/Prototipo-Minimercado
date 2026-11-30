"use client";

import { FormEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  adjustStock,
  createProduct,
  registerStockEntry,
  updateProduct,
} from "@/actions/products";
import {
  type CatalogProduct,
  type ProductFieldErrors,
  type StockMovementEntry,
  extractCategories,
  filterCatalogProducts,
  normalizeCatalogText,
  validateProductInput,
} from "@/lib/catalog";
import {
  expiryBadgeClass,
  expiryLabel,
  getExpiryStatus,
} from "@/lib/expiry";
import { formatCOP, formatDate, formatDateOnly } from "@/lib/format";
import {
  DEFAULT_MIN_STOCK,
  type StockStatusFilter,
  getStockStatus,
  movementReasonBadgeClass,
  movementReasonLabel,
  sortByReplenishmentPriority,
  stockCardHighlightClass,
  stockStatusBadgeClass,
  stockStatusLabel,
} from "@/lib/stock";
import type { SupplierOption } from "@/lib/suppliers";

type ProductFormValues = {
  sku: string;
  name: string;
  category: string;
  salePrice: string;
  costPrice: string;
  discountRate: string;
  taxRate: string;
  stock: string;
  minStock: string;
  expiresAt: string;
  active: boolean;
};

const EMPTY_CREATE_FORM: ProductFormValues = {
  sku: "",
  name: "",
  category: "",
  salePrice: "",
  costPrice: "",
  discountRate: "0",
  taxRate: "0",
  stock: "0",
  minStock: String(DEFAULT_MIN_STOCK),
  expiresAt: "",
  active: true,
};

const TAX_PRESETS = [0, 5, 19] as const;

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function inputClass(hasError?: boolean) {
  return `w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:ring-2 ${
    hasError
      ? "border-red-400 bg-red-50/40 text-slate-900 ring-red-200"
      : "border-slate-300 bg-white text-slate-900 ring-emerald-500/40 focus:border-emerald-600"
  }`;
}

export function CatalogManager({
  products,
  movements = [],
  availableSuppliers = [],
  isAdmin = false,
  initialStockFilter = "all",
}: {
  products: CatalogProduct[];
  movements?: StockMovementEntry[];
  availableSuppliers?: SupplierOption[];
  isAdmin?: boolean;
  initialStockFilter?: StockStatusFilter;
}) {
  const router = useRouter();
  const [createValues, setCreateValues] =
    useState<ProductFormValues>(EMPTY_CREATE_FORM);
  const [createSupplierIds, setCreateSupplierIds] = useState<string[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] =
    useState<ProductFieldErrors>({});
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [createPending, startCreateTransition] = useTransition();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [stockFilter, setStockFilter] =
    useState<StockStatusFilter>(initialStockFilter);
  const [movementReasonFilter, setMovementReasonFilter] = useState("all");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [restockingId, setRestockingId] = useState<string | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [globalSuccess, setGlobalSuccess] = useState<string | null>(null);

  const categories = useMemo(() => extractCategories(products), [products]);

  const filteredProducts = useMemo(() => {
    const matched = filterCatalogProducts(products, {
      query: searchQuery,
      category: selectedCategory,
      stockStatus: stockFilter,
    });
    if (
      stockFilter === "critical" ||
      stockFilter === "out" ||
      stockFilter === "low"
    ) {
      return sortByReplenishmentPriority(matched);
    }
    return matched;
  }, [products, searchQuery, selectedCategory, stockFilter]);

  const filteredMovements = useMemo(() => {
    if (movementReasonFilter === "all") return movements;
    return movements.filter((m) => m.reason === movementReasonFilter);
  }, [movements, movementReasonFilter]);

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalUnits = 0;
    let outOfStockCount = 0;
    let lowStockCount = 0;
    for (const product of products) {
      if (product.active) activeCount += 1;
      totalUnits += product.stock;
      const status = getStockStatus(product.stock, product.minStock);
      if (status === "out") outOfStockCount += 1;
      if (status === "low") lowStockCount += 1;
    }
    return {
      total: products.length,
      activeCount,
      totalUnits,
      outOfStockCount,
      lowStockCount,
      criticalCount: outOfStockCount + lowStockCount,
    };
  }, [products]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedCategory !== "all" ||
    stockFilter !== "all";

  function updateCreateField<K extends keyof ProductFormValues>(
    field: K,
    value: ProductFormValues[K],
  ) {
    setCreateValues((prev) => ({ ...prev, [field]: value }));
    setCreateError(null);
    setCreateSuccess(null);
    if (field in createFieldErrors) {
      setCreateFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field as keyof ProductFieldErrors];
        return next;
      });
    }
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    setGlobalSuccess(null);

    const validation = validateProductInput({
      ...createValues,
      discountRate: isAdmin ? createValues.discountRate : "0",
      taxRate: isAdmin ? createValues.taxRate : "0",
    });
    if (!validation.ok) {
      setCreateError(validation.error);
      setCreateFieldErrors(validation.fieldErrors);
      return;
    }

    const normalizedSku = normalizeCatalogText(validation.data.sku);
    const duplicate = products.find(
      (item) => normalizeCatalogText(item.sku) === normalizedSku,
    );
    if (duplicate) {
      const msg = `Ya existe un producto registrado con el código "${validation.data.sku}".`;
      setCreateError(msg);
      setCreateFieldErrors({ sku: msg });
      return;
    }

    setCreateFieldErrors({});

    const formData = new FormData();
    formData.set("sku", createValues.sku);
    formData.set("name", createValues.name);
    formData.set("category", createValues.category);
    formData.set("salePrice", createValues.salePrice);
    formData.set("costPrice", createValues.costPrice);
    if (isAdmin) {
      formData.set("discountRate", createValues.discountRate);
      formData.set("taxRate", createValues.taxRate);
      for (const supplierId of createSupplierIds) {
        formData.append("supplierIds", supplierId);
      }
    }
    formData.set("stock", createValues.stock);
    formData.set("minStock", createValues.minStock);
    formData.set("expiresAt", createValues.expiresAt);

    startCreateTransition(async () => {
      const result = await createProduct(formData);
      if (!result.ok) {
        setCreateError(result.error || "No se pudo guardar el producto.");
        setCreateFieldErrors(result.fieldErrors || {});
        return;
      }

      setCreateValues(EMPTY_CREATE_FORM);
      setCreateSupplierIds([]);
      setCreateFieldErrors({});
      setCreateError(null);
      setCreateSuccess(result.message || "Producto registrado correctamente.");
      router.refresh();
    });
  }

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
  }

  function clearFilters() {
    setSearchQuery("");
    setSelectedCategory("all");
    setStockFilter("all");
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Catálogo e inventario
          </h1>
          <p className="mt-1 text-sm text-slate-600 sm:text-base">
            {isAdmin
              ? "Registra, edita y controla el stock con alertas de reposición, entradas de mercancía, descuentos e impuestos."
              : "Consulta y gestiona productos, alertas de stock bajo/agotado y reposiciones de inventario."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs font-medium">
          <button
            type="button"
            onClick={() => setStockFilter("all")}
            className={`rounded-full border px-3 py-1.5 transition ${
              stockFilter === "all"
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            Total: <strong>{stats.total}</strong>
          </button>
          <button
            type="button"
            onClick={() => setStockFilter("out")}
            className={`rounded-full border px-3 py-1.5 transition ${
              stockFilter === "out"
                ? "border-red-700 bg-red-700 text-white"
                : "border-red-200 bg-red-50 text-red-900 hover:bg-red-100"
            }`}
          >
            Agotados: <strong>{stats.outOfStockCount}</strong>
          </button>
          <button
            type="button"
            onClick={() => setStockFilter("low")}
            className={`rounded-full border px-3 py-1.5 transition ${
              stockFilter === "low"
                ? "border-amber-600 bg-amber-600 text-white"
                : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
            }`}
          >
            Stock bajo: <strong>{stats.lowStockCount}</strong>
          </button>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
            Unidades: <strong>{stats.totalUnits}</strong>
          </span>
        </div>
      </header>

      {/* Banner de alerta prioritaria de reposición */}
      {stats.criticalCount > 0 ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3.5 text-sm text-amber-950 shadow-sm"
        >
          <div className="space-y-0.5">
            <p className="font-semibold">
              Alerta de reposición prioritaria:{" "}
              {stats.outOfStockCount > 0
                ? `${stats.outOfStockCount} ${stats.outOfStockCount === 1 ? "producto agotado" : "productos agotados"}`
                : ""}
              {stats.outOfStockCount > 0 && stats.lowStockCount > 0 ? " y " : ""}
              {stats.lowStockCount > 0
                ? `${stats.lowStockCount} con stock bajo`
                : ""}
            </p>
            <p className="text-xs text-amber-900/80">
              Revisa los artículos resaltados y registra entradas de mercancía
              para reponer el inventario.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {stockFilter !== "critical" ? (
              <button
                type="button"
                onClick={() => setStockFilter("critical")}
                className="rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-amber-800"
              >
                Ver stock crítico/agotado ({stats.criticalCount})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStockFilter("all")}
                className="rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
              >
                Ver todo el inventario
              </button>
            )}
            <a
              href="#historial-movimientos"
              className="rounded-lg border border-amber-300 bg-white/80 px-3 py-2 text-xs font-semibold text-amber-950 transition hover:bg-white"
            >
              Historial ({movements.length})
            </a>
          </div>
        </div>
      ) : null}

      {/* Formulario de registro */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Registrar nuevo producto
          </h2>
          <p className="text-xs text-slate-500">
            Los campos marcados con * son obligatorios. Define el umbral mínimo
            para activar alertas automáticas de stock bajo.
          </p>
        </div>

        <form
          onSubmit={handleCreateSubmit}
          noValidate
          className="grid gap-4 md:grid-cols-3"
        >
          <div>
            <label
              htmlFor="create-sku"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Código *
            </label>
            <input
              id="create-sku"
              name="sku"
              value={createValues.sku}
              onChange={(e) => updateCreateField("sku", e.target.value)}
              placeholder="Ej. LAC-004"
              aria-invalid={Boolean(createFieldErrors.sku)}
              className={inputClass(Boolean(createFieldErrors.sku))}
            />
            {createFieldErrors.sku ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.sku}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="create-name"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Nombre *
            </label>
            <input
              id="create-name"
              name="name"
              value={createValues.name}
              onChange={(e) => updateCreateField("name", e.target.value)}
              placeholder="Ej. Leche deslactosada 1L"
              aria-invalid={Boolean(createFieldErrors.name)}
              className={inputClass(Boolean(createFieldErrors.name))}
            />
            {createFieldErrors.name ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.name}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="create-category"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Categoría *
            </label>
            <input
              id="create-category"
              name="category"
              list="catalog-categories"
              value={createValues.category}
              onChange={(e) => updateCreateField("category", e.target.value)}
              placeholder="Ej. Lácteos"
              aria-invalid={Boolean(createFieldErrors.category)}
              className={inputClass(Boolean(createFieldErrors.category))}
            />
            {createFieldErrors.category ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.category}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="create-sale-price"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Precio unitario (venta) *
            </label>
            <input
              id="create-sale-price"
              name="salePrice"
              type="number"
              step="any"
              value={createValues.salePrice}
              onChange={(e) => updateCreateField("salePrice", e.target.value)}
              placeholder="Ej. 4200"
              aria-invalid={Boolean(createFieldErrors.salePrice)}
              className={inputClass(Boolean(createFieldErrors.salePrice))}
            />
            {createFieldErrors.salePrice ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.salePrice}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="create-stock"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Cantidad inicial (stock) *
            </label>
            <input
              id="create-stock"
              name="stock"
              type="number"
              step="1"
              value={createValues.stock}
              onChange={(e) => updateCreateField("stock", e.target.value)}
              placeholder="Ej. 20"
              aria-invalid={Boolean(createFieldErrors.stock)}
              className={inputClass(Boolean(createFieldErrors.stock))}
            />
            {createFieldErrors.stock ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.stock}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="create-min-stock"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Umbral mínimo (alerta stock bajo)
            </label>
            <input
              id="create-min-stock"
              name="minStock"
              type="number"
              min={0}
              step="1"
              value={createValues.minStock}
              onChange={(e) => updateCreateField("minStock", e.target.value)}
              placeholder="Ej. 5"
              aria-invalid={Boolean(createFieldErrors.minStock)}
              className={inputClass(Boolean(createFieldErrors.minStock))}
            />
            {createFieldErrors.minStock ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.minStock}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="create-cost-price"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Precio de costo (opcional)
            </label>
            <input
              id="create-cost-price"
              name="costPrice"
              type="number"
              step="any"
              value={createValues.costPrice}
              onChange={(e) => updateCreateField("costPrice", e.target.value)}
              placeholder="Ej. 3100"
              aria-invalid={Boolean(createFieldErrors.costPrice)}
              className={inputClass(Boolean(createFieldErrors.costPrice))}
            />
            {createFieldErrors.costPrice ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.costPrice}
              </p>
            ) : null}
          </div>

          {isAdmin ? (
            <>
              <div>
                <label
                  htmlFor="create-discount-rate"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Descuento (%)
                </label>
                <input
                  id="create-discount-rate"
                  name="discountRate"
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={createValues.discountRate}
                  onChange={(e) =>
                    updateCreateField("discountRate", e.target.value)
                  }
                  placeholder="Ej. 10"
                  aria-invalid={Boolean(createFieldErrors.discountRate)}
                  className={inputClass(Boolean(createFieldErrors.discountRate))}
                />
                {createFieldErrors.discountRate ? (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {createFieldErrors.discountRate}
                  </p>
                ) : null}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="create-tax-rate"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Impuesto / IVA (%)
                  </label>
                  <div className="flex gap-1">
                    {TAX_PRESETS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => updateCreateField("taxRate", String(rate))}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                          Number(createValues.taxRate || 0) === rate
                            ? "bg-emerald-700 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="create-tax-rate"
                  name="taxRate"
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={createValues.taxRate}
                  onChange={(e) => updateCreateField("taxRate", e.target.value)}
                  placeholder="Ej. 19"
                  aria-invalid={Boolean(createFieldErrors.taxRate)}
                  className={inputClass(Boolean(createFieldErrors.taxRate))}
                />
                {createFieldErrors.taxRate ? (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {createFieldErrors.taxRate}
                  </p>
                ) : null}
              </div>
            </>
          ) : null}

          <div>
            <label
              htmlFor="create-expires-at"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Fecha de vencimiento (opcional)
            </label>
            <input
              id="create-expires-at"
              name="expiresAt"
              type="date"
              value={createValues.expiresAt}
              onChange={(e) => updateCreateField("expiresAt", e.target.value)}
              aria-invalid={Boolean(createFieldErrors.expiresAt)}
              className={inputClass(Boolean(createFieldErrors.expiresAt))}
            />
            {createFieldErrors.expiresAt ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.expiresAt}
              </p>
            ) : null}
          </div>

          {isAdmin && availableSuppliers.length > 0 ? (
            <div className="md:col-span-3">
              <p className="mb-1.5 text-xs font-semibold text-slate-700">
                Proveedores asignados (opcional · {createSupplierIds.length}{" "}
                seleccionados)
              </p>
              <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                {availableSuppliers
                  .filter((s) => s.active)
                  .map((sup) => {
                    const checked = createSupplierIds.includes(sup.id);
                    return (
                      <label
                        key={sup.id}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                          checked
                            ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setCreateSupplierIds((prev) =>
                              prev.includes(sup.id)
                                ? prev.filter((id) => id !== sup.id)
                                : [...prev, sup.id],
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                        />
                        <span>{sup.name}</span>
                      </label>
                    );
                  })}
              </div>
            </div>
          ) : null}

          <div
            className={`flex items-end ${isAdmin ? "md:col-span-2" : "md:col-span-1"}`}
          >
            <button
              type="submit"
              disabled={createPending}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {createPending ? "Guardando producto…" : "Guardar producto"}
            </button>
          </div>

          {createError ? (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 md:col-span-3"
            >
              <strong className="font-semibold">Error de validación: </strong>
              {createError}
            </div>
          ) : null}

          {createSuccess ? (
            <div
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 md:col-span-3"
            >
              {createSuccess}
            </div>
          ) : null}
        </form>

        <datalist id="catalog-categories">
          {categories.map((cat) => (
            <option key={cat} value={cat} />
          ))}
        </datalist>
      </section>

      {/* Búsqueda y filtros (incluye Estado de stock) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <form
          onSubmit={handleFilterSubmit}
          className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.1fr)_auto]"
        >
          <div>
            <label
              htmlFor="catalog-search"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Buscar por nombre, código o categoría
            </label>
            <input
              id="catalog-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ej. Leche, LAC-001 o Lácteos…"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-emerald-500/40 focus:border-emerald-600 focus:ring-2"
            />
          </div>

          <div>
            <label
              htmlFor="catalog-category-filter"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Categoría
            </label>
            <select
              id="catalog-category-filter"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-emerald-500/40 focus:border-emerald-600 focus:ring-2"
            >
              <option value="all">Todas las categorías</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="catalog-stock-filter"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Estado de stock
            </label>
            <select
              id="catalog-stock-filter"
              value={stockFilter}
              onChange={(e) =>
                setStockFilter(e.target.value as StockStatusFilter)
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-emerald-500/40 focus:border-emerald-600 focus:ring-2"
            >
              <option value="all">Todos los estados</option>
              <option value="critical">Stock crítico/agotado</option>
              <option value="out">Agotado (0 unidades)</option>
              <option value="low">Stock bajo (≤ umbral mínimo)</option>
              <option value="ok">Disponible (&gt; umbral mínimo)</option>
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-900"
            >
              Aplicar filtro
            </button>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Limpiar
              </button>
            ) : null}
          </div>
        </form>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
          <p>
            Mostrando <strong>{filteredProducts.length}</strong> de{" "}
            <strong>{products.length}</strong>{" "}
            {products.length === 1 ? "producto" : "productos"}
            {stockFilter === "critical"
              ? " · Ordenado por prioridad de reposición (agotados primero)"
              : ""}
          </p>
          {hasActiveFilters ? (
            <p className="text-emerald-800">
              Filtro activo
              {searchQuery.trim() ? ` · Búsqueda: "${searchQuery.trim()}"` : ""}
              {selectedCategory !== "all"
                ? ` · Categoría: ${selectedCategory}`
                : ""}
              {stockFilter === "critical"
                ? " · Estado: Stock crítico/agotado"
                : stockFilter === "out"
                  ? " · Estado: Agotado"
                  : stockFilter === "low"
                    ? " · Estado: Stock bajo"
                    : stockFilter === "ok"
                      ? " · Estado: Disponible"
                      : ""}
            </p>
          ) : null}
        </div>
      </section>

      {globalSuccess ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {globalSuccess}
        </div>
      ) : null}

      {/* Listado general */}
      <section className="space-y-3">
        {!filteredProducts.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-700">
              {products.length === 0
                ? "Todavía no hay productos registrados en el catálogo."
                : stockFilter === "critical"
                  ? "No hay artículos en estado crítico o agotado con los filtros actuales."
                  : "No se encontraron productos que coincidan con el filtro aplicado."}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-3 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Mostrar todos los productos
              </button>
            ) : null}
          </div>
        ) : (
          filteredProducts.map((product) => {
            const expiryStatus = getExpiryStatus(product.expiresAt);
            const stockStatus = getStockStatus(product.stock, product.minStock);
            const isEditing = editingId === product.id;
            const isRestocking = restockingId === product.id;
            const isAdjusting = adjustingId === product.id;
            const discountNum = Number(product.discountRate ?? 0);
            const taxNum = Number(product.taxRate ?? 0);

            return (
              <article
                key={product.id}
                className={`rounded-2xl border p-5 shadow-sm transition ${
                  product.active
                    ? stockCardHighlightClass(stockStatus)
                    : "border-slate-200/80 bg-slate-50/70 opacity-85"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                        {product.sku}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {product.category}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${stockStatusBadgeClass(stockStatus)}`}
                      >
                        {stockStatusLabel(stockStatus)}
                      </span>
                      {discountNum > 0 ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          Desc. {discountNum}%
                        </span>
                      ) : null}
                      {taxNum > 0 ? (
                        <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                          IVA {taxNum}%
                        </span>
                      ) : null}
                      {!product.active ? (
                        <span className="rounded-full border border-slate-300 bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                          Inactivo
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${expiryBadgeClass(expiryStatus)}`}
                      >
                        {expiryLabel(expiryStatus)}
                      </span>
                    </div>

                    <h3 className="text-lg font-semibold text-slate-900">
                      {product.name}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                      <span>
                        Precio venta:{" "}
                        <strong className="text-emerald-800">
                          {formatCOP(product.salePrice)}
                        </strong>
                      </span>
                      <span>
                        Costo:{" "}
                        <strong className="text-slate-800">
                          {formatCOP(product.costPrice)}
                        </strong>
                      </span>
                      <span>
                        Umbral mínimo:{" "}
                        <strong className="text-slate-800">
                          {product.minStock} und
                        </strong>
                      </span>
                      <span>
                        Vence: <strong>{formatDateOnly(product.expiresAt)}</strong>
                      </span>
                    </div>
                    {product.supplierNames && product.supplierNames.length > 0 ? (
                      <p className="text-xs text-slate-500">
                        Proveedores:{" "}
                        <strong className="font-medium text-slate-700">
                          {product.supplierNames.join(", ")}
                        </strong>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <span
                      className={`rounded-xl border px-3 py-1.5 text-sm font-semibold ${stockStatusBadgeClass(stockStatus)}`}
                    >
                      Stock actual: {product.stock}{" "}
                      {product.stock === 1 ? "unidad" : "unidades"}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setGlobalSuccess(null);
                          setEditingId(null);
                          setAdjustingId(null);
                          setRestockingId(isRestocking ? null : product.id);
                        }}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                      >
                        {isRestocking ? "Cerrar entrada" : "Registrar entrada"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGlobalSuccess(null);
                          setRestockingId(null);
                          setAdjustingId(null);
                          setEditingId(isEditing ? null : product.id);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        {isEditing ? "Cerrar edición" : "Editar"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setGlobalSuccess(null);
                          setEditingId(null);
                          setRestockingId(null);
                          setAdjustingId(isAdjusting ? null : product.id);
                        }}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                      >
                        {isAdjusting ? "Cerrar ajuste" : "Ajustar stock"}
                      </button>
                    </div>
                  </div>
                </div>

                {isRestocking ? (
                  <RestockProductForm
                    product={product}
                    onCancel={() => setRestockingId(null)}
                    onSuccess={(message) => {
                      setRestockingId(null);
                      setGlobalSuccess(message);
                      router.refresh();
                    }}
                  />
                ) : null}

                {isEditing ? (
                  <EditProductForm
                    key={`${product.id}-${product.sku}-${product.stock}-${product.minStock}-${product.salePrice}-${product.discountRate}-${product.taxRate}-${(product.supplierIds ?? []).join(",")}`}
                    product={product}
                    allProducts={products}
                    availableSuppliers={availableSuppliers}
                    isAdmin={isAdmin}
                    onCancel={() => setEditingId(null)}
                    onSuccess={(message) => {
                      setEditingId(null);
                      setGlobalSuccess(message);
                      router.refresh();
                    }}
                  />
                ) : null}

                {isAdjusting ? (
                  <AdjustStockForm
                    product={product}
                    onCancel={() => setAdjustingId(null)}
                    onSuccess={(message) => {
                      setAdjustingId(null);
                      setGlobalSuccess(message);
                      router.refresh();
                    }}
                  />
                ) : null}
              </article>
            );
          })
        )}
      </section>

      {/* Historial de movimientos de inventario */}
      <section
        id="historial-movimientos"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Historial de movimientos de inventario
            </h2>
            <p className="text-xs text-slate-500">
              Registro cronológico de entradas de mercancía, ventas, ajustes y
              mermas.
            </p>
          </div>
          <select
            aria-label="Filtrar movimientos por tipo"
            value={movementReasonFilter}
            onChange={(e) => setMovementReasonFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-emerald-600"
          >
            <option value="all">Todos los movimientos</option>
            <option value="entrada">Entradas (reposición)</option>
            <option value="venta">Ventas</option>
            <option value="ajuste">Ajustes</option>
            <option value="merma">Mermas</option>
          </select>
        </div>

        {!filteredMovements.length ? (
          <p className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            No hay movimientos registrados para este filtro.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Fecha</th>
                  <th className="px-3 py-2.5">Producto</th>
                  <th className="px-3 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5 text-right">Cantidad</th>
                  <th className="px-3 py-2.5">Referencia / Nota</th>
                  <th className="px-3 py-2.5">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMovements.map((mov) => (
                  <tr key={mov.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">
                      {formatDate(mov.createdAt)}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-medium text-slate-900">
                        {mov.productName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400">
                        {mov.sku}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${movementReasonBadgeClass(mov.reason)}`}
                      >
                        {movementReasonLabel(mov.reason)}
                      </span>
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums ${
                        mov.delta >= 0 ? "text-emerald-700" : "text-red-700"
                      }`}
                    >
                      {mov.delta > 0 ? `+${mov.delta}` : mov.delta}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {mov.note || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-700">
                      {mov.userName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function RestockProductForm({
  product,
  onCancel,
  onSuccess,
}: {
  product: CatalogProduct;
  onCancel: () => void;
  onSuccess: (message: string) => void;
}) {
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = Number(quantity.trim());
    if (
      !quantity.trim() ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed <= 0
    ) {
      setError("Ingresa una cantidad entera positiva mayor a 0.");
      return;
    }

    const formData = new FormData();
    formData.set("productId", product.id);
    formData.set("quantity", String(parsed));
    formData.set("note", note);

    startTransition(async () => {
      const result = await registerStockEntry(formData);
      if (!result.ok) {
        setError(result.error || "No se pudo registrar la entrada.");
        return;
      }
      onSuccess(
        result.message || `Entrada registrada para "${product.name}".`,
      );
    });
  }

  const previewStock = useMemo(() => {
    const parsed = Number(quantity.trim());
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
      return null;
    }
    return product.stock + parsed;
  }, [quantity, product.stock]);

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-4 grid gap-3 rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 sm:grid-cols-3"
    >
      <div className="sm:col-span-3">
        <h4 className="text-sm font-semibold text-emerald-950">
          Entrada de mercancía (reposición de inventario)
        </h4>
        <p className="text-xs text-emerald-900/80">
          Stock actual: <strong>{product.stock}</strong> · Umbral mínimo:{" "}
          <strong>{product.minStock}</strong>
          {previewStock !== null ? (
            <>
              {" "}
              · Nuevo stock:{" "}
              <strong className="text-emerald-800">{previewStock} und</strong>
            </>
          ) : null}
        </p>
      </div>

      <div>
        <label
          htmlFor={`restock-qty-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Cantidad a ingresar *
        </label>
        <input
          id={`restock-qty-${product.id}`}
          name="quantity"
          type="number"
          min={1}
          step="1"
          value={quantity}
          onChange={(e) => {
            setQuantity(e.target.value);
            setError(null);
          }}
          placeholder="Ej. 20"
          className={inputClass(Boolean(error))}
        />
      </div>

      <div>
        <label
          htmlFor={`restock-note-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Proveedor / Referencia (opcional)
        </label>
        <input
          id={`restock-note-${product.id}`}
          name="note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ej. Distribuidora Central · Fact. 402"
          className={inputClass(false)}
        />
      </div>

      <div className="flex items-end gap-2">
        <button
          type="submit"
          disabled={pending}
          className="flex-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? "Guardando…" : "Guardar entrada"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Cancelar
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 sm:col-span-3"
        >
          {error}
        </div>
      ) : null}
    </form>
  );
}

function EditProductForm({
  product,
  allProducts,
  availableSuppliers,
  isAdmin,
  onCancel,
  onSuccess,
}: {
  product: CatalogProduct;
  allProducts: CatalogProduct[];
  availableSuppliers: SupplierOption[];
  isAdmin: boolean;
  onCancel: () => void;
  onSuccess: (message: string) => void;
}) {
  const [values, setValues] = useState<ProductFormValues>({
    sku: product.sku,
    name: product.name,
    category: product.category,
    salePrice: String(Number(product.salePrice)),
    costPrice: String(Number(product.costPrice)),
    discountRate: String(Number(product.discountRate ?? 0)),
    taxRate: String(Number(product.taxRate ?? 0)),
    stock: String(product.stock),
    minStock: String(product.minStock),
    expiresAt: toDateInputValue(product.expiresAt),
    active: product.active,
  });
  const [supplierIds, setSupplierIds] = useState<string[]>(
    product.supplierIds ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ProductFieldErrors>({});
  const [pending, startTransition] = useTransition();

  function updateField<K extends keyof ProductFormValues>(
    field: K,
    value: ProductFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setError(null);
    if (field in fieldErrors) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field as keyof ProductFieldErrors];
        return next;
      });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const validation = validateProductInput({
      ...values,
      discountRate: isAdmin
        ? values.discountRate
        : String(Number(product.discountRate ?? 0)),
      taxRate: isAdmin ? values.taxRate : String(Number(product.taxRate ?? 0)),
    });
    if (!validation.ok) {
      setError(validation.error);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const normalizedSku = normalizeCatalogText(validation.data.sku);
    const duplicate = allProducts.find(
      (item) =>
        item.id !== product.id &&
        normalizeCatalogText(item.sku) === normalizedSku,
    );
    if (duplicate) {
      const msg = `Ya existe otro producto registrado con el código "${validation.data.sku}".`;
      setError(msg);
      setFieldErrors({ sku: msg });
      return;
    }

    setFieldErrors({});

    const formData = new FormData();
    formData.set("id", product.id);
    formData.set("sku", values.sku);
    formData.set("name", values.name);
    formData.set("category", values.category);
    formData.set("salePrice", values.salePrice);
    formData.set("costPrice", values.costPrice);
    if (isAdmin) {
      formData.set("discountRate", values.discountRate);
      formData.set("taxRate", values.taxRate);
      formData.set("hasSuppliersField", "true");
      for (const supId of supplierIds) {
        formData.append("supplierIds", supId);
      }
    }
    formData.set("stock", values.stock);
    formData.set("minStock", values.minStock);
    formData.set("expiresAt", values.expiresAt);
    formData.set("active", values.active ? "true" : "false");

    startTransition(async () => {
      const result = await updateProduct(formData);
      if (!result.ok) {
        setError(result.error || "No se pudo actualizar el producto.");
        setFieldErrors(result.fieldErrors || {});
        return;
      }

      onSuccess(result.message || "Producto actualizado correctamente.");
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4"
    >
      <div className="sm:col-span-2 lg:col-span-4">
        <h4 className="text-sm font-semibold text-slate-900">
          Editar producto
        </h4>
      </div>

      <div>
        <label
          htmlFor={`edit-sku-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Código *
        </label>
        <input
          id={`edit-sku-${product.id}`}
          name="sku"
          value={values.sku}
          onChange={(e) => updateField("sku", e.target.value)}
          className={inputClass(Boolean(fieldErrors.sku))}
        />
        {fieldErrors.sku ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.sku}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-name-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Nombre *
        </label>
        <input
          id={`edit-name-${product.id}`}
          name="name"
          value={values.name}
          onChange={(e) => updateField("name", e.target.value)}
          className={inputClass(Boolean(fieldErrors.name))}
        />
        {fieldErrors.name ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-category-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Categoría *
        </label>
        <input
          id={`edit-category-${product.id}`}
          name="category"
          list="catalog-categories"
          value={values.category}
          onChange={(e) => updateField("category", e.target.value)}
          className={inputClass(Boolean(fieldErrors.category))}
        />
        {fieldErrors.category ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.category}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-sale-price-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Precio unitario (venta) *
        </label>
        <input
          id={`edit-sale-price-${product.id}`}
          name="salePrice"
          type="number"
          step="any"
          value={values.salePrice}
          onChange={(e) => updateField("salePrice", e.target.value)}
          className={inputClass(Boolean(fieldErrors.salePrice))}
        />
        {fieldErrors.salePrice ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.salePrice}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-cost-price-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Precio de costo
        </label>
        <input
          id={`edit-cost-price-${product.id}`}
          name="costPrice"
          type="number"
          step="any"
          value={values.costPrice}
          onChange={(e) => updateField("costPrice", e.target.value)}
          className={inputClass(Boolean(fieldErrors.costPrice))}
        />
        {fieldErrors.costPrice ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.costPrice}
          </p>
        ) : null}
      </div>

      {isAdmin ? (
        <>
          <div>
            <label
              htmlFor={`edit-discount-rate-${product.id}`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Descuento (%)
            </label>
            <input
              id={`edit-discount-rate-${product.id}`}
              name="discountRate"
              type="number"
              min={0}
              max={100}
              step="any"
              value={values.discountRate}
              onChange={(e) => updateField("discountRate", e.target.value)}
              className={inputClass(Boolean(fieldErrors.discountRate))}
            />
            {fieldErrors.discountRate ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {fieldErrors.discountRate}
              </p>
            ) : null}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-1">
              <label
                htmlFor={`edit-tax-rate-${product.id}`}
                className="block text-xs font-semibold text-slate-700"
              >
                Impuesto / IVA (%)
              </label>
              <div className="flex gap-1">
                {TAX_PRESETS.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => updateField("taxRate", String(rate))}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                      Number(values.taxRate || 0) === rate
                        ? "bg-emerald-700 text-white"
                        : "bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    {rate}%
                  </button>
                ))}
              </div>
            </div>
            <input
              id={`edit-tax-rate-${product.id}`}
              name="taxRate"
              type="number"
              min={0}
              max={100}
              step="any"
              value={values.taxRate}
              onChange={(e) => updateField("taxRate", e.target.value)}
              className={inputClass(Boolean(fieldErrors.taxRate))}
            />
            {fieldErrors.taxRate ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {fieldErrors.taxRate}
              </p>
            ) : null}
          </div>
        </>
      ) : null}

      <div>
        <label
          htmlFor={`edit-stock-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Stock actual *
        </label>
        <input
          id={`edit-stock-${product.id}`}
          name="stock"
          type="number"
          step="1"
          value={values.stock}
          onChange={(e) => updateField("stock", e.target.value)}
          className={inputClass(Boolean(fieldErrors.stock))}
        />
        {fieldErrors.stock ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.stock}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-min-stock-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Umbral mínimo
        </label>
        <input
          id={`edit-min-stock-${product.id}`}
          name="minStock"
          type="number"
          min={0}
          step="1"
          value={values.minStock}
          onChange={(e) => updateField("minStock", e.target.value)}
          className={inputClass(Boolean(fieldErrors.minStock))}
        />
        {fieldErrors.minStock ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.minStock}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-expires-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Vencimiento
        </label>
        <input
          id={`edit-expires-${product.id}`}
          name="expiresAt"
          type="date"
          value={values.expiresAt}
          onChange={(e) => updateField("expiresAt", e.target.value)}
          className={inputClass(Boolean(fieldErrors.expiresAt))}
        />
        {fieldErrors.expiresAt ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.expiresAt}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-active-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Estado
        </label>
        <select
          id={`edit-active-${product.id}`}
          name="active"
          value={values.active ? "true" : "false"}
          onChange={(e) => updateField("active", e.target.value === "true")}
          className={inputClass(false)}
        >
          <option value="true">Activo</option>
          <option value="false">Inactivo</option>
        </select>
      </div>

      {isAdmin && availableSuppliers.length > 0 ? (
        <div className="sm:col-span-2 lg:col-span-4">
          <p className="mb-1.5 text-xs font-semibold text-slate-700">
            Proveedores asignados ({supplierIds.length} seleccionados)
          </p>
          <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-white p-2.5">
            {availableSuppliers.map((sup) => {
              const checked = supplierIds.includes(sup.id);
              return (
                <label
                  key={sup.id}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                    checked
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSupplierIds((prev) =>
                        prev.includes(sup.id)
                          ? prev.filter((id) => id !== sup.id)
                          : [...prev, sup.id],
                      )
                    }
                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                  />
                  <span>
                    {sup.name}
                    {!sup.active ? " (inactivo)" : ""}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 sm:col-span-2 lg:col-span-4"
        >
          <strong className="font-semibold">Error de validación: </strong>
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 sm:col-span-2 lg:col-span-4">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-60"
        >
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </form>
  );
}

function AdjustStockForm({
  product,
  onCancel,
  onSuccess,
}: {
  product: CatalogProduct;
  onCancel: () => void;
  onSuccess: (message: string) => void;
}) {
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("ajuste");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = Number(delta.trim());
    if (
      !delta.trim() ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed === 0
    ) {
      setError("Ingresa una variación entera diferente de 0 (ej. 10 o -2).");
      return;
    }

    if (product.stock + parsed < 0) {
      setError(
        `El stock resultante no puede ser negativo (actual: ${product.stock}).`,
      );
      return;
    }

    const formData = new FormData();
    formData.set("productId", product.id);
    formData.set("delta", String(parsed));
    formData.set("reason", reason);
    formData.set("note", note);

    startTransition(async () => {
      const result = await adjustStock(formData);
      if (!result.ok) {
        setError(result.error || "No se pudo ajustar el stock.");
        return;
      }
      onSuccess(
        result.message || `Stock actualizado para "${product.name}".`,
      );
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4"
    >
      <div className="sm:col-span-4">
        <h4 className="text-sm font-semibold text-slate-900">
          Ajuste manual de stock (actual: {product.stock})
        </h4>
      </div>

      <div>
        <label
          htmlFor={`adjust-delta-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Variación (+/-) *
        </label>
        <input
          id={`adjust-delta-${product.id}`}
          name="delta"
          type="number"
          step="1"
          value={delta}
          onChange={(e) => {
            setDelta(e.target.value);
            setError(null);
          }}
          placeholder="Ej. 10 o -3"
          className={inputClass(Boolean(error))}
        />
      </div>

      <div>
        <label
          htmlFor={`adjust-reason-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Motivo
        </label>
        <select
          id={`adjust-reason-${product.id}`}
          name="reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={inputClass(false)}
        >
          <option value="ajuste">Ajuste</option>
          <option value="entrada">Entrada</option>
          <option value="merma">Merma</option>
        </select>
      </div>

      <div>
        <label
          htmlFor={`adjust-note-${product.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Nota (opcional)
        </label>
        <input
          id={`adjust-note-${product.id}`}
          name="note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ej. Conteo físico"
          className={inputClass(false)}
        />
      </div>

      <div className="flex items-end gap-2">
        <button
          type="submit"
          disabled={pending}
          className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-60"
        >
          {pending ? "Aplicando…" : "Aplicar ajuste"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Cancelar
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 sm:col-span-4"
        >
          {error}
        </div>
      ) : null}
    </form>
  );
}
