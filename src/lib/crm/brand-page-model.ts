import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { canSeeCommerceTab, isCommercialScope } from "@/lib/crm/customer-profile-model";
import { salesTargetCan } from "@/lib/crm/brand-sales-target-model";
import type { QuoteStatusValue } from "@/lib/quotes/quote-model";
import type { AnnexStatusValue } from "@/lib/annexes/annex-model";
import type { BudgetStatusValue } from "@/lib/budgets/budget-model";

// Trang Nhãn hàng (W25 — OGS-216, Mockup V6.3) — THUẦN, dùng chung server / client / test (brand-page-model.test.ts).
// Đường dẫn: /spaces/<space>/customers/<khách>/brands/<nhãn>?tab=… — 9 tab đúng thứ tự + tab thứ 10 "Mục tiêu GMV/NMV" (OGS-213) + tab thứ 11 "Vận hành sàn" (OGS-215). Tab chưa có nội dung hiện "Đang xây dựng"
// (còn Dự án và Vận hành thương mại — TASK-0233/0234; Brief đề xuất có nội dung từ OGS-199).
// Quyền tab (spec mục 8) — tính ở máy chủ mỗi lượt:
//  - Brief đề xuất: CEO / Commercial Manager / Commercial Staff mở được; chỉ Finance / chỉ People thấy tab KHOÁ (tên + biểu tượng khoá).
//  - Vận hành thương mại: cùng luật tab cùng tên ở hồ sơ khách (canSeeCommerceTab — OGS-210); không đủ quyền → ẩn hẳn.
//  - Phụ lục & PRJ: ai xem được phụ lục ở Tài chính (annexCan "view" — CEO / Finance) thấy danh sách; người khác thấy tab KHOÁ.
//  - Mục tiêu GMV/NMV (OGS-213): CEO / Commercial Manager / Commercial Staff (salesTargetCan.view); chỉ Finance / chỉ People → ẩn hẳn.
// Mở link ?tab= sai, tab khoá hoặc tab ẩn → về Tổng quan (resolveBrandTab).

export const BRAND_TABS = [
  "overview",
  "brief",
  "pre-contract",
  "quotes",
  "pre-sign",
  "annexes",
  "plan-budget",
  "projects",
  "commerce",
  "sales-target",
  "ops",
] as const;
export type BrandTab = (typeof BRAND_TABS)[number];

/** Tab có nội dung (OGS-211, Brief đề xuất — OGS-199, Mục tiêu GMV/NMV — OGS-213, Vận hành sàn — OGS-215). 2 tab còn lại (Dự án, Vận hành thương mại) hiện "Đang xây dựng". */
export const BRAND_LIVE_TABS: readonly BrandTab[] = [
  "overview",
  "brief",
  "pre-contract",
  "quotes",
  "pre-sign",
  "annexes",
  "plan-budget",
  "sales-target",
  "ops",
];

export type BrandTabState = "open" | "locked";

export interface BrandTabEntry {
  key: BrandTab;
  state: BrandTabState;
}

export interface BrandViewer {
  /** Phạm vi xem OGS-174 (session.user.workScope). */
  scope: WorkViewScope | undefined;
  /** Quyền commerce.view (như /commerce). */
  commerceView: boolean;
  /** Xem được phụ lục ở Tài chính (annexCan "view"). */
  annexView: boolean;
}

export function isBrandTab(value: unknown): value is BrandTab {
  return typeof value === "string" && (BRAND_TABS as readonly string[]).includes(value);
}

/** Trạng thái 1 tab với người xem: mở / khoá / null = ẩn hẳn. */
export function brandTabState(tab: BrandTab, viewer: BrandViewer): BrandTabState | null {
  switch (tab) {
    case "brief":
      return isCommercialScope(viewer.scope) ? "open" : "locked";
    case "annexes":
      return viewer.annexView ? "open" : "locked";
    case "commerce":
      return canSeeCommerceTab(viewer.scope, viewer.commerceView) ? "open" : null;
    case "sales-target":
      return salesTargetCan(viewer.scope).view ? "open" : null;
    // OGS-215 — Vận hành sàn (bật tắt sàn × nhóm, PRJ, Sinh kỳ này): CEO / Manager / Staff thấy (chỉ Manager / Admin sửa); Finance,
    // People không thấy.
    case "ops":
      return isCommercialScope(viewer.scope) ? "open" : null;
    default:
      return "open";
  }
}

