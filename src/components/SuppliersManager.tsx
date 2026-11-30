"use client";

import { FormEvent, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  cancelSupplyOrder,
  createSupplier,
  createSupplyOrder,
  receiveSupplyOrder,
  updateSupplier,
} from "@/actions/suppliers";
import { normalizeCatalogText } from "@/lib/catalog";
import { formatCOP, formatDate } from "@/lib/format";
import {
  getStockStatus,
  stockStatusBadgeClass,
  stockStatusLabel,
} from "@/lib/stock";
import {
  type SupplierFieldErrors,
  type SupplierLinkedProduct,
  type SupplierRecord,
  type SupplyOrderRecord,
  filterSuppliers,
  normalizeTaxId,
  supplyOrderStatusBadgeClass,
  supplyOrderStatusLabel,
  validateSupplierInput,
  validateSupplyOrderInput,
} from "@/lib/suppliers";

type SupplierFormValues = {
  name: string;
  taxId: string;
  phone: string;
  email: string;
  address: string;
  contactPerson: string;
  notes: string;
  productIds: string[];
  active: boolean;
};

const EMPTY_SUPPLIER_FORM: SupplierFormValues = {
  name: "",
  taxId: "",
  phone: "",
  email: "",
  address: "",
  contactPerson: "",
  notes: "",
  productIds: [],
  active: true,
};

function inputClass(hasError?: boolean) {
  return `w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:ring-2 ${
    hasError
      ? "border-red-400 bg-red-50/40 text-slate-900 ring-red-200"
      : "border-slate-300 bg-white text-slate-900 ring-emerald-500/40 focus:border-emerald-600"
  }`;
}

