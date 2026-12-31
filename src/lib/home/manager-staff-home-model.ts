import type { Prisma } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { parseV63Roles, v63HasRole, type V63Role, type V63RoleInput } from "@/lib/rbac/v63-model";
import { customerViewWhere, type WorkViewScope } from "@/lib/tasks/work-view-model";
import { CLOSED_STATUSES } from "@/lib/work-item-status";
import type { AnyContractStatus } from "@/lib/finance/finance-catalog";
import { EMPTY_HUB_FILTERS, hubListWhere, type HubViewer } from "@/lib/company-hub/hub-model";
import type { HomeBrandNmv } from "@/lib/crm/brand-sales-target-model";

// Trang chủ Commercial Manager / Staff (W02 — OGS-196). Luật THUẦN (không db), test: manager-staff-home-model.test.ts.
//  - Ai vào được: Commercial Manager, Commercial Staff, CEO, Admin. Finance / People / bot → 403 (trang và API).
//  - 5 thẻ, mỗi thẻ tối đa HOME_LIST_LIMIT mục, mỗi thẻ lỗi riêng (thẻ lỗi không kéo thẻ khác):
//      Việc hôm nay · Khách và dự án của tôi · Thông báo công ty (Company Hub) · Bắt đầu với OS · Mục tiêu NMV của Nhãn (OGS-213 — NMV là
//      doanh thu của khách trên sàn, không phải tiền OGS → không ẩn theo quyền tiền OGS-170; luật: brand-sales-target-model.ts).
//  - Mỗi thẻ chỉ có đúng các trường ở HOME_FIELDS (thêm `href` để mở). KHÔNG có Đã thu, Còn phải thu, ngân sách, file phụ lục, số toàn
//    công ty (test kiểm danh sách trường). Thẻ khách có Giá trị HĐ (Anna chốt Q2 21/12) — chỉ khi người xem có contract.value.view.

/** Số mục tối đa của mỗi thẻ (PO chốt — đổi ở đây). */
export const HOME_LIST_LIMIT = 5;

// ---------- Quyền vào trang ----------

export interface HomeAccessFacts {
  isAdmin: boolean;
  /** Tài khoản hệ thống (bot). */
  isSystem: boolean;
  /** Vai trò V6.3 đang giữ (OGS-329: 1 mã hoặc danh sách — hợp quyền); null / [] = người dùng cũ. */
  v63Role: V63RoleInput;
  /** Phạm vi xem OGS-174 (session.user.workScope) — người dùng cũ chưa có vai trò V6.3 xét theo nhóm vai trò trong này. */
  scope: WorkViewScope;
}

const HOME_V63_ROLES: readonly V63Role[] = ["ceo", "mgr", "staff"];

/**
 * Mở được Trang chủ W02 không. Admin luôn được; bot không. Có vai trò V6.3 → chỉ CEO / Manager / Staff. Người dùng cũ (chưa có vai trò
 * V6.3) → theo nhóm vai trò của OGS-174: phạm vi "all" (CEO) hoặc có nhóm Manager / Staff thì được, chỉ Finance / People thì không.
 */
export function canOpenManagerStaffHome(f: HomeAccessFacts): boolean {
  if (f.isSystem) return false;
  if (f.isAdmin) return true;
  // OGS-226: qua hàm dùng chung v63HasRole — Sales & Operation (dựng trên Nhân viên kinh doanh) mở được như Staff; vai gộp Tài chính &
  // Nhân sự thì không (không có vai ceo / mgr / staff bên trong).
  if (parseV63Roles(f.v63Role).length > 0) return HOME_V63_ROLES.some((r) => v63HasRole(f.v63Role, r));
  if (f.scope.kind === "all") return true;
  return f.scope.groups.some((g) => g === "manager" || g === "staff");
}

// ---------- Kết quả từng thẻ ----------

/** Kết quả 1 thẻ: lỗi của thẻ này không làm hỏng thẻ khác. */
export type HomeSection<T> = { status: "ok"; data: T } | { status: "error" };

export const sectionOk = <T>(data: T): HomeSection<T> => ({ status: "ok", data });
export const SECTION_ERROR: HomeSection<never> = { status: "error" };

