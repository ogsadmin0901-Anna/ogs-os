import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { R2_PUBLIC_URL } from "@/lib/r2";
import type { AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { canOpenCustomer } from "@/lib/tasks/work-view-model";
import { isQuoteReviewer } from "@/lib/quotes/quote-server";
import {
  BRIEF_MSG,
  BRIEF_REQUIRED_TOTAL,
  BriefError,
  EMPTY_BRIEF,
  briefCan,
  briefIssueMessage,
  briefLogoKeyPrefix,
  briefMonths,
  briefStatusAfterSave,
  isBriefStatus,
  isPercentUnit,
  missingRequired,
  parseBriefInput,
  readStoredBrief,
  sendsDiscount,
  type BriefCan,
  type BriefChannelRow,
  type BriefCompetitorRow,
  type BriefFields,
  type BriefServiceRow,
  type BriefStatus,
  type BriefStored,
  type BriefTheme,
  type CatalogFact,
} from "@/lib/crm/brand-brief-model";

// Brief đề xuất của Nhãn (OGS-199) — lớp máy chủ dùng chung cho API GET / PUT /api/v1/brands/<id>/brief, server action của tab Brief đề
// xuất (src/actions/brand-brief.ts) và route tải logo (/api/upload-brand-brief-logo). Server-only, KHÔNG "use server".
// Quyền (spec mục 8 — chặn ở đây, giao diện chỉ ẩn): isCommercialScope (cùng luật khoá tab — OGS-216) → không thì 403; Nhãn có thật + mở
// được khách theo canOpenCustomer + là thành viên space CRM của khách (trừ CEO / Admin) → không thì 404. Discount (%): scope all hoặc
// nhóm ceo / manager — người khác gửi discount_pct → 403. Danh mục Dịch vụ chỉ đọc, không có cột giá.

export { BriefError } from "@/lib/crm/brand-brief-model";

const forbidden = () => new BriefError(BRIEF_MSG.forbidden, 403);
const notFound = () => new BriefError(BRIEF_MSG.brandNotFound, 404);

export interface BriefBrand {
  id: string;
  name: string;
  industry: string | null;
  logoUrl: string | null;
  customerId: string;
  /** Nhãn đã ẩn (lưu trữ). */
  archived: boolean;
  /** Khách của Nhãn — dùng kiểm quyền Báo giá / DRAFT (OGS-200). */
  customer: { id: string; name: string; spaceId: string; ownerId: string | null; teamId: string | null };
}

/**
 * Kiểm quyền + nạp Nhãn. Ném 403 (vai không được) / 404 (không có Nhãn, khách ngoài phạm vi). OGS-200 (khối Bản DRAFT —
 * proposal-draft-server.ts) dùng lại, không viết luật riêng.
 */
export async function loadBriefBrand(session: AuthSession, brandId: unknown): Promise<{ brand: BriefBrand; can: BriefCan }> {
  const scope = session.user.workScope;
  const can = briefCan(scope);
  if (!can.edit || !scope) throw forbidden();
  if (!isId(brandId)) throw notFound();
  const row = await db.customerBrand.findUnique({
    where: { id: brandId },
    select: {
      id: true,
      name: true,
      logoUrl: true,
      archivedAt: true,
      industry: { select: { name: true } },
      customer: { select: { id: true, name: true, spaceId: true, ownerId: true, teamId: true } },
    },
  });
  if (!row || !canOpenCustomer(scope, row.customer)) throw notFound();
  if (scope.kind !== "all" && !(await loadCustomerPolicy(session, row.customer.spaceId))) throw notFound();
  return {
    brand: {
      id: row.id,
      name: row.name,
      industry: row.industry?.name ?? null,
      logoUrl: row.logoUrl,
      customerId: row.customer.id,
      archived: !!row.archivedAt,
      customer: row.customer,
    },
    can,
  };
}

/** Route tải logo: người gọi sửa được brief của Nhãn (ném ActionError → 403). */
export async function assertCanEditBrandBrief(session: AuthSession, brandId: string): Promise<string> {
  return (await loadBriefBrand(session, brandId)).brand.id;
}

// ---------- Dữ liệu trả về (snake_case) ----------

export interface BriefCatalogItem {
  id: string;
  no: number;
  group_name: string;
  name: string;
  unit: string;
  /** Đơn vị "%" — không có ô Số lượng / tháng. */
  is_percent: boolean;
  /** false = đã tắt (vẫn hiện trên brief đã chọn, kèm chữ "Ngừng dùng"). */
  active: boolean;
}

export interface BrandBriefView {
  brand: { id: string; name: string; industry: string | null; client_id: string; logo_url: string | null };
  /** null = Nhãn chưa có brief. */
  brief: {
    fields: BriefFields;
    channels: BriefChannelRow[];
    competitors: BriefCompetitorRow[];
    theme: BriefTheme;
    services: BriefServiceRow[];
    updated_at: string;
    updated_by: string | null;
  } | null;
  /** Trạng thái (chưa có brief = Đang điền). */
  status: BriefStatus;
  /** Ô bắt buộc còn trống (mã) / tổng 15. */
  missing: string[];
  required_total: number;
  /** B06 Số tháng (tự tính). */
  months: number | null;
  /** Danh mục Dịch vụ External đang dùng + dịch vụ brief đã chọn (kể cả đã tắt). KHÔNG có giá. */
  catalog: BriefCatalogItem[];
  can_edit: boolean;
  can_discount: boolean;
  /**
   * OGS-200: thấy khối "Bản DRAFT" (Soạn, chấm, Yêu cầu sửa, Đưa vào Báo giá) — CEO / Manager rà báo giá của khách. GET brief KHÔNG kèm dữ
   * liệu DRAFT (API riêng /api/v1/brands/<id>/proposal-draft).
   */
  can_draft: boolean;
}

const BRIEF_SELECT = {
  status: true,
  fields: true,
  channels: true,
  competitors: true,
  theme: true,
  updatedAt: true,
  updatedBy: { select: { name: true } },
  services: { select: { serviceId: true, qtyPerMonth: true, months: true, discountPct: true, note: true }, orderBy: { service: { no: "asc" } } },
} satisfies Prisma.BrandBriefSelect;

type BriefRow = Prisma.BrandBriefGetPayload<{ select: typeof BRIEF_SELECT }>;

const serviceRows = (row: BriefRow): BriefServiceRow[] =>
  row.services.map((s) => ({ service_id: s.serviceId, qty_per_month: s.qtyPerMonth, months: s.months, discount_pct: s.discountPct, note: s.note }));

const storedOf = (row: BriefRow | null): BriefStored =>
  row ? readStoredBrief({ fields: row.fields, channels: row.channels, competitors: row.competitors, theme: row.theme, services: serviceRows(row) }) : EMPTY_BRIEF;

async function loadCatalog(selected: readonly string[]): Promise<BriefCatalogItem[]> {
  const rows = await db.serviceCatalog.findMany({
    where: { OR: [{ active: true, isExternal: true }, ...(selected.length ? [{ id: { in: [...selected] } }] : [])] },
    select: { id: true, no: true, groupName: true, name: true, unit: true, active: true },
    orderBy: { no: "asc" },
  });
  return rows.map((r) => ({ id: r.id, no: r.no, group_name: r.groupName, name: r.name, unit: r.unit, is_percent: isPercentUnit(r.unit), active: r.active }));
}

async function viewOf(session: AuthSession, brand: BriefBrand, can: BriefCan, row: BriefRow | null): Promise<BrandBriefView> {
  const stored = storedOf(row);
  const catalog = await loadCatalog(stored.services.map((s) => s.service_id));
  const missing = missingRequired(stored.fields, { name: brand.name, industry: brand.industry });
  return {
    brand: { id: brand.id, name: brand.name, industry: brand.industry, client_id: brand.customerId, logo_url: brand.logoUrl },
    brief: row
      ? { ...stored, updated_at: row.updatedAt.toISOString(), updated_by: row.updatedBy?.name ?? null }
      : null,
    status: row && isBriefStatus(row.status) ? row.status : "DANG_DIEN",
    missing,
    required_total: BRIEF_REQUIRED_TOTAL,
    months: briefMonths(stored.fields.B04, stored.fields.B05),
    catalog,
    can_edit: can.edit,
    can_discount: can.discount,
    can_draft: isQuoteReviewer(session, brand.customer),
  };
}

// ---------- Đọc / lưu ----------

/** GET /brands/<id>/brief — brief + danh mục Dịch vụ (không giá) + cờ can_edit / can_discount. */
export async function brandBriefFor(session: AuthSession, brandId: unknown): Promise<BrandBriefView> {
  const { brand, can } = await loadBriefBrand(session, brandId);
  const row = await db.brandBrief.findUnique({ where: { brandId: brand.id }, select: BRIEF_SELECT });
  return viewOf(session, brand, can, row);
}

/** Logo hợp lệ: file tải lên thư mục brand-briefs/<brandId>- của kho, logo của hồ sơ Nhãn, hoặc logo brief đang lưu. */
function logoAllowedFor(brand: BriefBrand, stored: BriefStored): (url: string) => boolean {
  const prefix = R2_PUBLIC_URL ? `${R2_PUBLIC_URL}/${briefLogoKeyPrefix(brand.id)}` : null;
  return (url) =>
    (!!prefix && url.startsWith(prefix) && /^\d+-[A-Za-z0-9._-]+$/.test(url.slice(prefix.length))) ||
    url === brand.logoUrl ||
    url === stored.theme.logo_url;
}

/**
 * PUT /brands/<id>/brief — kiểm quyền, kiểm từng ô (zod — brand-brief-model.ts parseBriefInput), tính lại trạng thái, ghi brief + dịch vụ
 * trong 1 giao dịch. Lưu được khi còn thiếu ô bắt buộc. Hai người lưu cùng lúc: bản sau ghi đè.
 */
export async function saveBrandBriefFor(session: AuthSession, brandId: unknown, body: Readonly<Record<string, unknown>>): Promise<BrandBriefView> {
  const { brand, can } = await loadBriefBrand(session, brandId);
  if (sendsDiscount(body) && !can.discount) throw new BriefError(BRIEF_MSG.discountForbidden, 403);
  const [existing, catalogRows] = await Promise.all([
    db.brandBrief.findUnique({ where: { brandId: brand.id }, select: { id: true, ...BRIEF_SELECT } }),
    db.serviceCatalog.findMany({ select: { id: true, unit: true, active: true, isExternal: true } }),
  ]);
  const stored = storedOf(existing);
  const parsed = parseBriefInput(body, stored, {
    profile: { name: brand.name, industry: brand.industry },
    catalog: new Map<string, CatalogFact>(catalogRows.map((c) => [c.id, c])),
    current: new Map(stored.services.map((s) => [s.service_id, { discountPct: s.discount_pct }])),
    canDiscount: can.discount,
    logoAllowed: logoAllowedFor(brand, stored),
  });
  if (!parsed.ok) throw new BriefError(briefIssueMessage(parsed.issues[0]), 400);
  const value = parsed.value;
  const missing = missingRequired(value.fields, { name: brand.name, industry: brand.industry });
  const status = briefStatusAfterSave(existing && isBriefStatus(existing.status) ? existing.status : null, missing.length);
  const data = {
    status,
    fields: value.fields as Prisma.InputJsonObject,
    channels: value.channels as unknown as Prisma.InputJsonArray,
    competitors: value.competitors as unknown as Prisma.InputJsonArray,
    theme: value.theme as unknown as Prisma.InputJsonObject,
    updatedById: session.user.id,
  };
  const row = await db.$transaction(async (tx) => {
    const brief = await tx.brandBrief.upsert({
      where: { brandId: brand.id },
      create: { brandId: brand.id, ...data },
      update: data,
      select: { id: true },
    });
    await tx.brandBriefService.deleteMany({ where: { briefId: brief.id } });
    if (value.services.length) {
      await tx.brandBriefService.createMany({
        data: value.services.map((s) => ({
          briefId: brief.id,
          serviceId: s.service_id,
          qtyPerMonth: s.qty_per_month,
          months: s.months,
          discountPct: s.discount_pct,
          note: s.note,
        })),
      });
    }
    return tx.brandBrief.findUniqueOrThrow({ where: { id: brief.id }, select: BRIEF_SELECT });
  });
  return viewOf(session, brand, can, row);
}
