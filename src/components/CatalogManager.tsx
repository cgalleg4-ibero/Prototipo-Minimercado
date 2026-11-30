"use client";

import { FormEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { adjustStock, createProduct, updateProduct } from "@/actions/products";
import {
  type CatalogProduct,
  type ProductFieldErrors,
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
import { formatCOP, formatDateOnly } from "@/lib/format";

type ProductFormValues = {
  sku: string;
  name: string;
  category: string;
  salePrice: string;
  costPrice: string;
  discountRate: string;
  taxRate: string;
  stock: string;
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
  expiresAt: "",
  active: true,
};

const TAX_PRESETS = [0, 5, 19] as const;

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function stockBadgeClass(stock: number) {
  if (stock <= 0) return "border-red-300 bg-red-50 text-red-800";
  if (stock <= 5) return "border-amber-300 bg-amber-50 text-amber-900";
  return "border-emerald-200 bg-emerald-50 text-emerald-800";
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
  isAdmin = false,
}: {
  products: CatalogProduct[];
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [createValues, setCreateValues] =
    useState<ProductFormValues>(EMPTY_CREATE_FORM);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] =
    useState<ProductFieldErrors>({});
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [createPending, startCreateTransition] = useTransition();

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [globalSuccess, setGlobalSuccess] = useState<string | null>(null);

  const categories = useMemo(() => extractCategories(products), [products]);

  const filteredProducts = useMemo(
    () =>
      filterCatalogProducts(products, {
        query: searchQuery,
        category: selectedCategory,
      }),
    [products, searchQuery, selectedCategory],
  );

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalUnits = 0;
    let lowStockCount = 0;
    for (const product of products) {
      if (product.active) activeCount += 1;
      totalUnits += product.stock;
      if (product.active && product.stock <= 5) lowStockCount += 1;
    }
    return {
      total: products.length,
      activeCount,
      totalUnits,
      lowStockCount,
    };
  }, [products]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || selectedCategory !== "all";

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
    }
    formData.set("stock", createValues.stock);
    formData.set("expiresAt", createValues.expiresAt);

    startCreateTransition(async () => {
      const result = await createProduct(formData);
      if (!result.ok) {
        setCreateError(result.error || "No se pudo guardar el producto.");
        setCreateFieldErrors(result.fieldErrors || {});
        return;
      }

      setCreateValues(EMPTY_CREATE_FORM);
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
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Catálogo de productos
          </h1>
          <p className="mt-1 text-sm text-slate-600 sm:text-base">
            {isAdmin
              ? "Registra, edita y parametriza precios, descuentos, impuestos, stock y alertas de caducidad."
              : "Registra, edita y consulta mercancía con precios, stock actual y alertas de caducidad."}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
            Total: <strong>{stats.total}</strong>
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-800">
            Activos: <strong>{stats.activeCount}</strong>
          </span>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
            Unidades en stock: <strong>{stats.totalUnits}</strong>
          </span>
          {stats.lowStockCount > 0 ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900">
              Stock bajo: <strong>{stats.lowStockCount}</strong>
            </span>
          ) : null}
        </div>
      </header>

      {/* Formulario de registro */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Registrar nuevo producto
          </h2>
          <p className="text-xs text-slate-500">
            Los campos marcados con * son obligatorios. El precio unitario debe
            ser positivo y el código único.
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

          <div
            className={`flex items-end ${isAdmin ? "md:col-span-3" : "md:col-span-2"}`}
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

      {/* Búsqueda y filtros */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <form
          onSubmit={handleFilterSubmit}
          className="grid gap-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto]"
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
              Filtrar por categoría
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
          </p>
          {hasActiveFilters ? (
            <p className="text-emerald-800">
              Filtro activo
              {searchQuery.trim() ? ` · Búsqueda: "${searchQuery.trim()}"` : ""}
              {selectedCategory !== "all"
                ? ` · Categoría: ${selectedCategory}`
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
            const status = getExpiryStatus(product.expiresAt);
            const isEditing = editingId === product.id;
            const isAdjusting = adjustingId === product.id;
            const discountNum = Number(product.discountRate ?? 0);
            const taxNum = Number(product.taxRate ?? 0);

            return (
              <article
                key={product.id}
                className={`rounded-2xl border bg-white p-5 shadow-sm transition ${
                  product.active
                    ? "border-slate-200"
                    : "border-slate-200/80 bg-slate-50/70 opacity-85"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                        {product.sku}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {product.category}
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
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${expiryBadgeClass(status)}`}
                      >
                        {expiryLabel(status)}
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
                        Vence: <strong>{formatDateOnly(product.expiresAt)}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <span
                      className={`rounded-xl border px-3 py-1.5 text-sm font-semibold ${stockBadgeClass(product.stock)}`}
                    >
                      Stock actual: {product.stock}{" "}
                      {product.stock === 1 ? "unidad" : "unidades"}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setGlobalSuccess(null);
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
                          setAdjustingId(isAdjusting ? null : product.id);
                        }}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                      >
                        {isAdjusting ? "Cerrar ajuste" : "Ajustar stock"}
                      </button>
                    </div>
                  </div>
                </div>

                {isEditing ? (
                  <EditProductForm
                    key={`${product.id}-${product.sku}-${product.stock}-${product.salePrice}-${product.discountRate}-${product.taxRate}`}
                    product={product}
                    allProducts={products}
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
    </div>
  );
}

function EditProductForm({
  product,
  allProducts,
  isAdmin,
  onCancel,
  onSuccess,
}: {
  product: CatalogProduct;
  allProducts: CatalogProduct[];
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
    expiresAt: toDateInputValue(product.expiresAt),
    active: product.active,
  });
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
    }
    formData.set("stock", values.stock);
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
  const [reason, setReason] = useState("entrada");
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
      className="mt-4 grid gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:grid-cols-3"
    >
      <div className="sm:col-span-3">
        <h4 className="text-sm font-semibold text-emerald-950">
          Registrar movimiento de stock (actual: {product.stock})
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
          <option value="entrada">Entrada</option>
          <option value="ajuste">Ajuste</option>
          <option value="merma">Merma</option>
        </select>
      </div>

      <div className="flex items-end gap-2">
        <button
          type="submit"
          disabled={pending}
          className="flex-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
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
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 sm:col-span-3"
        >
          {error}
        </div>
      ) : null}
    </form>
  );
}
