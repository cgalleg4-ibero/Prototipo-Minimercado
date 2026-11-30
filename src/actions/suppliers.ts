"use server";

import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  products,
  stockMovements,
  supplierProducts,
  suppliers,
  supplyOrderItems,
  supplyOrders,
} from "@/lib/db/schema";
import {
  type SupplierActionState,
  type SupplyOrderLineInput,
  normalizeTaxId,
  validateSupplierInput,
  validateSupplyOrderInput,
} from "@/lib/suppliers";
import { requireAdmin } from "@/lib/session";

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

function revalidateSupplierPaths() {
  revalidatePath("/admin/proveedores");
  revalidatePath("/admin/inventario");
  revalidatePath("/admin");
  revalidatePath("/admin/reportes");
  revalidatePath("/pos");
  revalidatePath("/pos/catalogo");
  revalidatePath("/catalogo");
}

export async function createSupplier(
  formData: FormData,
): Promise<SupplierActionState> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      error: "Solo el administrador puede registrar proveedores.",
    };
  }

  const productIds = formData
    .getAll("productIds")
    .map((v) => String(v).trim())
    .filter(Boolean);

  const validation = validateSupplierInput({
    name: String(formData.get("name") ?? ""),
    taxId: String(formData.get("taxId") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    address: String(formData.get("address") ?? ""),
    contactPerson: String(formData.get("contactPerson") ?? ""),
    notes: String(formData.get("notes") ?? ""),
    productIds,
    active: true,
  });

  if (!validation.ok) {
    return {
      ok: false,
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    };
  }

  const { data } = validation;

  try {
    const existingSuppliers = await db
      .select({ id: suppliers.id, taxId: suppliers.taxId })
      .from(suppliers);

    const normalizedTarget = normalizeTaxId(data.taxId);
    const duplicate = existingSuppliers.find(
      (s) => normalizeTaxId(s.taxId) === normalizedTarget,
    );

    if (duplicate) {
      const msg = `Ya existe un proveedor registrado con el NIT/identificación "${data.taxId}".`;
      return {
        ok: false,
        error: msg,
        fieldErrors: { taxId: msg },
      };
    }

    const foundProducts = await db
      .select({ id: products.id })
      .from(products)
      .where(inArray(products.id, data.productIds));

    if (foundProducts.length !== data.productIds.length) {
      return {
        ok: false,
        error: "Algunos productos seleccionados ya no existen en el catálogo.",
        fieldErrors: {
          productIds: "Selecciona productos válidos del catálogo.",
        },
      };
    }

    const supplierId = nanoid();

    await db.transaction(async (tx) => {
      await tx.insert(suppliers).values({
        id: supplierId,
        name: data.name,
        taxId: data.taxId,
        phone: data.phone,
        email: data.email,
        address: data.address,
        contactPerson: data.contactPerson,
        notes: data.notes,
        active: true,
      });

      await tx.insert(supplierProducts).values(
        data.productIds.map((productId) => ({
          id: nanoid(),
          supplierId,
          productId,
        })),
      );
    });

    revalidateSupplierPaths();

    return {
      ok: true,
      supplierId,
      message: `Proveedor "${data.name}" registrado y asociado a ${data.productIds.length} ${data.productIds.length === 1 ? "producto" : "productos"}.`,
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const msg = `Ya existe un proveedor registrado con el NIT/identificación "${data.taxId}".`;
      return {
        ok: false,
        error: msg,
        fieldErrors: { taxId: msg },
      };
    }

    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo registrar el proveedor.",
    };
  }
}

export async function updateSupplier(
  formData: FormData,
): Promise<SupplierActionState> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      error: "Solo el administrador puede editar proveedores.",
    };
  }

  const id = String(formData.get("id") ?? "").trim();
  if (!id) {
    return { ok: false, error: "Proveedor no válido." };
  }

  const productIds = formData
    .getAll("productIds")
    .map((v) => String(v).trim())
    .filter(Boolean);

  const validation = validateSupplierInput({
    name: String(formData.get("name") ?? ""),
    taxId: String(formData.get("taxId") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    address: String(formData.get("address") ?? ""),
    contactPerson: String(formData.get("contactPerson") ?? ""),
    notes: String(formData.get("notes") ?? ""),
    productIds,
    active: String(formData.get("active") ?? "true") === "true",
  });

  if (!validation.ok) {
    return {
      ok: false,
      error: validation.error,
      fieldErrors: validation.fieldErrors,
    };
  }

  const { data } = validation;

  try {
    const [current] = await db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .limit(1);

    if (!current) {
      return { ok: false, error: "El proveedor seleccionado no existe." };
    }

    const otherSuppliers = await db
      .select({ id: suppliers.id, taxId: suppliers.taxId })
      .from(suppliers)
      .where(ne(suppliers.id, id));

    const normalizedTarget = normalizeTaxId(data.taxId);
    const duplicate = otherSuppliers.find(
      (s) => normalizeTaxId(s.taxId) === normalizedTarget,
    );

    if (duplicate) {
      const msg = `Ya existe otro proveedor registrado con el NIT/identificación "${data.taxId}".`;
      return {
        ok: false,
        error: msg,
        fieldErrors: { taxId: msg },
      };
    }

    const foundProducts = await db
      .select({ id: products.id })
      .from(products)
      .where(inArray(products.id, data.productIds));

    if (foundProducts.length !== data.productIds.length) {
      return {
        ok: false,
        error: "Algunos productos seleccionados ya no existen en el catálogo.",
        fieldErrors: {
          productIds: "Selecciona productos válidos del catálogo.",
        },
      };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(suppliers)
        .set({
          name: data.name,
          taxId: data.taxId,
          phone: data.phone,
          email: data.email,
          address: data.address,
          contactPerson: data.contactPerson,
          notes: data.notes,
          active: data.active,
        })
        .where(eq(suppliers.id, id));

      await tx
        .delete(supplierProducts)
        .where(eq(supplierProducts.supplierId, id));

      await tx.insert(supplierProducts).values(
        data.productIds.map((productId) => ({
          id: nanoid(),
          supplierId: id,
          productId,
        })),
      );
    });

    revalidateSupplierPaths();

    return {
      ok: true,
      supplierId: id,
      message: `Proveedor "${data.name}" actualizado correctamente.`,
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const msg = `Ya existe otro proveedor registrado con el NIT/identificación "${data.taxId}".`;
      return {
        ok: false,
        error: msg,
        fieldErrors: { taxId: msg },
      };
    }

    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el proveedor.",
    };
  }
}

