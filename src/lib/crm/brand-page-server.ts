import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { loadCustomerAccess } from "@/lib/crm/customer-access";
import { commerceViewerOf } from "@/lib/commerce/commerce-access";
import { canViewAnnexes } from "@/lib/annexes/annex-server";
import { EPIC_TYPE } from "@/lib/annexes/annex-model";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { workViewWhere } from "@/lib/tasks/work-view-model";
import type { QuoteStatusValue } from "@/lib/quotes/quote-model";
import type { AnnexStatusValue } from "@/lib/annexes/annex-model";
import {
  brandFlow,
  preSignMilestone,
  splitBrandTasks,
  visibleBrandTabs,
  type BrandFlow,
  type BrandTabEntry,
} from "@/lib/crm/brand-page-model";

// Trang Nhãn hàng (OGS-216) — nạp khách + Nhãn + quyền tab ở máy chủ. Server-only, KHÔNG "use server".
// Xem được Nhãn = xem được khách (thành viên space CRM của khách + phạm vi khách OGS-174 — loadCustomerAccess) VÀ Nhãn thuộc đúng khách,
// khách thuộc đúng space trên URL. Sai bất kỳ điều nào → null (trang trả 404, không lộ bản ghi nào có thật).
// OGS-211: nội dung tab — luồng ra tiền (báo giá + phụ lục + PRJ của Nhãn), việc gắn Nhãn, PRJ cấp từ Nhãn. Mọi hàm dưới đây CHỈ gọi sau
// loadBrandPage (đã kiểm quyền xem khách + Nhãn) với đúng dữ liệu nó trả về.

export interface BrandPageData {
  customer: { id: string; name: string; code: string | null; spaceId: string };
  brand: {
    id: string;
    name: string;
    archived: boolean;
    industry: string | null;
    channels: string[];
    pic: string | null;
  };
  tabs: BrandTabEntry[];
}

export async function loadBrandPage(session: AuthSession, spaceId: string, customerId: string, brandId: string): Promise<BrandPageData | null> {
  if (!isId(spaceId) || !isId(customerId) || !isId(brandId)) return null;
  let access: Awaited<ReturnType<typeof loadCustomerAccess>>;
  try {
    access = await loadCustomerAccess(session, customerId);
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  }
  if (access.customer.spaceId !== spaceId) return null;
  const [customer, brand, commerce, annexView] = await Promise.all([
    db.crmCustomer.findUnique({ where: { id: access.customer.id }, select: { id: true, name: true, code: true, spaceId: true } }),
    db.customerBrand.findFirst({
      where: { id: brandId, customerId: access.customer.id },
      select: { id: true, name: true, archivedAt: true, channels: true, industry: { select: { name: true } }, pic: { select: { name: true } } },
    }),
    commerceViewerOf(session.user.id).catch(() => null),
    canViewAnnexes(session),
  ]);
  if (!customer || !brand) return null;
  const tabs = visibleBrandTabs({ scope: session.user.workScope, commerceView: commerce?.canView ?? false, annexView });
  return {
    customer,
    brand: {
      id: brand.id,
      name: brand.name,
      archived: !!brand.archivedAt,
      industry: brand.industry?.name ?? null,
      channels: [...brand.channels],
      pic: brand.pic?.name ?? null,
    },
    tabs,
  };
}

// ---------- PRJ cấp từ Nhãn ----------

/**
 * PRJ cấp từ Nhãn: theo phụ lục của Nhãn (space_project.annex_id hoặc annexes.project_id), hoặc theo hợp đồng không có phụ lục
 * (space_project.contract_id) — dự án loại này không lưu Nhãn, nên nhận ra qua việc trước ký của Nhãn đã gắn vào Epic chung của PRJ khi cấp
 * (annex-server.ts attachPreSignTasks). PRJ theo hợp đồng chưa gắn việc nào của Nhãn thì không nhận ra được.
 */
export function brandIssuedProjectWhere(customerId: string, brandId: string): Prisma.SpaceProjectWhereInput {
  return {
    OR: [
      { annex: { is: { brandId } } },
      { issuedAnnex: { is: { brandId } } },
      {
        contractId: { not: null },
        crmCustomerLinks: { some: { customerId } },
        epics: { some: { workItem: { children: { some: { brandId } } } } },
      },
    ],
  };
}

export interface BrandProjectRef {
  id: string;
  spaceId: string;
  code: string | null;
  name: string;
}

// ---------- Luồng ra tiền ----------

