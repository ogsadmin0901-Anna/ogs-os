import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { allowedSpaceWhere, isSystemAdmin } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { parseV63Roles } from "@/lib/rbac/v63-model";
import { loadMyWork } from "@/lib/my-work";
import { customerHref, workItemHref } from "@/lib/search/global-search-model";
import { hubViewerOf } from "@/lib/company-hub/hub-access";
import { hubDetailHref, onboardingPack } from "@/lib/company-hub/hub-model";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import { compareBrandFacts, homeBrandNmvRows, salesTargetCan, type HomeBrandNmv } from "@/lib/crm/brand-sales-target-model";
import {
  HOME_CONTRACT_STATUSES,
  HOME_LIST_LIMIT,
  SECTION_ERROR,
  canOpenManagerStaffHome,
  homeCustomersWhere,
  homeHubWhere,
  homeOnboarding,
  mergeHomeNotices,
  pickTodayTasks,
  rankHomeCustomers,
  sectionOk,
  type HomeCustomer,
  type HomeNotice,
  type HomeOnboarding,
  type HomeSection,
  type HomeTask,
  type ManagerStaffHome,
} from "@/lib/home/manager-staff-home-model";

// Đọc dữ liệu Trang chủ Manager / Staff (W02 — OGS-196). Server-only, KHÔNG "use server". Trang /overview/home và GET /api/v1/home gọi
// canOpenHome TRƯỚC khi đọc gì (thiếu quyền → 403). Mỗi thẻ đọc riêng, lỗi thẻ nào chỉ thẻ đó báo lỗi. Mọi truy vấn select tường minh —
// không đọc Đã thu / Còn phải thu / ngân sách / file phụ lục. Luật thuần: manager-staff-home-model.ts.

/** Trần an toàn số khách đọc về khi xếp theo Giá trị HĐ (vượt → log, chỉ dùng chừng này). */
const CUSTOMER_CAP = 2000;
const PROJECT_CAP = 20000;

function warnCap(what: string, n: number, cap: number) {
  if (n > cap) console.warn(`[home] ${what} vượt trần ${cap} — chỉ dùng ${cap} dòng đầu`);
}

async function withSection<T>(what: string, load: () => Promise<T>): Promise<HomeSection<T>> {
  try {
    return sectionOk(await load());
  } catch (err) {
    console.error(`[home] tải thẻ ${what} lỗi`, err);
    return SECTION_ERROR;
  }
}

/** Người gọi mở được Trang chủ W02 không: Commercial Manager / Staff / CEO / Admin. Finance, People, bot → không. */
export async function canOpenHome(session: AuthSession): Promise<boolean> {
  const grants = await getUserGrants(session.user.id);
  return canOpenManagerStaffHome({
    isAdmin: grants.isAdmin,
    isSystem: grants.isSystem || session.user.role === "SYSTEM",
    v63Role: parseV63Roles(grants.v63Roles ?? []),
    scope: session.user.workScope,
  });
}

// ---------- Việc hôm nay ----------

/** Việc giao cho tôi, chưa xong, hạn ≤ hôm nay — dùng lại "Việc của tôi" (loadMyWork, phạm vi Của tôi, kế hoạch Ngày hôm nay). */
export async function loadTodayTasks(session: AuthSession, today: Ymd, now: Date): Promise<HomeTask[]> {
  const work = await loadMyWork(session, { scope: "mine", assignees: [session.user.id], plan: { view: "day", from: today } }, now);
  return pickTodayTasks(work.entries, today, workItemHref);
}

// ---------- Khách và dự án của tôi ----------

/** Khách người xem mở được: ở space CRM mình là thành viên (Admin: mọi space CRM) + luật xem khách theo team (OGS-174). */
function myCustomersWhere(session: AuthSession): Prisma.CrmCustomerWhereInput {
  const space: Prisma.SpaceWhereInput = {
    AND: [isSystemAdmin(session) ? {} : { members: { some: { userId: session.user.id } } }, allowedSpaceWhere(session)],
  };
  return homeCustomersWhere(session.user.workScope, space);
}