/** Tab trên thanh tab (đúng thứ tự), bỏ tab ẩn. */
export function visibleBrandTabs(viewer: BrandViewer): BrandTabEntry[] {
  const out: BrandTabEntry[] = [];
  for (const key of BRAND_TABS) {
    const state = brandTabState(key, viewer);
    if (state) out.push({ key, state });
  }
  return out;
}

/** ?tab= → tab được mở. Sai / khoá / ẩn → Tổng quan (spec mục 9). */
export function resolveBrandTab(raw: string | readonly string[] | undefined, tabs: readonly BrandTabEntry[]): BrandTab {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return tabs.some((t) => t.key === v && t.state === "open") ? (v as BrandTab) : "overview";
}

/** Đường dẫn trang Nhãn (Tổng quan = không ?tab). */
export function brandPageHref(spaceId: string, customerId: string, brandId: string, tab: BrandTab = "overview"): string {
  const base = `/spaces/${spaceId}/customers/${customerId}/brands/${brandId}`;
  return tab === "overview" ? base : `${base}?tab=${tab}`;
}

// =====================================================================================================================================
// OGS-211 — nội dung 6 tab (Tổng quan, Việc trước hợp đồng, Báo giá & xác nhận, Việc triển khai trước ký, Phụ lục & PRJ, Kế hoạch &
// ngân sách). Luật thuần: suy "Bước hiện tại" + 7 bước luồng ra tiền, chia việc tab 3 / tab 5, lọc hợp đồng theo Nhãn, lượt duyệt báo
// giá, bảng kế hoạch / ngân sách đã cắt số theo quyền tiền OGS-170.
// =====================================================================================================================================

// ---------- Luồng ra tiền 7 bước ----------

/** 7 bước thẻ "Luồng ra tiền" (Tổng quan). OGS-368: cấp PRJ ngay sau khi khách xác nhận báo giá (không chờ phụ lục ký) → Cấp PRJ đứng trước
 *  2 bước phụ lục. */
export const MONEY_FLOW_STEPS = ["brief", "quote-approved", "quote-sent", "quote-confirmed", "prj-issued", "annex-approved", "annex-signed"] as const;
export type MoneyFlowStep = (typeof MONEY_FLOW_STEPS)[number];

/**
 * "Bước hiện tại" (ô số ở Tổng quan) — chỉ số = số bước đã xong liền mạch từ đầu: chưa có báo giá → Báo giá chờ duyệt → Báo giá đã duyệt →
 * Chờ khách xác nhận → Chờ cấp PRJ → Đang soạn phụ lục → Phụ lục chờ ký → Phụ lục đã ký (OGS-368).
 */
export const BRAND_STAGES = [
  "no-quote",
  "quote-pending",
  "quote-approved",
  "awaiting-confirm",
  "awaiting-prj",
  "drafting-annex",
  "annex-awaiting-sign",
  "annex-signed",
] as const;
export type BrandStage = (typeof BRAND_STAGES)[number];

export interface FlowQuoteFact {
  version: number;
  status: QuoteStatusValue;
}

export interface FlowAnnexFact {
  status: AnnexStatusValue;
  /** CEO đã duyệt phụ lục (OGS-368 — ghi riêng, không còn là 1 trạng thái). */
  ceoApproved?: boolean;
}

export interface BrandFlowFacts {
  quotes: readonly FlowQuoteFact[];
  annexes: readonly FlowAnnexFact[];
  /** Số PRJ cấp từ Nhãn (theo phụ lục hoặc theo hợp đồng). */
  projectCount: number;
}

