"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireProductsPermission } from "@/lib/products-access";
import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import { assertId } from "@/lib/ids";

// OGS-267 bổ sung (Anna 25/12 "Ẩn luôn Products"): mọi action Product line chỉ CEO có quyền products.* (requireProductsPermission).
const productSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  description: z.string().max(500).optional(),
});

export async function createProduct(data: z.infer<typeof productSchema>) {
  await requireProductsPermission("products.create");
  const validated = parseInput(productSchema, data);
  const product = await db.product.create({ data: validated });
  revalidatePath("/products");
  revalidatePath("/bugs");
  return product;
}

export async function updateProduct(id: string, data: z.infer<typeof productSchema>) {
  await requireProductsPermission("products.edit");
  const validated = parseInput(productSchema, data);
  const product = await db.product.update({ where: { id: assertId(id, "productId") }, data: validated });
  revalidatePath("/products");
  revalidatePath("/bugs");
  return product;
}

export async function deleteProduct(id: string) {
  await requireProductsPermission("products.delete");
  assertId(id, "productId");
  const bugCount = await db.bug.count({ where: { productId: id } });
  if (bugCount > 0) throw new ActionError(`Cannot delete: ${bugCount} bugs linked to this product`);
  await db.product.delete({ where: { id } });
  revalidatePath("/products");
}

/** Danh sách Product line + số bug (trang /products). Action là endpoint public → tự kiểm (OGS-267: chỉ CEO có products.view). */
export async function getAllProducts() {
  await requireProductsPermission("products.view");
  return db.product.findMany({
    include: { _count: { select: { bugs: true } } },
    orderBy: { name: "asc" },
  });
}
