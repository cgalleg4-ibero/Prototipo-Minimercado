"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import {
  type ProductActionState,
  validateProductInput,
} from "@/lib/catalog";
import { db } from "@/lib/db";
import { products, stockMovements, supplierProducts } from "@/lib/db/schema";
import { canAccessCatalog } from "@/lib/permissions";
import { requireSession } from "@/lib/session";

function isUniqueConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: string; cause?: { code?: string } };
  return err.code === "23505" || err.cause?.code === "23505";
}

function revalidateCatalogPaths() {
  revalidatePath("/admin/inventario");
  revalidatePath("/admin/proveedores");
  revalidatePath("/admin");
  revalidatePath("/admin/reportes");
  revalidatePath("/pos");
  revalidatePath("/pos/catalogo");
  revalidatePath("/catalogo");
}

function cleanNote(raw: FormDataEntryValue | null): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 200);
}

export async function createProduct(
  formData: FormData,
): Promise<ProductActionState> {
  const session = await requireSession();
  if (!session || !canAccessCatalog(session.role)) {
    return {
      ok: false,
      error: "No tienes permisos para registrar productos en el catálogo.",
    };
  }

  const isAdmin = session.role === "admin";

  const validation = validateProductInput({
    sku: String(formData.get("sku") ?? ""),
    name: String(formData.get("name") ?? ""),
    category: String(formData.get("category") ?? ""),
    salePrice: String(formData.get("salePrice") ?? ""),
    costPrice: String(formData.get("costPrice") ?? ""),
    discountRate: isAdmin ? String(formData.get("discountRate") ?? "0") : "0",
    taxRate: isAdmin ? String(formData.get("taxRate") ?? "0") : "0",
    stock: String(formData.get("stock") ?? ""),
    minStock: String(formData.get("minStock") ?? ""),
    expiresAt: String(formData.get("expiresAt") ?? ""),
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
    const [existing] = await db
      .select({ id: products.id, sku: products.sku })
      .from(products)
      .where(sql`lower(${products.sku}) = lower(${data.sku})`)
      .limit(1);

    if (existing) {
      const message = `Ya existe un producto registrado con el código "${data.sku}".`;
      return {
        ok: false,
        error: message,
        fieldErrors: { sku: message },
      };
    }

    const id = nanoid();
    const supplierIds = isAdmin
      ? Array.from(
          new Set(
            formData
              .getAll("supplierIds")
              .map((v) => String(v).trim())
              .filter(Boolean),
          ),
        )
      : [];

    await db.transaction(async (tx) => {
      await tx.insert(products).values({
        id,
        sku: data.sku,
        name: data.name,
        category: data.category,
        costPrice: data.costPrice,
        salePrice: data.salePrice,
        discountRate: data.discountRate,
        taxRate: data.taxRate,
        stock: data.stock,
        minStock: data.minStock,
        expiresAt: data.expiresAt,
        active: true,
      });

      if (supplierIds.length > 0) {
        await tx.insert(supplierProducts).values(
          supplierIds.map((supplierId) => ({
            id: nanoid(),
            supplierId,
            productId: id,
          })),
        );
      }

      if (data.stock > 0) {
        await tx.insert(stockMovements).values({
          id: nanoid(),
          productId: id,
          delta: data.stock,
          reason: "entrada",
          note: "Stock inicial al registrar producto",
          userId: session.userId,
        });
      }
    });

    revalidateCatalogPaths();

    return {
      ok: true,
      productId: id,
      message: `Producto "${data.name}" (${data.sku}) registrado correctamente.`,
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const message = `Ya existe un producto registrado con el código "${data.sku}".`;
      return {
        ok: false,
        error: message,
        fieldErrors: { sku: message },
      };
    }

    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo guardar el producto. Intenta nuevamente.",
    };
  }
}