export interface BrandFlowData {
  flow: BrandFlow;
  /** Xác nhận hợp lệ của khách (báo giá đã Khách xác nhận) — Phụ lục "Từ báo giá (v{n}, khách đã xác nhận)". */
  confirmation: { quoteId: string; version: number; appendixTaskId: string | null } | null;
  /** Mốc chia việc tab 3 / tab 5 (giờ lưu xác nhận hợp lệ đầu tiên). */
  milestone: Date | null;
  projects: BrandProjectRef[];
}

export async function loadBrandFlow(data: BrandPageData): Promise<BrandFlowData> {
  const brandId = data.brand.id;
  const [quotes, annexes, projects] = await Promise.all([
    db.quote.findMany({
      where: { brandId },
      select: { id: true, version: true, status: true, confirmation: { select: { result: true, createdAt: true, appendixTaskId: true } } },
      orderBy: { version: "desc" },
    }),
    db.annex.findMany({ where: { brandId }, select: { status: true } }),
    db.spaceProject.findMany({
      where: brandIssuedProjectWhere(data.customer.id, brandId),
      select: { id: true, spaceId: true, projectCode: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  const flow = brandFlow({
    quotes: quotes.map((q) => ({ version: q.version, status: q.status as QuoteStatusValue })),
    annexes: annexes.map((a) => ({ status: a.status as AnnexStatusValue })),
    projectCount: projects.length,
  });
  const confirmed = quotes.find((q) => q.status === "CONFIRMED" && q.confirmation?.result === "VALID") ?? null;
  return {
    flow,
    confirmation: confirmed ? { quoteId: confirmed.id, version: confirmed.version, appendixTaskId: confirmed.confirmation?.appendixTaskId ?? null } : null,
    milestone: preSignMilestone(quotes.flatMap((q) => (q.confirmation ? [q.confirmation] : []))),
    projects: projects.map((p) => ({ id: p.id, spaceId: p.spaceId, code: p.projectCode, name: p.name })),
  };
}

// ---------- Việc gắn Nhãn ----------

/** Không phải Epic (nhóm việc của dự án). */
const NOT_EPIC: Prisma.WorkItemWhereInput = { OR: [{ typeId: null }, { workItemType: { name: { not: EPIC_TYPE } } }] };

/** Số việc gắn Nhãn chưa xong (ô "Việc đang mở") — chỉ việc người xem được xem (OGS-174). */
export async function countOpenBrandTasks(session: AuthSession, data: BrandPageData): Promise<number> {
  return db.workItem.count({
    where: { AND: [{ brandId: data.brand.id, status: OPEN_STATUS }, NOT_EPIC, workViewWhere(session.user.workScope)] },
  });
}

export interface BrandTaskRow {
  id: string;
  spaceId: string;
  code: string | null;
  title: string;
  type: string | null;
  status: string;
  pic: string | null;
}

/**
 * Việc tab 3 / tab 5: gắn Khách + Nhãn, chưa có PRJ — cùng điều kiện việc trước ký được gắn vào PRJ khi cấp (annex-model.ts
 * preSignTaskWhere: chưa có việc cha, không phải Deal / Epic), ở mọi space (việc Soạn phụ lục nằm ở space HR & FIN). Chỉ việc người xem
 * được xem. Chia theo mốc lưu xác nhận hợp lệ đầu tiên (splitBrandTasks).
 */
export async function loadBrandTasks(
  session: AuthSession,
  data: BrandPageData,
  milestone: Date | null,
): Promise<{ preContract: BrandTaskRow[]; preSign: BrandTaskRow[] }> {
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        {
          brandId: data.brand.id,
          spaceId: { not: null },
          parentId: null,
          dealCode: null,
          crmCustomerLinks: { some: { customerId: data.customer.id } },
        },
        NOT_EPIC,
        workViewWhere(session.user.workScope),
      ],
    },
    select: {
      id: true,
      spaceId: true,
      title: true,
      status: true,
      createdAt: true,
      taskCode: true,
      taskNumber: true,
      space: { select: { key: true } },
      workItemType: { select: { name: true } },
      assignee: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const split = splitBrandTasks(rows, milestone);
  const view = (r: (typeof rows)[number]): BrandTaskRow => ({
    id: r.id,
    spaceId: r.spaceId as string,
    code: r.taskCode ?? (r.space && r.taskNumber != null ? `${r.space.key}-${r.taskNumber}` : null),
    title: r.title,
    type: r.workItemType?.name ?? null,
    status: r.status,
    pic: r.assignee?.name ?? null,
  });
  return { preContract: split.preContract.map(view), preSign: split.preSign.map(view) };
}