export interface BrandFlow {
  /** Phiên bản báo giá mới nhất (null = chưa có báo giá). */
  latestVersion: number | null;
  latestStatus: QuoteStatusValue | null;
  stage: BrandStage;
  done: Record<MoneyFlowStep, boolean>;
  /** Bước đang chờ (bước đầu tiên chưa xong) — null khi đã xong cả 7. */
  current: MoneyFlowStep | null;
  /** Khách đã xác nhận đúng bản (Cửa 1) — mở tab Việc triển khai trước ký và Phụ lục. */
  confirmed: boolean;
}

/**
 * Suy luồng ra tiền từ báo giá + phụ lục của Nhãn (spec mục 5). Bước 1 xong khi có ≥ 1 phiên bản báo giá (giả định G3 — tab Brief chưa làm).
 * OGS-368: PRJ cấp theo báo giá CEO duyệt + email khách đồng ý; phụ lục theo dõi sau. Phụ lục «Không áp dụng» coi như xong 2 bước phụ lục.
 * Mỗi bước chỉ tính xong khi bước trước đã xong (spec OGS-211 mục 4).
 */
export function brandFlow(f: BrandFlowFacts): BrandFlow {
  const latest = f.quotes.reduce<FlowQuoteFact | null>((best, q) => (!best || q.version > best.version ? q : best), null);
  const has = (...s: AnnexStatusValue[]) => f.annexes.some((a) => s.includes(a.status));
  const prj = f.projectCount > 0;
  const signed = has("SIGNED", "NOT_APPLICABLE");
  const annexApproved = signed || has("SENT", "WAITING_SIGN") || f.annexes.some((a) => a.ceoApproved);
  const confirmed = f.quotes.some((q) => q.status === "CONFIRMED");
  const sent = confirmed || latest?.status === "SENT";
  const approved = sent || latest?.status === "CEO_APPROVED";
  const raw: Record<MoneyFlowStep, boolean> = {
    brief: f.quotes.length > 0,
    "quote-approved": approved,
    "quote-sent": sent,
    "quote-confirmed": confirmed,
    "annex-approved": annexApproved,
    "annex-signed": signed,
    "prj-issued": prj,
  };
  const done = {} as Record<MoneyFlowStep, boolean>;
  let prev = true;
  let count = 0;
  for (const step of MONEY_FLOW_STEPS) {
    done[step] = prev && raw[step];
    prev = done[step];
    if (done[step]) count += 1;
  }
  return {
    latestVersion: latest?.version ?? null,
    latestStatus: latest?.status ?? null,
    stage: BRAND_STAGES[count],
    done,
    current: MONEY_FLOW_STEPS[count] ?? null,
    confirmed: done["quote-confirmed"],
  };
}

// ---------- Việc trước hợp đồng (tab 3) / Việc triển khai trước ký (tab 5) ----------

/**
 * Mốc chia việc (spec mục 6, giả định G4): giờ LƯU xác nhận hợp lệ đầu tiên của Nhãn (quote_confirmations.created_at, không lấy "Ngày xác
 * nhận" người nhập). Chưa có xác nhận hợp lệ → null.
 */
export function preSignMilestone(confirmations: readonly { result: string; createdAt: Date }[]): Date | null {
  let first: Date | null = null;
  for (const c of confirmations) {
    if (c.result !== "VALID") continue;
    if (!first || c.createdAt.getTime() < first.getTime()) first = c.createdAt;
  }
  return first;
}

/** Việc tạo trước mốc → tab 3; từ mốc trở đi → tab 5. Chưa có mốc → mọi việc ở tab 3. Giữ thứ tự đầu vào. */
export function splitBrandTasks<T extends { createdAt: Date }>(tasks: readonly T[], milestone: Date | null): { preContract: T[]; preSign: T[] } {
  if (!milestone) return { preContract: [...tasks], preSign: [] };
  const at = milestone.getTime();
  const preContract: T[] = [];
  const preSign: T[] = [];
  for (const t of tasks) (t.createdAt.getTime() < at ? preContract : preSign).push(t);
  return { preContract, preSign };
}