export async function updateProduct(
  formData: FormData,
): Promise<ProductActionState> {
  const session = await requireSession();
  if (!session || !canAccessCatalog(session.role)) {
    return {
      ok: false,
      error: "No tienes permisos para editar productos del catálogo.",
    };
  }

  const id = String(formData.get("id") ?? "").trim();
  if (!id) {
    return {
      ok: false,
      error: "No se encontró el identificador del producto a editar.",
    };
  }

  const isAdmin = session.role === "admin";

  try {
    const [current] = await db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    if (!current) {
      return {
        ok: false,
        error: "El producto seleccionado no existe.",
      };
    }

    const validation = validateProductInput({
      sku: String(formData.get("sku") ?? ""),
      name: String(formData.get("name") ?? ""),
      category: String(formData.get("category") ?? ""),
      salePrice: String(formData.get("salePrice") ?? ""),
      costPrice: String(formData.get("costPrice") ?? ""),
      discountRate: isAdmin
        ? String(formData.get("discountRate") ?? current.discountRate)
        : current.discountRate,
      taxRate: isAdmin
        ? String(formData.get("taxRate") ?? current.taxRate)
        : current.taxRate,
      stock: String(formData.get("stock") ?? ""),
      minStock: String(formData.get("minStock") ?? current.minStock),
      expiresAt: String(formData.get("expiresAt") ?? ""),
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

    const [duplicate] = await db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          sql`lower(${products.sku}) = lower(${data.sku})`,
          ne(products.id, id),
        ),
      )
      .limit(1);

    if (duplicate) {
      const message = `Ya existe otro producto registrado con el código "${data.sku}".`;
      return {
        ok: false,
        error: message,
        fieldErrors: { sku: message },
      };
    }

    const stockDelta = data.stock - current.stock;
    const hasSuppliersField =
      isAdmin && String(formData.get("hasSuppliersField") ?? "") === "true";
    const supplierIds = hasSuppliersField
      ? Array.from(
          new Set(
            formData
              .getAll("supplierIds")
              .map((v) => String(v).trim())
              .filter(Boolean),
          ),
        )
      : [];

    await db.transaction(async (tx) => {
      await tx
        .update(products)
        .set({
          sku: data.sku,
          name: data.name,
          category: data.category,
          costPrice: data.costPrice,
          salePrice: data.salePrice,
          discountRate: data.discountRate,
          taxRate: data.taxRate,
          stock: data.stock,
          minStock: data.minStock,
          expiresAt: data.expiresAt,
          active: data.active,
        })
        .where(eq(products.id, id));

      if (hasSuppliersField) {
        await tx
          .delete(supplierProducts)
          .where(eq(supplierProducts.productId, id));

        if (supplierIds.length > 0) {
          await tx.insert(supplierProducts).values(
            supplierIds.map((supplierId) => ({
              id: nanoid(),
              supplierId,
              productId: id,
            })),
          );
        }
      }

      if (stockDelta !== 0) {
        await tx.insert(stockMovements).values({
          id: nanoid(),
          productId: id,
          delta: stockDelta,
          reason: "ajuste",
          note: "Actualización manual desde ficha del producto",
          userId: session.userId,
        });
      }
    });

    revalidateCatalogPaths();

    return {
      ok: true,
      productId: id,
      message: `Producto "${data.name}" (${data.sku}) actualizado correctamente.`,
    };
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const message = `Ya existe otro producto registrado con el código "${String(formData.get("sku") ?? "").trim()}".`;
      return {
        ok: false,
        error: message,
        fieldErrors: { sku: message },
      };
    }

    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el producto. Intenta nuevamente.",
    };
  }
}

export async function registerStockEntry(
  formData: FormData,
): Promise<ProductActionState> {
  const session = await requireSession();
  if (!session || !canAccessCatalog(session.role)) {
    return {
      ok: false,
      error: "No tienes permisos para registrar entradas de mercancía.",
    };
  }

  const productId = String(formData.get("productId") ?? "").trim();
  const quantityRaw = String(formData.get("quantity") ?? "").trim();
  const quantity = Number(quantityRaw);
  const note = cleanNote(formData.get("note"));

  if (!productId) {
    return { ok: false, error: "Selecciona un producto válido." };
  }

  if (
    !quantityRaw ||
    !Number.isFinite(quantity) ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    return {
      ok: false,
      error:
        "La cantidad de entrada debe ser un número entero mayor a 0.",
    };
  }

  try {
    const updated = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          id: products.id,
          name: products.name,
          stock: products.stock,
        })
        .from(products)
        .where(eq(products.id, productId))
        .limit(1);

      if (!current) {
        throw new Error("El producto seleccionado no existe.");
      }

      const nextStock = current.stock + quantity;

      await tx
        .update(products)
        .set({ stock: nextStock })
        .where(eq(products.id, productId));

      await tx.insert(stockMovements).values({
        id: nanoid(),
        productId,
        delta: quantity,
        reason: "entrada",
        note: note || "Reposición de inventario",
        userId: session.userId,
      });

      return { name: current.name, nextStock };
    });

    revalidateCatalogPaths();

    return {
      ok: true,
      productId,
      message: `Reposición registrada: +${quantity} ${quantity === 1 ? "unidad" : "unidades"} para "${updated.name}". Stock actual: ${updated.nextStock}.`,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Error al registrar la entrada de mercancía.",
    };
  }
}

export async function adjustStock(
  formData: FormData,
): Promise<ProductActionState> {
  const session = await requireSession();
  if (!session || !canAccessCatalog(session.role)) {
    return {
      ok: false,
      error: "No tienes permisos para ajustar el stock.",
    };
  }

  const productId = String(formData.get("productId") ?? "").trim();
  const deltaRaw = String(formData.get("delta") ?? "").trim();
  const delta = Number(deltaRaw);
  const reason = String(formData.get("reason") ?? "ajuste");
  const note = cleanNote(formData.get("note"));

  if (!productId) {
    return { ok: false, error: "Producto no válido." };
  }

  if (
    !deltaRaw ||
    !Number.isFinite(delta) ||
    !Number.isInteger(delta) ||
    delta === 0
  ) {
    return {
      ok: false,
      error: "Ingresa una variación entera diferente de 0 para ajustar el stock.",
    };
  }

  const allowed = ["ajuste", "entrada", "merma"];
  if (!allowed.includes(reason)) {
    return { ok: false, error: "Motivo de ajuste no válido." };
  }

  try {
    await db.transaction(async (tx) => {
      const result = await tx.execute(sql`
        UPDATE products
        SET stock = stock + ${delta}
        WHERE id = ${productId} AND active = true AND stock + ${delta} >= 0
        RETURNING id
      `);

      if (!result.count && !(Array.isArray(result) && result.length)) {
        throw new Error(
          "No se pudo ajustar el stock: el stock resultante no puede ser negativo o el producto está inactivo.",
        );
      }

      await tx.insert(stockMovements).values({
        id: nanoid(),
        productId,
        delta,
        reason,
        note,
        userId: session.userId,
      });
    });

    revalidateCatalogPaths();

    return {
      ok: true,
      productId,
      message: "Stock ajustado correctamente.",
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Error al ajustar el stock del producto.",
    };
  }
}