/**
 * Thẻ "Mục tiêu NMV của Nhãn" có hiện không (OGS-293): ẩn khi không có Nhãn nào VÀ người xem không nhập được mục tiêu (chỉ Manager /
 * Staff nhập được). Thẻ lỗi vẫn hiện để có nút Thử lại.
 */
export function showBrandNmvCard(section: HomeSection<readonly unknown[]>, canWriteTarget: boolean): boolean {
  if (canWriteTarget || section.status === "error") return true;
  return section.data.length > 0;
}

// ---------- Việc hôm nay ----------

export interface HomeTask {
  /** Mã việc (vd OGS-12); null = việc chưa có mã. */
  code: string | null;
  title: string;
  /** Hạn "YYYY-MM-DD". */
  deadline: Ymd;
  status: string;
  overdue: boolean;
  href: string;
}

/** Việc của tôi đã nạp (entries của loadMyWork) — chỉ các trường cần. */
export interface TaskEntryLike {
  key: string | null;
  title: string;
  status: string;
  deadline: Ymd | null;
  space: { id: string };
  workItemId: string;
}

const CLOSED = new Set<string>(CLOSED_STATUSES);

/**
 * Việc hôm nay (Q3 — Anna giữ A): việc giao cho tôi, chưa xong, hạn đến hôm nay hoặc đã quá hạn. Quá hạn trước, rồi theo hạn tăng dần;
 * tối đa `limit`. `hrefOf` = link mở việc (subtask mở việc cha).
 */
export function pickTodayTasks(
  entries: readonly TaskEntryLike[],
  today: Ymd,
  hrefOf: (spaceId: string, workItemId: string) => string,
  limit = HOME_LIST_LIMIT,
): HomeTask[] {
  return entries
    .filter((e): e is TaskEntryLike & { deadline: Ymd } => !CLOSED.has(e.status) && e.deadline !== null && e.deadline <= today)
    .map((e) => ({
      code: e.key,
      title: e.title,
      deadline: e.deadline,
      status: e.status,
      overdue: e.deadline < today,
      href: hrefOf(e.space.id, e.workItemId),
    }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title, "vi"))
    .slice(0, limit);
}

// ---------- Khách và dự án của tôi ----------

/**
 * Trạng thái HĐ / phụ lục tính vào Giá trị HĐ (Anna chốt Q2 21/12: HĐ và phụ lục đang hiệu lực, bỏ nháp và đã hủy). Danh mục Finance
 * không có "Nháp": coi "Đang review HD" và "Chờ ký" (chưa ký) là nháp, "Hủy" là đã hủy — còn lại tính. OGS-240: "Đang nghiệm thu" tính
 * (cùng nhóm "Đang thực hiện"); "Tạm dừng" đã bỏ khỏi danh sách chọn nhưng HĐ cũ còn chữ này → vẫn tính.
 */
export const HOME_CONTRACT_STATUSES: readonly AnyContractStatus[] = ["Đã ký", "Đang thực hiện", "Đang nghiệm thu", "Tạm dừng", "Hoàn thành", "Đã thanh lý"];

export interface HomeCustomer {
  id: string;
  name: string;
  /** Số dự án gắn khách. */
  projectCount: number;
  /** Giá trị HĐ (VND, chưa VAT). null = người xem không có quyền xem Giá trị HĐ. */
  contractValue: number | null;
  href: string;
}

export interface CustomerFact {
  id: string;
  name: string;
  spaceId: string;
}

export interface CustomerProjectFact {
  customerId: string;
  projectId: string;
}

export interface ContractFact {
  projectId: string | null;
  status: string;
  valueExVat: number;
}

/**
 * Khách của thẻ: ở space CRM người xem mở được (`spaceWhere` — thành viên + allowedSpaceWhere, Admin mọi space) VÀ luật xem khách theo
 * team (OGS-174 — customerViewWhere: Manager / Staff chỉ khách team mình hoặc mình phụ trách). Luôn AND, không bao giờ nới.
 */
