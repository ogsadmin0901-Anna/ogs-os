import "server-only";
import { getLocale } from "next-intl/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { humanUserWhere } from "@/lib/system-users";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { ct, type CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { parseCommerceLocale } from "@/lib/commerce/commerce-locale";
import { canSeeCreatorFee } from "@/lib/commerce/creator-booking-model";
import type { FieldErrors } from "@/lib/commerce/booking-form";
import type { OpsFilterOptions } from "@/lib/commerce/commerce-ops-types";

// Phần server dùng chung của tab KOL / UGC và Video Booking (OGS-82). Server-only, KHÔNG "use server" (không lộ ra client).
//  - Quyền xem phí creator: 1 hàm duy nhất creatorFeeCheckerOf (finance.view HOẶC phụ trách dự án — luật thuần canSeeCreatorFee).
//  - Thẻ / video chỉ hiện khi người xem ĐỌC được dự án (readableProjectWhere) — spec mục 9.

/** Lỗi nghiệp vụ theo ngôn ngữ chung người dùng đang chọn (OGS-73: hồ sơ → cookie → VI). */
export async function bookingError(key: CommerceMsgKey): Promise<ActionError> {
  let locale: "vi" | "en" = "vi";
  try {
    locale = parseCommerceLocale(await getLocale());
  } catch {
    // Ngoài request (script) → tiếng Việt.
  }
  return new ActionError(ct(key, undefined, locale));
}

/** Hàm kiểm quyền phí DÙNG CHUNG (loader + action): trả về (ownerId của dự án) → được xem / sửa phí thẻ đó không. */
export async function creatorFeeCheckerOf(userId: string): Promise<{ financeView: boolean; canSee: (projectOwnerId: string | null | undefined) => boolean }> {
  const fin = await financeViewerOf(userId);
  const viewer = { userId, financeView: fin.canView };
  return { financeView: fin.canView, canSee: (ownerId) => canSeeCreatorFee(viewer, ownerId) };
}

/**
 * Kiểm khách / dự án / người tham chiếu của form: khách tồn tại + xem được space của khách; dự án đọc được; PIC / người duyệt (nếu
 * chọn) là nhân viên thật đang hoạt động. Lỗi → theo ô. Trả kèm ownerId của dự án (để kiểm quyền phí).
 */
export async function checkBookingRefs(
  session: AuthSession,
  v: { customerId: string; projectId: string; picUserId: string; reviewerUserId?: string },
): Promise<{ errors: FieldErrors; projectOwnerId: string | null }> {
  const errors: FieldErrors = {};
  const people = [v.picUserId, v.reviewerUserId ?? ""].filter(Boolean);
  const [customer, project, users] = await Promise.all([
    // OGS-170: khách ngoài phạm vi xem theo vai trò (customerViewWhere) → như không có.
    db.crmCustomer.findFirst({ where: { AND: [{ id: v.customerId }, customerViewWhere(session.user.workScope)] }, select: { spaceId: true } }),
    db.spaceProject.findFirst({ where: { AND: [await readableProjectWhere(session), { id: v.projectId }] }, select: { id: true, ownerId: true } }),
    people.length ? db.user.findMany({ where: { ...humanUserWhere(), id: { in: people }, locked: false }, select: { id: true } }) : Promise.resolve([]),
  ]);
  const active = new Set(users.map((u) => u.id));
  if (!customer || !(await loadCustomerPolicy(session, customer.spaceId))) errors.customerId = "err.customerNotFound";
  if (!project) errors.projectId = "err.projectNotFound";
  if (v.picUserId && !active.has(v.picUserId)) errors.picUserId = "err.picNotFound";
  if (v.reviewerUserId && !active.has(v.reviewerUserId)) errors.reviewerUserId = "err.picNotFound";
  return { errors, projectOwnerId: project?.ownerId ?? null };
}

const codeLabel = (code: string | null | undefined, name: string) => (code ? `${code} · ${name}` : name);

type RefRow = {
  customer: { id: string; name: string; code: string | null } | null;
  project: { id: string; name: string; projectCode: string | null } | null;
  pic: { id: string; name: string } | null;
};

/** Lựa chọn của ô lọc = khách / dự án / PIC có thẻ ở tab (không phụ thuộc lọc đang chọn). */
export function filterOptionsOf(rows: readonly RefRow[]): OpsFilterOptions {
  const customers = new Map<string, string>();
  const projects = new Map<string, string>();
  const pics = new Map<string, string>();
  for (const r of rows) {
    if (r.customer) customers.set(r.customer.id, codeLabel(r.customer.code, r.customer.name));
    if (r.project) projects.set(r.project.id, codeLabel(r.project.projectCode, r.project.name));
    if (r.pic) pics.set(r.pic.id, r.pic.name);
  }
  const opts = (m: Map<string, string>) => [...m].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
  return { customers: opts(customers), projects: opts(projects), pics: opts(pics) };
}