// ---------- Hợp đồng & Thanh toán theo Nhãn (tab 6) ----------

export interface CustomerProjectFact {
  id: string;
  /** PRJ cấp theo phụ lục / hợp đồng (V6.3). Dự án tạo theo cách cũ = false. */
  issued: boolean;
  /** PRJ cấp từ đúng Nhãn đang xem. */
  fromBrand: boolean;
}

/**
 * Dự án của khách có hợp đồng hiện ở khối Hợp đồng & Thanh toán của Nhãn (giả định G5): PRJ cấp từ Nhãn này + dự án của khách chưa gắn
 * Nhãn nào (tạo theo cách cũ, không cấp từ phụ lục / hợp đồng). PRJ cấp từ Nhãn khác bị loại.
 */
export function brandContractProjectIds(projects: readonly CustomerProjectFact[]): string[] {
  return projects.filter((p) => p.fromBrand || !p.issued).map((p) => p.id);
}

// ---------- Báo giá: duyệt và gửi (tab 4) ----------

/** 4 bước thẻ "Duyệt và gửi bản v{n}". */
export const QUOTE_APPROVAL_STEPS = ["mgr", "ceo", "send", "confirm"] as const;
export type QuoteApprovalStep = (typeof QUOTE_APPROVAL_STEPS)[number];

const QUOTE_PROGRESS: Record<QuoteStatusValue, number> = {
  DRAFT: 0,
  PENDING_MANAGER: 0,
  PENDING_CEO: 1,
  CEO_APPROVED: 2,
  SENT: 3,
  CONFIRMED: 4,
  SUPERSEDED: 0,
};

export function quoteApprovalDone(status: QuoteStatusValue): Record<QuoteApprovalStep, boolean> {
  const n = QUOTE_PROGRESS[status];
  return { mgr: n >= 1, ceo: n >= 2, send: n >= 3, confirm: n >= 4 };
}

/** Các nút của người xem (quoteAbilities — máy chủ vẫn kiểm lại). */
export interface QuoteTurnAbilities {
  submit: boolean;
  "mgr-approve": boolean;
  "ceo-approve": boolean;
  send: boolean;
  confirm: boolean;
}

/** Lượt của bản mới nhất: nút người xem bấm được, form lưu xác nhận, hay dòng chờ (spec mục 7, tab 4). */
export type QuoteTurn =
  | { kind: "action"; action: "submit" | "mgr-approve" | "ceo-approve" | "send" }
  | { kind: "confirm-form" }
  | { kind: "wait"; for: "submit" | "mgr" | "ceo" | "send" | "confirm" }
  | { kind: "done" };

/**
 * Nháp → người soạn nộp; Chờ Manager rà → Manager (CEO không bấm thay để giữ đủ 2 cấp duyệt trên trang Nhãn); Chờ CEO duyệt → CEO;
 * CEO đã duyệt → Manager / Staff / CEO gửi khách; Đã gửi → Commercial Manager / CEO lưu xác nhận. Không đúng lượt → dòng chờ.
 */
export function quoteTurn(status: QuoteStatusValue, can: QuoteTurnAbilities): QuoteTurn {
  switch (status) {
    case "DRAFT":
      return can.submit ? { kind: "action", action: "submit" } : { kind: "wait", for: "submit" };
    case "PENDING_MANAGER":
      return can["mgr-approve"] && !can["ceo-approve"] ? { kind: "action", action: "mgr-approve" } : { kind: "wait", for: "mgr" };
    case "PENDING_CEO":
      return can["ceo-approve"] ? { kind: "action", action: "ceo-approve" } : { kind: "wait", for: "ceo" };
    case "CEO_APPROVED":
      return can.send ? { kind: "action", action: "send" } : { kind: "wait", for: "send" };
    case "SENT":
      return can.confirm ? { kind: "confirm-form" } : { kind: "wait", for: "confirm" };
    case "CONFIRMED":
    case "SUPERSEDED":
      return { kind: "done" };
  }
}