export function homeCustomersWhere(scope: WorkViewScope, spaceWhere: Prisma.SpaceWhereInput): Prisma.CrmCustomerWhereInput {
  return { AND: [{ space: { AND: [{ type: "CRM" }, spaceWhere] } }, customerViewWhere(scope)] };
}

/**
 * Dòng thẻ khách: số dự án (dự án gắn khách — bảng gắn hoặc dự án cấp từ phụ lục của khách) + Giá trị HĐ (tổng chưa VAT của HĐ và phụ
 * lục thuộc các dự án đó, trạng thái trong HOME_CONTRACT_STATUSES). Có quyền xem tiền: xếp Giá trị HĐ giảm dần, bằng nhau theo tên;
 * không có quyền: theo tên. Tối đa `limit`.
 */
export function rankHomeCustomers(input: {
  customers: readonly CustomerFact[];
  links: readonly CustomerProjectFact[];
  contracts: readonly ContractFact[] | null;
  hrefOf: (spaceId: string, customerId: string) => string;
  limit?: number;
}): HomeCustomer[] {
  const projectsOf = new Map<string, Set<string>>();
  for (const l of input.links) {
    const set = projectsOf.get(l.customerId) ?? new Set<string>();
    set.add(l.projectId);
    projectsOf.set(l.customerId, set);
  }
  const valueOfProject = new Map<string, number>();
  const counted = new Set<string>(HOME_CONTRACT_STATUSES);
  for (const c of input.contracts ?? []) {
    if (!c.projectId || !counted.has(c.status) || !Number.isFinite(c.valueExVat)) continue;
    valueOfProject.set(c.projectId, (valueOfProject.get(c.projectId) ?? 0) + c.valueExVat);
  }
  const withMoney = input.contracts !== null;
  const rows: HomeCustomer[] = input.customers.map((c) => {
    const projects = projectsOf.get(c.id) ?? new Set<string>();
    let value = 0;
    for (const p of projects) value += valueOfProject.get(p) ?? 0;
    return { id: c.id, name: c.name, projectCount: projects.size, contractValue: withMoney ? value : null, href: input.hrefOf(c.spaceId, c.id) };
  });
  const byName = (a: HomeCustomer, b: HomeCustomer) => a.name.localeCompare(b.name, "vi") || a.id.localeCompare(b.id);
  rows.sort(withMoney ? (a, b) => (b.contractValue ?? 0) - (a.contractValue ?? 0) || byName(a, b) : byName);
  return rows.slice(0, input.limit ?? HOME_LIST_LIMIT);
}

// ---------- Thông báo công ty ----------

export type HomeNoticeTab = "info" | "market";

export interface HomeNotice {
  id: string;
  title: string;
  tab: HomeNoticeTab;
  /** ISO — lúc cập nhật. */
  updatedAt: string;
  href: string;
}

/**
 * Điều kiện DB của bài Hub ở Trang chủ: ĐÚNG điều kiện danh sách Company Hub (quyền Xem + mức chia sẻ + Market chỉ bản Đã duyệt với
 * người không quản lý), không thêm bộ lọc nào. Onboarding: bài Đào tạo có đánh dấu gói onboarding.
 */
export function homeHubWhere(viewer: HubViewer, tab: HomeNoticeTab | "training"): object {
  const base = hubListWhere(viewer, tab, EMPTY_HUB_FILTERS);
  return tab === "training" ? { AND: [base, { inOnboarding: true }] } : base;
}