export async function createSupplyOrder(input: {
  supplierId: string;
  notes?: string;
  items: SupplyOrderLineInput[];
}): Promise<SupplierActionState> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      error: "Solo el administrador puede crear órdenes de abastecimiento.",
    };
  }

  const validation = validateSupplyOrderInput({
    supplierId: input.supplierId,
    items: input.items,
  });

  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const { supplierId, items } = validation.data;
  const notes = String(input.notes ?? "").trim().slice(0, 300) || null;

  try {
    const [supplier] = await db
      .select({ id: suppliers.id, name: suppliers.name, active: suppliers.active })
      .from(suppliers)
      .where(eq(suppliers.id, supplierId))
      .limit(1);

    if (!supplier || !supplier.active) {
      return {
        ok: false,
        error: "El proveedor seleccionado no existe o está inactivo.",
      };
    }

    const orderId = nanoid();
    const orderNumber = `OC-${Date.now().toString().slice(-6)}`;

    await db.transaction(async (tx) => {
      await tx.insert(supplyOrders).values({
        id: orderId,
        orderNumber,
        supplierId: supplier.id,
        status: "pendiente",
        notes,
        userId: admin.userId,
      });

      await tx.insert(supplyOrderItems).values(
        items.map((item) => ({
          id: nanoid(),
          orderId,
          productId: item.productId,
          qty: item.qty,
          unitCost: item.unitCost.toFixed(2),
        })),
      );
    });

    revalidateSupplierPaths();

    return {
      ok: true,
      orderId,
      message: `Orden de abastecimiento ${orderNumber} creada para "${supplier.name}".`,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo crear la orden de abastecimiento.",
    };
  }
}

export async function receiveSupplyOrder(
  orderId: string,
): Promise<SupplierActionState> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      error: "Solo el administrador puede recibir órdenes de abastecimiento.",
    };
  }

  const id = String(orderId ?? "").trim();
  if (!id) {
    return { ok: false, error: "Orden no válida." };
  }

  try {
    const orderInfo = await db.transaction(async (tx) => {
      const [order] = await tx
        .select({
          id: supplyOrders.id,
          orderNumber: supplyOrders.orderNumber,
          status: supplyOrders.status,
          supplierName: suppliers.name,
        })
        .from(supplyOrders)
        .innerJoin(suppliers, eq(supplyOrders.supplierId, suppliers.id))
        .where(eq(supplyOrders.id, id))
        .limit(1);

      if (!order) {
        throw new Error("La orden de abastecimiento no existe.");
      }

      if (order.status !== "pendiente") {
        throw new Error("Solo se pueden recibir órdenes en estado pendiente.");
      }

      const items = await tx
        .select({
          productId: supplyOrderItems.productId,
          qty: supplyOrderItems.qty,
        })
        .from(supplyOrderItems)
        .where(eq(supplyOrderItems.orderId, id));

      for (const item of items) {
        await tx.execute(sql`
          UPDATE products
          SET stock = stock + ${item.qty}
          WHERE id = ${item.productId}
        `);

        await tx.insert(stockMovements).values({
          id: nanoid(),
          productId: item.productId,
          delta: item.qty,
          reason: "entrada",
          note: `Orden ${order.orderNumber} · ${order.supplierName}`,
          userId: admin.userId,
        });
      }

      await tx
        .update(supplyOrders)
        .set({
          status: "recibida",
          receivedAt: new Date(),
        })
        .where(and(eq(supplyOrders.id, id), eq(supplyOrders.status, "pendiente")));

      return order;
    });

    revalidateSupplierPaths();

    return {
      ok: true,
      orderId: id,
      message: `Orden ${orderInfo.orderNumber} recibida. Se sumaron las unidades al inventario y se registró el historial.`,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo recibir la orden de abastecimiento.",
    };
  }
}

export async function cancelSupplyOrder(
  orderId: string,
): Promise<SupplierActionState> {
  const admin = await requireAdmin();
  if (!admin) {
    return {
      ok: false,
      error: "Solo el administrador puede cancelar órdenes.",
    };
  }

  const id = String(orderId ?? "").trim();
  if (!id) {
    return { ok: false, error: "Orden no válida." };
  }

  try {
    await db
      .update(supplyOrders)
      .set({ status: "cancelada" })
      .where(and(eq(supplyOrders.id, id), eq(supplyOrders.status, "pendiente")));

    revalidateSupplierPaths();

    return {
      ok: true,
      orderId: id,
      message: "Orden de abastecimiento cancelada.",
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo cancelar la orden.",
    };
  }
}
