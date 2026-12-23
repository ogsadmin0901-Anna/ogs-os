"use server";

// OGS-215 — tab "Vận hành sàn" của trang Nhãn hàng: lưu bảng bật tắt sàn × nhóm + PRJ, nút "Sinh kỳ này". Quyền (spec mục 8): Manager của
// space Clients / Admin (opsActorOf), và phải xem được khách của Nhãn (loadCustomerAccess — OGS-174). Luật: src/lib/ecom-ops/ecom-ops-model.ts.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isId } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { loadCustomerAccess } from "@/lib/crm/customer-access";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import { ECOM_OPS_MSG, OPS_GROUPS, OPS_PLATFORMS, canManageOps } from "@/lib/ecom-ops/ecom-ops-model";
import { opsActorOf, saveBrandOps } from "@/lib/ecom-ops/ecom-ops-server";
import { runPeriodGeneration } from "@/lib/recurrence/generate";
import type { GenerateResult } from "@/lib/recurrence/recurrence-server";

/** Nhãn người gọi xem được (khách trong phạm vi) + Manager / Admin. */
async function manageableBrand(session: AuthSession, brandId: unknown, denied: string) {
  if (!isId(brandId)) throw new ActionError(ECOM_OPS_MSG.brandNotFound);
  const brand = await db.customerBrand.findUnique({ where: { id: brandId }, select: { id: true, customerId: true, archivedAt: true } });
  if (!brand) throw new ActionError(ECOM_OPS_MSG.brandNotFound);
  const access = await loadCustomerAccess(session, brand.customerId, ECOM_OPS_MSG.brandNotFound);
  if (!canManageOps(await opsActorOf(session))) throw new ActionError(denied);
  return { id: brand.id, customerId: brand.customerId, spaceId: access.customer.spaceId };
}

const saveSchema = z.strictObject({
  brandId: z.string().min(1).max(64),
  cells: z
    .array(z.strictObject({ platform: z.enum(OPS_PLATFORMS), group: z.enum(OPS_GROUPS), enabled: z.boolean() }))
    .max(OPS_PLATFORMS.length * OPS_GROUPS.length),
  projectId: z.string().min(1).max(64).nullable(),
});

/** Lưu lưới sàn × nhóm + PRJ của nhãn. Bỏ tick → kỳ sau không sinh, việc đã sinh giữ nguyên. */
export async function saveBrandOpsSettings(input: unknown): Promise<void> {
  const session = await requireAuth();
  const data = parseInput(saveSchema, input);
  const brand = await manageableBrand(session, data.brandId, ECOM_OPS_MSG.toggleDenied);
  await saveBrandOps(session.user.id, brand, data.cells, data.projectId);
  revalidatePath(brandPageHref(brand.spaceId, brand.customerId, brand.id, "ops"));
}

/** "Sinh kỳ này": sinh ngay kỳ hiện tại của nhãn (mẫu E-com + việc lặp gắn nhãn). Việc đã có trong kỳ → bỏ qua, không ra việc thứ hai. */
export async function generateBrandPeriod(brandId: string): Promise<GenerateResult> {
  const session = await requireAuth();
  const brand = await manageableBrand(session, brandId, ECOM_OPS_MSG.generateDenied);
  const result = await runPeriodGeneration(new Date(), { brandId: brand.id, throwOnError: true });
  revalidatePath(brandPageHref(brand.spaceId, brand.customerId, brand.id, "ops"));
  revalidatePath(`/spaces/${brand.spaceId}`);
  return result;
}