export function SuppliersManager({
  suppliers,
  products,
  orders,
}: {
  suppliers: SupplierRecord[];
  products: SupplierLinkedProduct[];
  orders: SupplyOrderRecord[];
}) {
  const router = useRouter();
  const [createValues, setCreateValues] =
    useState<SupplierFormValues>(EMPTY_SUPPLIER_FORM);
  const [createProductSearch, setCreateProductSearch] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] =
    useState<SupplierFieldErrors>({});
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);
  const [createPending, startCreateTransition] = useTransition();

  const [searchQuery, setSearchQuery] = useState("");
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [orderingSupplierId, setOrderingSupplierId] = useState<string | null>(
    null,
  );
  const [globalMessage, setGlobalMessage] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [orderActionPending, startOrderActionTransition] = useTransition();

  const filteredSuppliers = useMemo(
    () => filterSuppliers(suppliers, searchQuery),
    [suppliers, searchQuery],
  );

  const filteredCreateProducts = useMemo(() => {
    const q = normalizeCatalogText(createProductSearch);
    if (!q) return products;
    return products.filter(
      (p) =>
        normalizeCatalogText(p.name).includes(q) ||
        normalizeCatalogText(p.sku).includes(q) ||
        normalizeCatalogText(p.category).includes(q),
    );
  }, [products, createProductSearch]);

  const stats = useMemo(() => {
    const activeCount = suppliers.filter((s) => s.active).length;
    const coveredProductIds = new Set<string>();
    for (const s of suppliers) {
      if (!s.active) continue;
      for (const p of s.products) {
        coveredProductIds.add(p.id);
      }
    }
    const pendingOrders = orders.filter((o) => o.status === "pendiente").length;
    return {
      total: suppliers.length,
      activeCount,
      coveredProducts: coveredProductIds.size,
      pendingOrders,
    };
  }, [suppliers, orders]);

  function updateCreateField<K extends keyof SupplierFormValues>(
    field: K,
    value: SupplierFormValues[K],
  ) {
    setCreateValues((prev) => ({ ...prev, [field]: value }));
    setCreateError(null);
    setCreateSuccess(null);
    if (field in createFieldErrors) {
      setCreateFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field as keyof SupplierFieldErrors];
        return next;
      });
    }
  }

  function toggleCreateProduct(productId: string) {
    setCreateValues((prev) => {
      const exists = prev.productIds.includes(productId);
      return {
        ...prev,
        productIds: exists
          ? prev.productIds.filter((id) => id !== productId)
          : [...prev.productIds, productId],
      };
    });
    setCreateError(null);
    setCreateSuccess(null);
    if (createFieldErrors.productIds) {
      setCreateFieldErrors((prev) => {
        const next = { ...prev };
        delete next.productIds;
        return next;
      });
    }
  }

  function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreateSuccess(null);
    setGlobalMessage(null);
    setGlobalError(null);

    const validation = validateSupplierInput(createValues);
    if (!validation.ok) {
      setCreateError(validation.error);
      setCreateFieldErrors(validation.fieldErrors);
      return;
    }

    const normalizedTax = normalizeTaxId(validation.data.taxId);
    const duplicate = suppliers.find(
      (s) => normalizeTaxId(s.taxId) === normalizedTax,
    );
    if (duplicate) {
      const msg = `Ya existe un proveedor registrado con el NIT/identificación "${validation.data.taxId}".`;
      setCreateError(msg);
      setCreateFieldErrors({ taxId: msg });
      return;
    }

    setCreateFieldErrors({});

    const formData = new FormData();
    formData.set("name", createValues.name);
    formData.set("taxId", createValues.taxId);
    formData.set("phone", createValues.phone);
    formData.set("email", createValues.email);
    formData.set("address", createValues.address);
    formData.set("contactPerson", createValues.contactPerson);
    formData.set("notes", createValues.notes);
    for (const productId of createValues.productIds) {
      formData.append("productIds", productId);
    }

    startCreateTransition(async () => {
      const result = await createSupplier(formData);
      if (!result.ok) {
        setCreateError(result.error || "No se pudo registrar el proveedor.");
        setCreateFieldErrors(result.fieldErrors || {});
        return;
      }

      setCreateValues(EMPTY_SUPPLIER_FORM);
      setCreateProductSearch("");
      setCreateFieldErrors({});
      setCreateError(null);
      setCreateSuccess(result.message || "Proveedor registrado correctamente.");
      router.refresh();
    });
  }

  function handleReceiveOrder(orderId: string) {
    setGlobalError(null);
    setGlobalMessage(null);
    startOrderActionTransition(async () => {
      const res = await receiveSupplyOrder(orderId);
      if (!res.ok) {
        setGlobalError(res.error || "No se pudo recibir la orden.");
        return;
      }
      setGlobalMessage(res.message || "Orden recibida correctamente.");
      router.refresh();
    });
  }

  function handleCancelOrder(orderId: string) {
    setGlobalError(null);
    setGlobalMessage(null);
    startOrderActionTransition(async () => {
      const res = await cancelSupplyOrder(orderId);
      if (!res.ok) {
        setGlobalError(res.error || "No se pudo cancelar la orden.");
        return;
      }
      setGlobalMessage(res.message || "Orden cancelada.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 sm:text-3xl">
            Proveedores y abastecimiento
          </h1>
          <p className="mt-1 text-sm text-slate-600 sm:text-base">
            Registra proveedores, asócialos a los productos que suministran y
            gestiona órdenes de abastecimiento.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
            Proveedores: <strong>{stats.total}</strong>
          </span>
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-emerald-800">
            Activos: <strong>{stats.activeCount}</strong>
          </span>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
            Productos cubiertos: <strong>{stats.coveredProducts}</strong>
          </span>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-900">
            Órdenes pendientes: <strong>{stats.pendingOrders}</strong>
          </span>
        </div>
      </header>

      {/* Formulario de registro de proveedor */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Registrar nuevo proveedor
          </h2>
          <p className="text-xs text-slate-500">
            Completa los datos obligatorios (*) y selecciona al menos un
            producto suministrado.
          </p>
        </div>

        <form
          onSubmit={handleCreateSubmit}
          noValidate
          className="grid gap-4 md:grid-cols-3"
        >
          <div>
            <label
              htmlFor="supplier-name"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Nombre o razón social *
            </label>
            <input
              id="supplier-name"
              name="name"
              value={createValues.name}
              onChange={(e) => updateCreateField("name", e.target.value)}
              placeholder="Ej. Distribuidora Lácteos del Valle S.A.S."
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
              htmlFor="supplier-tax-id"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              NIT / Identificación *
            </label>
            <input
              id="supplier-tax-id"
              name="taxId"
              value={createValues.taxId}
              onChange={(e) => updateCreateField("taxId", e.target.value)}
              placeholder="Ej. 900123456-7"
              aria-invalid={Boolean(createFieldErrors.taxId)}
              className={inputClass(Boolean(createFieldErrors.taxId))}
            />
            {createFieldErrors.taxId ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.taxId}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="supplier-phone"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Teléfono *
            </label>
            <input
              id="supplier-phone"
              name="phone"
              type="tel"
              value={createValues.phone}
              onChange={(e) => updateCreateField("phone", e.target.value)}
              placeholder="Ej. 300 456 7890"
              aria-invalid={Boolean(createFieldErrors.phone)}
              className={inputClass(Boolean(createFieldErrors.phone))}
            />
            {createFieldErrors.phone ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.phone}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="supplier-contact"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Persona de contacto (opcional)
            </label>
            <input
              id="supplier-contact"
              name="contactPerson"
              value={createValues.contactPerson}
              onChange={(e) =>
                updateCreateField("contactPerson", e.target.value)
              }
              placeholder="Ej. Carlos Mendoza"
              className={inputClass(false)}
            />
          </div>

          <div>
            <label
              htmlFor="supplier-email"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Correo electrónico (opcional)
            </label>
            <input
              id="supplier-email"
              name="email"
              type="email"
              value={createValues.email}
              onChange={(e) => updateCreateField("email", e.target.value)}
              placeholder="Ej. pedidos@distribuidora.co"
              aria-invalid={Boolean(createFieldErrors.email)}
              className={inputClass(Boolean(createFieldErrors.email))}
            />
            {createFieldErrors.email ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.email}
              </p>
            ) : null}
          </div>

          <div>
            <label
              htmlFor="supplier-address"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Dirección / Ciudad (opcional)
            </label>
            <input
              id="supplier-address"
              name="address"
              value={createValues.address}
              onChange={(e) => updateCreateField("address", e.target.value)}
              placeholder="Ej. Cra 15 # 24-30, Bogotá"
              className={inputClass(false)}
            />
          </div>

          <div className="md:col-span-3">
            <label
              htmlFor="supplier-notes"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Notas de entrega / condiciones (opcional)
            </label>
            <input
              id="supplier-notes"
              name="notes"
              value={createValues.notes}
              onChange={(e) => updateCreateField("notes", e.target.value)}
              placeholder="Ej. Entregas martes y viernes · Pedido mínimo 10 unidades"
              className={inputClass(false)}
            />
          </div>

          {/* Selector de productos suministrados */}
          <div className="md:col-span-3">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Productos suministrados * ({createValues.productIds.length}{" "}
                seleccionados)
              </span>
              <input
                type="search"
                value={createProductSearch}
                onChange={(e) => setCreateProductSearch(e.target.value)}
                placeholder="Filtrar productos del catálogo…"
                aria-label="Filtrar productos para asociar al proveedor"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1 text-xs outline-none focus:border-emerald-600 sm:w-64"
              />
            </div>

            {products.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs text-slate-600">
                No hay productos registrados en el catálogo todavía. Registra
                productos en <strong>Catálogo / Inventario</strong> para poder
                asociarlos.
              </p>
            ) : (
              <div
                className={`grid max-h-52 gap-2 overflow-y-auto rounded-xl border p-3 sm:grid-cols-2 lg:grid-cols-3 ${
                  createFieldErrors.productIds
                    ? "border-red-400 bg-red-50/30"
                    : "border-slate-200 bg-slate-50/60"
                }`}
              >
                {filteredCreateProducts.map((product) => {
                  const checked = createValues.productIds.includes(product.id);
                  const stockStatus = getStockStatus(
                    product.stock,
                    product.minStock,
                  );
                  return (
                    <label
                      key={product.id}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition ${
                        checked
                          ? "border-emerald-500 bg-emerald-50/80 text-emerald-950"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCreateProduct(product.id)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-slate-900">
                          {product.name}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="font-mono">{product.sku}</span>
                          <span>·</span>
                          <span>Stock: {product.stock}</span>
                          {stockStatus !== "ok" ? (
                            <span
                              className={`rounded px-1 py-0.5 text-[10px] font-semibold ${stockStatusBadgeClass(stockStatus)}`}
                            >
                              {stockStatusLabel(stockStatus)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {createFieldErrors.productIds ? (
              <p className="mt-1 text-xs font-medium text-red-600">
                {createFieldErrors.productIds}
              </p>
            ) : null}
          </div>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={createPending}
              className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:px-6"
            >
              {createPending ? "Guardando proveedor…" : "Guardar proveedor"}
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
      </section>

      {/* Buscador de proveedores */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar proveedor por nombre, NIT, teléfono, contacto o producto suministrado…"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none ring-emerald-500/40 focus:border-emerald-600 focus:ring-2"
          />
          <p className="shrink-0 text-xs text-slate-500">
            Mostrando <strong>{filteredSuppliers.length}</strong> de{" "}
            <strong>{suppliers.length}</strong>
          </p>
        </div>
      </section>

      {globalError ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {globalError}
        </div>
      ) : null}

      {globalMessage ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {globalMessage}
        </div>
      ) : null}

      {/* Listado de proveedores */}
      <section className="space-y-3">
        {!filteredSuppliers.length ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
            {suppliers.length === 0
              ? "Todavía no hay proveedores registrados. Registra el primero arriba para asociarlo a los productos del minimercado."
              : "No se encontraron proveedores para esa búsqueda."}
          </div>
        ) : (
          filteredSuppliers.map((supplier) => {
            const isViewing = viewingId === supplier.id;
            const isEditing = editingId === supplier.id;
            const isOrdering = orderingSupplierId === supplier.id;
            const supplierOrders = orders.filter(
              (o) => o.supplierId === supplier.id,
            );

            return (
              <article
                key={supplier.id}
                className={`rounded-2xl border bg-white p-5 shadow-sm transition ${
                  supplier.active
                    ? "border-slate-200"
                    : "border-slate-200/80 bg-slate-50/70 opacity-85"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                        NIT: {supplier.taxId}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          supplier.active
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-slate-300 bg-slate-200 text-slate-700"
                        }`}
                      >
                        {supplier.active ? "Activo" : "Inactivo"}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                        {supplier.products.length}{" "}
                        {supplier.products.length === 1
                          ? "producto asociado"
                          : "productos asociados"}
                      </span>
                    </div>

                    <h3 className="text-lg font-semibold text-slate-900">
                      {supplier.name}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                      <a
                        href={`tel:${supplier.phone}`}
                        className="font-medium text-emerald-800 hover:underline"
                      >
                        Tel: {supplier.phone}
                      </a>
                      {supplier.contactPerson ? (
                        <span>
                          Contacto: <strong>{supplier.contactPerson}</strong>
                        </span>
                      ) : null}
                      {supplier.email ? (
                        <a
                          href={`mailto:${supplier.email}`}
                          className="text-slate-700 hover:underline"
                        >
                          {supplier.email}
                        </a>
                      ) : null}
                      {supplier.address ? (
                        <span>{supplier.address}</span>
                      ) : null}
                    </div>

                    {/* Resumen rápido de productos asociados */}
                    {supplier.products.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {supplier.products.map((prod) => {
                          const stockStatus = getStockStatus(
                            prod.stock,
                            prod.minStock,
                          );
                          return (
                            <span
                              key={prod.id}
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                                stockStatus === "ok"
                                  ? "border-slate-200 bg-slate-50 text-slate-700"
                                  : stockStatusBadgeClass(stockStatus)
                              }`}
                            >
                              <span>{prod.name}</span>
                              <span className="text-[11px] opacity-80">
                                ({prod.stock} und)
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalMessage(null);
                        setGlobalError(null);
                        setEditingId(null);
                        setOrderingSupplierId(null);
                        setViewingId(isViewing ? null : supplier.id);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      {isViewing ? "Ocultar ficha" : "Ver ficha"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalMessage(null);
                        setGlobalError(null);
                        setViewingId(null);
                        setOrderingSupplierId(null);
                        setEditingId(isEditing ? null : supplier.id);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      {isEditing ? "Cerrar edición" : "Editar"}
                    </button>
                    {supplier.active && supplier.products.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setGlobalMessage(null);
                          setGlobalError(null);
                          setViewingId(null);
                          setEditingId(null);
                          setOrderingSupplierId(
                            isOrdering ? null : supplier.id,
                          );
                        }}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800"
                      >
                        {isOrdering ? "Cerrar orden" : "Nueva orden"}
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Ficha detallada del proveedor */}
                {isViewing ? (
                  <div className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                    <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          NIT / Identificación
                        </p>
                        <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
                          {supplier.taxId}
                        </p>
                      </div>
                      <div>
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          Teléfono
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-emerald-800">
                          {supplier.phone}
                        </p>
                      </div>
                      <div>
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          Contacto / Correo
                        </p>
                        <p className="mt-0.5 text-sm text-slate-800">
                          {supplier.contactPerson || "—"}
                          {supplier.email ? ` · ${supplier.email}` : ""}
                        </p>
                      </div>
                      <div>
                        <p className="font-semibold uppercase tracking-wide text-slate-400">
                          Dirección
                        </p>
                        <p className="mt-0.5 text-sm text-slate-800">
                          {supplier.address || "—"}
                        </p>
                      </div>
                    </div>

                    {supplier.notes ? (
                      <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                        <strong className="text-slate-900">Notas: </strong>
                        {supplier.notes}
                      </div>
                    ) : null}

                    <div>
                      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Productos asociados ({supplier.products.length})
                      </h4>
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="min-w-full text-left text-xs">
                          <thead className="border-b bg-slate-50 text-slate-500">
                            <tr>
                              <th className="px-3 py-2">Código</th>
                              <th className="px-3 py-2">Producto</th>
                              <th className="px-3 py-2">Categoría</th>
                              <th className="px-3 py-2">Costo ref.</th>
                              <th className="px-3 py-2">Stock actual</th>
                              <th className="px-3 py-2">Estado stock</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {supplier.products.map((prod) => {
                              const stockStatus = getStockStatus(
                                prod.stock,
                                prod.minStock,
                              );
                              return (
                                <tr key={prod.id}>
                                  <td className="px-3 py-2 font-mono text-slate-600">
                                    {prod.sku}
                                  </td>
                                  <td className="px-3 py-2 font-medium text-slate-900">
                                    {prod.name}
                                  </td>
                                  <td className="px-3 py-2 text-slate-600">
                                    {prod.category}
                                  </td>
                                  <td className="px-3 py-2 text-slate-700">
                                    {formatCOP(prod.costPrice)}
                                  </td>
                                  <td className="px-3 py-2 font-semibold text-slate-900">
                                    {prod.stock} und (mín. {prod.minStock})
                                  </td>
                                  <td className="px-3 py-2">
                                    <span
                                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${stockStatusBadgeClass(stockStatus)}`}
                                    >
                                      {stockStatusLabel(stockStatus)}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {supplierOrders.length > 0 ? (
                      <div>
                        <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Órdenes recientes ({supplierOrders.length})
                        </h4>
                        <ul className="space-y-1.5 text-xs">
                          {supplierOrders.slice(0, 5).map((ord) => (
                            <li
                              key={ord.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                            >
                              <span className="font-mono font-semibold text-slate-900">
                                {ord.orderNumber}
                              </span>
                              <span className="text-slate-600">
                                {formatDate(ord.createdAt)} ·{" "}
                                {ord.items.reduce((s, i) => s + i.qty, 0)} und
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${supplyOrderStatusBadgeClass(ord.status)}`}
                              >
                                {supplyOrderStatusLabel(ord.status)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Formulario de edición del proveedor */}
                {isEditing ? (
                  <EditSupplierForm
                    key={`${supplier.id}-${supplier.taxId}-${supplier.phone}-${supplier.products.length}`}
                    supplier={supplier}
                    allSuppliers={suppliers}
                    allProducts={products}
                    onCancel={() => setEditingId(null)}
                    onSuccess={(message) => {
                      setEditingId(null);
                      setGlobalMessage(message);
                      router.refresh();
                    }}
                  />
                ) : null}

                {/* Formulario de nueva orden de abastecimiento */}
                {isOrdering ? (
                  <CreateSupplyOrderForm
                    supplier={supplier}
                    onCancel={() => setOrderingSupplierId(null)}
                    onSuccess={(message) => {
                      setOrderingSupplierId(null);
                      setGlobalMessage(message);
                      router.refresh();
                    }}
                  />
                ) : null}
              </article>
            );
          })
        )}
      </section>

      {/* Sección de órdenes de abastecimiento */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-slate-900">
            Órdenes de abastecimiento
          </h2>
          <p className="text-xs text-slate-500">
            Al marcar una orden como recibida, el sistema suma automáticamente
            las cantidades al stock y registra la entrada en el historial de
            inventario.
          </p>
        </div>

        {!orders.length ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            Aún no hay órdenes de abastecimiento registradas. Usa el botón{" "}
            <strong>Nueva orden</strong> en cualquier proveedor activo.
          </p>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const totalQty = order.items.reduce((sum, i) => sum + i.qty, 0);
              const totalCost = order.items.reduce(
                (sum, i) => sum + Number(i.unitCost) * i.qty,
                0,
              );

              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-800">
                          {order.orderNumber}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${supplyOrderStatusBadgeClass(order.status)}`}
                        >
                          {supplyOrderStatusLabel(order.status)}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDate(order.createdAt)} · {order.userName}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900">
                        {order.supplierName}
                      </p>
                      <p className="text-xs text-slate-600">
                        {totalQty} {totalQty === 1 ? "unidad" : "unidades"} ·
                        Costo estimado: <strong>{formatCOP(totalCost)}</strong>
                        {order.receivedAt
                          ? ` · Recibida: ${formatDate(order.receivedAt)}`
                          : ""}
                      </p>
                      {order.notes ? (
                        <p className="text-xs text-slate-500">
                          Nota: {order.notes}
                        </p>
                      ) : null}
                    </div>

                    {order.status === "pendiente" ? (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={orderActionPending}
                          onClick={() => handleReceiveOrder(order.id)}
                          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-60"
                        >
                          Marcar recibida (+stock)
                        </button>
                        <button
                          type="button"
                          disabled={orderActionPending}
                          onClick={() => handleCancelOrder(order.id)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200/80 pt-2.5">
                    {order.items.map((item) => (
                      <span
                        key={item.id}
                        className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"
                      >
                        <strong>{item.qty}x</strong> {item.productName}{" "}
                        <span className="text-slate-400">
                          ({formatCOP(item.unitCost)} c/u)
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function EditSupplierForm({
  supplier,
  allSuppliers,
  allProducts,
  onCancel,
  onSuccess,
}: {
  supplier: SupplierRecord;
  allSuppliers: SupplierRecord[];
  allProducts: SupplierLinkedProduct[];
  onCancel: () => void;
  onSuccess: (message: string) => void;
}) {
  const [values, setValues] = useState<SupplierFormValues>({
    name: supplier.name,
    taxId: supplier.taxId,
    phone: supplier.phone,
    email: supplier.email ?? "",
    address: supplier.address ?? "",
    contactPerson: supplier.contactPerson ?? "",
    notes: supplier.notes ?? "",
    productIds: supplier.products.map((p) => p.id),
    active: supplier.active,
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SupplierFieldErrors>({});
  const [pending, startTransition] = useTransition();

  function updateField<K extends keyof SupplierFormValues>(
    field: K,
    value: SupplierFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
    setError(null);
    if (field in fieldErrors) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field as keyof SupplierFieldErrors];
        return next;
      });
    }
  }

  function toggleProduct(productId: string) {
    setValues((prev) => {
      const exists = prev.productIds.includes(productId);
      return {
        ...prev,
        productIds: exists
          ? prev.productIds.filter((id) => id !== productId)
          : [...prev.productIds, productId],
      };
    });
    setError(null);
    if (fieldErrors.productIds) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.productIds;
        return next;
      });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const validation = validateSupplierInput(values);
    if (!validation.ok) {
      setError(validation.error);
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const normalizedTax = normalizeTaxId(validation.data.taxId);
    const duplicate = allSuppliers.find(
      (s) =>
        s.id !== supplier.id && normalizeTaxId(s.taxId) === normalizedTax,
    );
    if (duplicate) {
      const msg = `Ya existe otro proveedor registrado con el NIT/identificación "${validation.data.taxId}".`;
      setError(msg);
      setFieldErrors({ taxId: msg });
      return;
    }

    setFieldErrors({});

    const formData = new FormData();
    formData.set("id", supplier.id);
    formData.set("name", values.name);
    formData.set("taxId", values.taxId);
    formData.set("phone", values.phone);
    formData.set("email", values.email);
    formData.set("address", values.address);
    formData.set("contactPerson", values.contactPerson);
    formData.set("notes", values.notes);
    formData.set("active", values.active ? "true" : "false");
    for (const productId of values.productIds) {
      formData.append("productIds", productId);
    }

    startTransition(async () => {
      const result = await updateSupplier(formData);
      if (!result.ok) {
        setError(result.error || "No se pudo actualizar el proveedor.");
        setFieldErrors(result.fieldErrors || {});
        return;
      }

      onSuccess(result.message || "Proveedor actualizado correctamente.");
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      <div className="sm:col-span-2 lg:col-span-3">
        <h4 className="text-sm font-semibold text-slate-900">
          Editar proveedor
        </h4>
      </div>

      <div>
        <label
          htmlFor={`edit-sup-name-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Nombre o razón social *
        </label>
        <input
          id={`edit-sup-name-${supplier.id}`}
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
          htmlFor={`edit-sup-tax-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          NIT / Identificación *
        </label>
        <input
          id={`edit-sup-tax-${supplier.id}`}
          value={values.taxId}
          onChange={(e) => updateField("taxId", e.target.value)}
          className={inputClass(Boolean(fieldErrors.taxId))}
        />
        {fieldErrors.taxId ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.taxId}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-sup-phone-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Teléfono *
        </label>
        <input
          id={`edit-sup-phone-${supplier.id}`}
          value={values.phone}
          onChange={(e) => updateField("phone", e.target.value)}
          className={inputClass(Boolean(fieldErrors.phone))}
        />
        {fieldErrors.phone ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.phone}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-sup-contact-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Persona de contacto
        </label>
        <input
          id={`edit-sup-contact-${supplier.id}`}
          value={values.contactPerson}
          onChange={(e) => updateField("contactPerson", e.target.value)}
          className={inputClass(false)}
        />
      </div>

      <div>
        <label
          htmlFor={`edit-sup-email-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Correo electrónico
        </label>
        <input
          id={`edit-sup-email-${supplier.id}`}
          type="email"
          value={values.email}
          onChange={(e) => updateField("email", e.target.value)}
          className={inputClass(Boolean(fieldErrors.email))}
        />
        {fieldErrors.email ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.email}
          </p>
        ) : null}
      </div>

      <div>
        <label
          htmlFor={`edit-sup-address-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Dirección / Ciudad
        </label>
        <input
          id={`edit-sup-address-${supplier.id}`}
          value={values.address}
          onChange={(e) => updateField("address", e.target.value)}
          className={inputClass(false)}
        />
      </div>

      <div className="sm:col-span-2">
        <label
          htmlFor={`edit-sup-notes-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Notas
        </label>
        <input
          id={`edit-sup-notes-${supplier.id}`}
          value={values.notes}
          onChange={(e) => updateField("notes", e.target.value)}
          className={inputClass(false)}
        />
      </div>

      <div>
        <label
          htmlFor={`edit-sup-active-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Estado
        </label>
        <select
          id={`edit-sup-active-${supplier.id}`}
          value={values.active ? "true" : "false"}
          onChange={(e) => updateField("active", e.target.value === "true")}
          className={inputClass(false)}
        >
          <option value="true">Activo</option>
          <option value="false">Inactivo</option>
        </select>
      </div>

      <div className="sm:col-span-2 lg:col-span-3">
        <p className="mb-1.5 text-xs font-semibold text-slate-700">
          Productos suministrados * ({values.productIds.length} seleccionados)
        </p>
        <div
          className={`grid max-h-44 gap-2 overflow-y-auto rounded-lg border p-2.5 sm:grid-cols-2 lg:grid-cols-3 ${
            fieldErrors.productIds
              ? "border-red-400 bg-red-50/30"
              : "border-slate-200 bg-white"
          }`}
        >
          {allProducts.map((product) => {
            const checked = values.productIds.includes(product.id);
            return (
              <label
                key={product.id}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-xs ${
                  checked
                    ? "border-emerald-500 bg-emerald-50 text-emerald-950"
                    : "border-slate-200 bg-white text-slate-700"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleProduct(product.id)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-700"
                />
                <span className="truncate font-medium">
                  {product.name}{" "}
                  <span className="font-mono text-[10px] text-slate-400">
                    ({product.sku})
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        {fieldErrors.productIds ? (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.productIds}
          </p>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 sm:col-span-2 lg:col-span-3"
        >
          <strong className="font-semibold">Error de validación: </strong>
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 sm:col-span-2 lg:col-span-3">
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

function CreateSupplyOrderForm({
  supplier,
  onCancel,
  onSuccess,
}: {
  supplier: SupplierRecord;
  onCancel: () => void;
  onSuccess: (message: string) => void;
}) {
  const [quantities, setQuantities] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const p of supplier.products) {
      const status = getStockStatus(p.stock, p.minStock);
      // Sugerir reposición automática para productos con stock crítico/agotado
      initial[p.id] =
        status !== "ok" ? String(Math.max(10, p.minStock * 2 - p.stock)) : "0";
    }
    return initial;
  });
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const items = supplier.products
      .map((p) => ({
        productId: p.id,
        qty: Number((quantities[p.id] ?? "0").trim() || "0"),
        unitCost: Number(p.costPrice),
      }))
      .filter((item) => item.qty > 0);

    const validation = validateSupplyOrderInput({
      supplierId: supplier.id,
      items,
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    startTransition(async () => {
      const res = await createSupplyOrder({
        supplierId: supplier.id,
        notes,
        items: validation.data.items,
      });

      if (!res.ok) {
        setError(res.error || "No se pudo crear la orden.");
        return;
      }

      onSuccess(res.message || "Orden de abastecimiento creada.");
    });
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-4 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4"
    >
      <div>
        <h4 className="text-sm font-semibold text-emerald-950">
          Nueva orden de abastecimiento — {supplier.name}
        </h4>
        <p className="text-xs text-emerald-900/80">
          Indica las cantidades a solicitar por producto (los artículos en stock
          crítico vienen pre-sugeridos).
        </p>
      </div>

      <div className="space-y-2">
        {supplier.products.map((prod) => {
          const stockStatus = getStockStatus(prod.stock, prod.minStock);
          return (
            <div
              key={prod.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-3 py-2 text-xs"
            >
              <div>
                <p className="font-semibold text-slate-900">{prod.name}</p>
                <p className="text-slate-500">
                  {prod.sku} · Stock actual: <strong>{prod.stock}</strong> (mín.{" "}
                  {prod.minStock}) · Costo ref. {formatCOP(prod.costPrice)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {stockStatus !== "ok" ? (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${stockStatusBadgeClass(stockStatus)}`}
                  >
                    {stockStatusLabel(stockStatus)}
                  </span>
                ) : null}
                <input
                  type="number"
                  min={0}
                  step={1}
                  aria-label={`Cantidad a pedir de ${prod.name}`}
                  value={quantities[prod.id] ?? "0"}
                  onChange={(e) =>
                    setQuantities((prev) => ({
                      ...prev,
                      [prod.id]: e.target.value,
                    }))
                  }
                  className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center text-sm font-semibold text-slate-900 outline-none focus:border-emerald-600"
                />
              </div>
            </div>
          );
        })}
      </div>

      <div>
        <label
          htmlFor={`order-note-${supplier.id}`}
          className="mb-1 block text-xs font-semibold text-slate-700"
        >
          Nota de la orden (opcional)
        </label>
        <input
          id={`order-note-${supplier.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ej. Entrega solicitada para el lunes en la mañana"
          className={inputClass(false)}
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {pending ? "Creando orden…" : "Crear orden de abastecimiento"}
        </button>
      </div>
    </form>
  );
}
