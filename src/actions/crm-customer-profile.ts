"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { WORK_VIEW_MSG } from "@/lib/tasks/work-view-model";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceMemberUser } from "@/lib/authz";
import { assertCustomerCan, CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { requireSales } from "@/lib/sales/access";
import { parseInput } from "@/lib/validations/goal";

// Hồ sơ khách hàng (port phần chung của arena src/actions/crm-club.ts — đã bỏ club / bàn / bảng điểm / phần mềm / mặt bằng /
// giá giờ / sản phẩm đã bán / sản phẩm đã dùng): quốc gia, tỉnh thành, Start Date, người mang khách về, điểm mạnh / yếu.
// OGS-16: bỏ Loại liên hệ (B2B) và Vị trí (Bản đồ) — dữ liệu cũ (contactType, latitude / longitude) vẫn giữ trong DB.
// Quyền: đọc = thành viên space CRM; sửa = quyền sửa khách đó (customer.edit / customer.edit_own).

const PROFILE_SELECT = {
  id: true,
  spaceId: true,
  country: true,
  province: true,
  startDate: true,
  referrer: { select: { id: true, name: true, avatarUrl: true } },
  strengths: true,
  weaknesses: true,
} satisfies Prisma.CrmCustomerSelect;

type ProfileRow = Prisma.CrmCustomerGetPayload<{ select: typeof PROFILE_SELECT }>;

export interface CustomerProfile {
  country: string | null;
  province: string | null;
  /** YYYY-MM-DD */
  startDate: string | null;
  referrer: { id: string; name: string; avatarUrl: string | null } | null;
  strengths: string | null;
  weaknesses: string | null;
}

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function shapeProfile(c: ProfileRow): CustomerProfile {
  return {
    country: c.country,
    province: c.province,
    startDate: isoDate(c.startDate),
    referrer: c.referrer,
    strengths: c.strengths,
    weaknesses: c.weaknesses,
  };
}

export async function getCustomerProfile(spaceId: string, customerId: string): Promise<CustomerProfile | null> {
  const access = await requireSales(spaceId);
  if (typeof customerId !== "string" || customerId.length === 0 || customerId.length > 40) return null;
  const c = await db.crmCustomer.findFirst({ where: { id: customerId, spaceId: access.spaceId }, select: PROFILE_SELECT });
  if (!c) return null;
  // OGS-174: khách ngoài phạm vi xem theo vai trò (team khác / People) → báo không có quyền (trang hiện lỗi, không nạp gì thêm).
  if (!(await db.crmCustomer.count({ where: { AND: [{ id: c.id }, access.customerWhere] } }))) throw new ActionError(WORK_VIEW_MSG.customerDenied);
  return shapeProfile(c);
}

const optText = (max: number, label: string) =>
  z
    .string({ error: `${label} không hợp lệ` })
    .trim()
    .max(max, `${label} tối đa ${max} ký tự`)
    .nullish()
    .transform((v) => (v ? v : v === undefined ? undefined : null));
const idSchema = z.string().min(1).max(40);

const profilePatchSchema = z.object(
  {
    country: optText(100, "Quốc gia"),
    province: optText(100, "Tỉnh thành"),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Start Date không hợp lệ")
      .nullish()
      .or(z.literal("").transform(() => null)),
    referrerId: idSchema.nullish().or(z.literal("").transform(() => null)),
    strengths: optText(5000, "Điểm mạnh"),
    weaknesses: optText(5000, "Điểm yếu"),
  },
  { error: "Dữ liệu hồ sơ không hợp lệ" },
);

export type CustomerProfilePatch = z.input<typeof profilePatchSchema>;

const asLog = (v: unknown) => (v == null || v === "" ? null : String(v).slice(0, 1000));

/** Sửa hồ sơ khách — chỉ ghi trường client gửi. Mỗi trường đổi ghi 1 dòng CustomerChangeLog. */
export async function updateCustomerProfile(customerId: string, data: CustomerProfilePatch): Promise<CustomerProfile> {
  const session = await requireAuth();
  const access = await loadCustomerAccess(session, customerId);
  assertCustomerCan(access, "edit");
  const d = parseInput(profilePatchSchema, data);
  const { id, spaceId } = access.customer;
  const before = await db.crmCustomer.findUnique({ where: { id }, select: PROFILE_SELECT });
  if (!before) throw new ActionError(CUSTOMER_NOT_FOUND);
  if (d.referrerId) await assertSpaceMemberUser(spaceId, d.referrerId, "Người mang khách về");

  const patch: Prisma.CrmCustomerUncheckedUpdateInput = {};
  const logs: { field: string; oldValue: string | null; newValue: string | null }[] = [];
  const track = (field: string, oldV: unknown, newV: unknown) => {
    if (asLog(oldV) !== asLog(newV)) logs.push({ field, oldValue: asLog(oldV), newValue: asLog(newV) });
  };

  for (const key of ["country", "province", "strengths", "weaknesses"] as const) {
    if (d[key] !== undefined) {
      patch[key] = d[key];
      track(key, before[key], d[key]);
    }
  }
  if (d.startDate !== undefined) {
    patch.startDate = d.startDate ? new Date(`${d.startDate}T00:00:00Z`) : null;
    track("startDate", isoDate(before.startDate), d.startDate);
  }
  if (d.referrerId !== undefined) {
    patch.referrerId = d.referrerId;
    track("referrerId", before.referrer?.id, d.referrerId);
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.crmCustomer.update({ where: { id }, data: patch, select: PROFILE_SELECT });
    if (logs.length > 0) {
      await tx.customerChangeLog.createMany({ data: logs.map((l) => ({ customerId: id, ...l, userId: session.user.id })) });
    }
    return row;
  });
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return shapeProfile(updated);
}