/** Nút "Sửa, tạo v{n+1}": chỉ khi bản mới nhất chưa gửi khách (spec mục 7). */
export const canReviseQuote = (status: QuoteStatusValue): boolean =>
  status === "DRAFT" || status === "PENDING_MANAGER" || status === "PENDING_CEO" || status === "CEO_APPROVED";

// ---------- Kế hoạch & ngân sách (tab 7) ----------

export interface BudgetSheetPlanSource {
  plan: { id: string; period: string; status: BudgetStatusValue };
  budgets: readonly {
    id: string;
    period: string;
    status: BudgetStatusValue;
    amountLimit: number;
    committed: number;
    used: number;
    project: { code: string | null; name: string } | null;
  }[];
}

export interface BudgetSheetRow {
  key: string;
  kind: "plan" | "budget";
  id: string;
  period: string;
  status: BudgetStatusValue;
  project: { code: string | null; name: string } | null;
  /** Chỉ có khi người xem có quyền tiền (OGS-170). Kế hoạch = tổng Hạn mức các ngân sách của kế hoạch. */
  amount?: number;
}

export interface BudgetSheetTotals {
  limit: number;
  used: number;
  committed: number;
  remaining: number;
}

export interface BudgetSheet {
  rows: BudgetSheetRow[];
  /** 4 ô số của kỳ mới nhất — chỉ có khi người xem có quyền tiền. */
  totals?: BudgetSheetTotals;
  /** Kỳ mới nhất (null = chưa có kế hoạch). */
  period: string | null;
  /** Việc thuộc kế hoạch đã mở: CEO đã duyệt kế hoạch kỳ mới nhất VÀ mọi ngân sách của kế hoạch đó (giả định G1). */
  unlocked: boolean;
}

/**
 * Bảng "Cửa 2 · Kế hoạch, ngân sách và yêu cầu chi": mỗi kỳ 1 dòng Kế hoạch triển khai tháng + các dòng Ngân sách tháng (theo dự án).
 * `seeMoney` = false (Manager / Staff không có quyền tiền OGS-170) → dòng KHÔNG có khoá `amount`, không có `totals` — cắt ngay khi dựng dữ
 * liệu ở máy chủ, không chỉ ẩn trên giao diện. Kỳ mới nhất trước (đầu vào đã sắp).
 */
export function brandBudgetSheet(plans: readonly BudgetSheetPlanSource[], seeMoney: boolean): BudgetSheet {
  const rows: BudgetSheetRow[] = [];
  for (const p of plans) {
    const planRow: BudgetSheetRow = { key: `plan-${p.plan.id}`, kind: "plan", id: p.plan.id, period: p.plan.period, status: p.plan.status, project: null };
    if (seeMoney) planRow.amount = p.budgets.reduce((s, b) => s + b.amountLimit, 0);
    rows.push(planRow);
    for (const b of p.budgets) {
      const row: BudgetSheetRow = { key: `budget-${b.id}`, kind: "budget", id: b.id, period: b.period, status: b.status, project: b.project };
      if (seeMoney) row.amount = b.amountLimit;
      rows.push(row);
    }
  }
  const latest = plans[0] ?? null;
  const sheet: BudgetSheet = {
    rows,
    period: latest?.plan.period ?? null,
    unlocked: !!latest && latest.plan.status === "APPROVED" && latest.budgets.every((b) => b.status === "APPROVED"),
  };
  if (seeMoney) {
    const t = { limit: 0, used: 0, committed: 0, remaining: 0 };
    for (const b of latest?.budgets ?? []) {
      t.limit += b.amountLimit;
      t.used += b.used;
      t.committed += b.committed;
    }
    t.remaining = t.limit - t.used - t.committed;
    sheet.totals = t;
  }
  return sheet;
}