/** Bài mới nhất của Company Info + Market Update (đã lọc quyền ở DB) — cập nhật mới nhất trước, tối đa `limit`. */
export function mergeHomeNotices(notices: readonly HomeNotice[], limit = HOME_LIST_LIMIT): HomeNotice[] {
  return [...notices]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

// ---------- Bắt đầu với OS ----------

export const DEFAULT_ONBOARDING_STEPS = ["findTasks", "openClients", "submitResult"] as const;
export type OnboardingStepKey = (typeof DEFAULT_ONBOARDING_STEPS)[number];

export type HomeOnboarding =
  | { kind: "hub"; items: { id: string; title: string; href: string }[] }
  | { kind: "default"; steps: { key: OnboardingStepKey; href: string }[] };

/**
 * Q5 (Anna giữ A + fallback): bài Onboarding của Company Hub (đã xếp theo thứ tự gói onboarding); không có bài nào → 3 bước cố định:
 * Tìm việc (→ Việc của tôi), Mở khách và dự án (→ danh sách khách), Nộp kết quả (→ Việc của tôi).
 */
export function homeOnboarding(
  items: readonly { id: string; title: string; href: string }[],
  hrefs: { myWork: string; clients: string },
  limit = HOME_LIST_LIMIT,
): HomeOnboarding {
  if (items.length > 0) return { kind: "hub", items: items.slice(0, limit).map((i) => ({ id: i.id, title: i.title, href: i.href })) };
  const href: Record<OnboardingStepKey, string> = { findTasks: hrefs.myWork, openClients: hrefs.clients, submitResult: hrefs.myWork };
  return { kind: "default", steps: DEFAULT_ONBOARDING_STEPS.map((key) => ({ key, href: href[key] })) };
}

// ---------- Dữ liệu cả trang + API ----------

export interface ManagerStaffHome {
  today: Ymd;
  tasks: HomeSection<HomeTask[]>;
  customers: HomeSection<HomeCustomer[]>;
  notices: HomeSection<{ items: HomeNotice[]; canOpenHub: boolean }>;
  onboarding: HomeSection<HomeOnboarding>;
  /** OGS-213: Mục tiêu NMV của Nhãn — tháng này + % lũy kế, tối đa HOME_LIST_LIMIT nhãn. */
  brandNmv: HomeSection<HomeBrandNmv[]>;
}

/** Trường được phép trả của từng thẻ (spec mục 6 + Giá trị HĐ của Q2 + href). Test kiểm dữ liệu trả về không vượt danh sách này. */
export const HOME_FIELDS = {
  task: ["code", "title", "deadline", "status", "overdue", "href"],
  customer: ["id", "name", "project_count", "contract_value", "href"],
  notice: ["id", "title", "tab", "updated_at", "href"],
  onboardingItem: ["id", "title", "href"],
  onboardingStep: ["key", "href"],
  brandNmv: ["brand_id", "brand_name", "customer_name", "target", "actual", "month_pct", "ytd_pct", "href"],
} as const;

type ApiSection<T> = { status: "ok"; data: T } | { status: "error" };

const mapSection = <T, U>(s: HomeSection<T>, f: (data: T) => U): ApiSection<U> => (s.status === "ok" ? { status: "ok", data: f(s.data) } : { status: "error" });

/** Dữ liệu GET /api/v1/home (snake_case như các API v1 khác) — dựng lại từng trường, không trả nguyên bản ghi. */
export function homeApiDto(home: ManagerStaffHome) {
  return {
    today: home.today,
    tasks: mapSection(home.tasks, (rows) =>
      rows.map((t) => ({ code: t.code, title: t.title, deadline: t.deadline, status: t.status, overdue: t.overdue, href: t.href })),
    ),
    customers: mapSection(home.customers, (rows) =>
      rows.map((c) => ({ id: c.id, name: c.name, project_count: c.projectCount, contract_value: c.contractValue, href: c.href })),
    ),
    notices: mapSection(home.notices, (d) => ({
      can_open_hub: d.canOpenHub,
      items: d.items.map((n) => ({ id: n.id, title: n.title, tab: n.tab, updated_at: n.updatedAt, href: n.href })),
    })),
    onboarding: mapSection(home.onboarding, (o) =>
      o.kind === "hub"
        ? { kind: o.kind, items: o.items.map((i) => ({ id: i.id, title: i.title, href: i.href })) }
        : { kind: o.kind, steps: o.steps.map((s) => ({ key: s.key, href: s.href })) },
    ),
    brand_nmv: mapSection(home.brandNmv, (rows) =>
      rows.map((b) => ({
        brand_id: b.brandId,
        brand_name: b.brandName,
        customer_name: b.customerName,
        target: b.target,
        actual: b.actual,
        month_pct: b.monthPct,
        ytd_pct: b.ytdPct,
        href: b.href,
      })),
    ),
  };
}