export async function loadHomeCustomers(session: AuthSession, canViewContractValue: boolean): Promise<HomeCustomer[]> {
  const customers = await db.crmCustomer.findMany({
    where: myCustomersWhere(session),
    select: { id: true, name: true, spaceId: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    // Không xem tiền → xếp theo tên ở DB, chỉ cần 5 khách đầu.
    take: canViewContractValue ? CUSTOMER_CAP + 1 : HOME_LIST_LIMIT,
  });
  warnCap("khách", customers.length, CUSTOMER_CAP);
  const kept = customers.slice(0, CUSTOMER_CAP);
  const ids = kept.map((c) => c.id);
  if (ids.length === 0) return [];
  // Dự án của khách: bảng gắn khách (OGS-61) + dự án cấp từ phụ lục của khách (OGS-177).
  const [linked, issued] = await Promise.all([
    db.crmCustomerProject.findMany({ where: { customerId: { in: ids } }, select: { customerId: true, projectId: true }, take: PROJECT_CAP + 1 }),
    db.spaceProject.findMany({
      where: { annex: { is: { clientId: { in: ids } } } },
      select: { id: true, annex: { select: { clientId: true } } },
      take: PROJECT_CAP + 1,
    }),
  ]);
  warnCap("dự án gắn khách", linked.length, PROJECT_CAP);
  warnCap("dự án cấp từ phụ lục", issued.length, PROJECT_CAP);
  const links = [
    ...linked.slice(0, PROJECT_CAP),
    ...issued.slice(0, PROJECT_CAP).flatMap((p) => (p.annex ? [{ customerId: p.annex.clientId, projectId: p.id }] : [])),
  ];
  let contracts: { projectId: string | null; status: string; valueExVat: number }[] | null = null;
  if (canViewContractValue) {
    const projectIds = [...new Set(links.map((l) => l.projectId))];
    // Chỉ 3 cột: dự án, trạng thái, giá trị chưa VAT — không đọc hóa đơn / thu / ngân sách / file.
    const rows = projectIds.length
      ? await db.finContract.findMany({
          where: { projectId: { in: projectIds }, status: { in: [...HOME_CONTRACT_STATUSES] }, kind: { in: ["CONTRACT", "ANNEX"] } },
          select: { projectId: true, status: true, valueExVat: true },
        })
      : [];
    contracts = rows.map((r) => ({ projectId: r.projectId, status: r.status, valueExVat: Number(r.valueExVat) }));
  }
  return rankHomeCustomers({ customers: kept, links, contracts, hrefOf: customerHref });
}

// ---------- Company Hub: Thông báo công ty + Bắt đầu với OS ----------

/** Bài mới nhất của Company Info + Market Update người xem được xem — đúng điều kiện quyền + mức chia sẻ của danh sách Hub. */
export async function loadHomeNotices(userId: string): Promise<{ items: HomeNotice[]; canOpenHub: boolean }> {
  const viewer = await hubViewerOf(userId);
  if (!viewer.canView) return { items: [], canOpenHub: false };
  const [info, market] = await Promise.all([
    db.hubCompanyInfo.findMany({
      where: homeHubWhere(viewer, "info") as Prisma.HubCompanyInfoWhereInput,
      select: { id: true, name: true, updatedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: HOME_LIST_LIMIT,
    }),
    db.hubMarketUpdate.findMany({
      where: homeHubWhere(viewer, "market") as Prisma.HubMarketUpdateWhereInput,
      select: { id: true, topic: true, updatedAt: true },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: HOME_LIST_LIMIT,
    }),
  ]);
  const items = mergeHomeNotices([
    ...info.map((r): HomeNotice => ({ id: r.id, title: r.name, tab: "info", updatedAt: r.updatedAt.toISOString(), href: hubDetailHref("info", r.id) })),
    ...market.map((r): HomeNotice => ({ id: r.id, title: r.topic, tab: "market", updatedAt: r.updatedAt.toISOString(), href: hubDetailHref("market", r.id) })),
  ]);
  return { items, canOpenHub: true };
}

/** Bài Onboarding của Hub người xem được xem (thứ tự gói onboarding); không có → 3 bước cố định. */
export async function loadHomeOnboarding(userId: string): Promise<HomeOnboarding> {
  const viewer = await hubViewerOf(userId);
  const rows = viewer.canView
    ? await db.hubTraining.findMany({
        where: homeHubWhere(viewer, "training") as Prisma.HubTrainingWhereInput,
        select: { id: true, topic: true, inOnboarding: true, onboardingOrder: true },
        take: 200,
      })
    : [];
  const pack = onboardingPack(rows.map((r) => ({ ...r, roles: [] })));
  return homeOnboarding(
    pack.map((r) => ({ id: r.id, title: r.topic, href: hubDetailHref("training", r.id) })),
    { myWork: MY_WORK_HREF, clients: V63_HREF.clients },
  );
}

// ---------- Mục tiêu NMV của Nhãn (OGS-213) ----------

/** Trần số Nhãn có mục tiêu NMV đọc về trước khi xếp theo tên. */
const BRAND_CAP = 500;

/**
 * Nhãn có mục tiêu NMV năm nay, thuộc khách người xem mở được (cùng điều kiện thẻ khách — space CRM mình là thành viên + luật xem khách
 * OGS-174) → mục tiêu / thực tế / % tháng này + % lũy kế (cùng hàm tính với tab Mục tiêu GMV/NMV). Người không xem được tab → rỗng.
 */
export async function loadHomeBrandNmv(session: AuthSession, now: Date): Promise<HomeBrandNmv[]> {
  if (!salesTargetCan(session.user.workScope).view) return [];
  const today = vnToday(now);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const brands = await db.customerBrand.findMany({
    where: { customer: myCustomersWhere(session), salesTargets: { some: { year, metric: "NMV" } } },
    select: { id: true, name: true, customer: { select: { id: true, name: true, spaceId: true } } },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: BRAND_CAP + 1,
  });
  warnCap("nhãn có mục tiêu NMV", brands.length, BRAND_CAP);
  const kept = brands.slice(0, BRAND_CAP);
  if (kept.length === 0) return [];
  const facts = kept.map((b) => ({
    id: b.id,
    name: b.name,
    customerName: b.customer.name,
    href: brandPageHref(b.customer.spaceId, b.customer.id, b.id, "sales-target"),
  }));
  // Chỉ HOME_LIST_LIMIT Nhãn đầu theo tên (cùng cách xếp của thẻ) mới cần số.
  const shown = [...facts].sort(compareBrandFacts).slice(0, HOME_LIST_LIMIT);
  const shownIds = shown.map((b) => b.id);
  const [targets, actuals] = await Promise.all([
    db.brandSalesTarget.findMany({
      where: { brandId: { in: shownIds }, year, metric: "NMV" },
      select: { brandId: true, metric: true, month: true, amount: true },
    }),
    db.brandSalesActual.findMany({
      where: { brandId: { in: shownIds }, year },
      select: { brandId: true, month: true, nmvActual: true },
    }),
  ]);
  return homeBrandNmvRows({
    brands: shown,
    targets: targets.map((t) => ({ brandId: t.brandId, metric: t.metric, month: t.month, amount: Number(t.amount) })),
    actuals: actuals.map((a) => ({ brandId: a.brandId, month: a.month, nmvActual: a.nmvActual === null ? null : Number(a.nmvActual) })),
    month,
    limit: HOME_LIST_LIMIT,
  });
}

// ---------- Cả trang (API) ----------

export async function canViewContractValue(userId: string): Promise<boolean> {
  return hasPermission(await getUserGrants(userId), "contract.value.view");
}

/** Dữ liệu 5 thẻ (người gọi đã kiểm canOpenHome). Mỗi thẻ lỗi riêng. */
export async function loadManagerStaffHome(session: AuthSession, now: Date = new Date()): Promise<ManagerStaffHome> {
  const today = vnToday(now);
  const money = await canViewContractValue(session.user.id);
  const [tasks, customers, notices, onboarding, brandNmv] = await Promise.all([
    withSection("tasks", () => loadTodayTasks(session, today, now)),
    withSection("customers", () => loadHomeCustomers(session, money)),
    withSection("notices", () => loadHomeNotices(session.user.id)),
    withSection("onboarding", () => loadHomeOnboarding(session.user.id)),
    withSection("brandNmv", () => loadHomeBrandNmv(session, now)),
  ]);
  return { today, tasks, customers, notices, onboarding, brandNmv };
}

export { withSection };
