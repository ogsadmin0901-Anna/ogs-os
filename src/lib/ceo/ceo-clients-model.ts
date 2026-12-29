// Tab 4 «Danh mục khách hàng» của CEO Command Center (/ceo?tab=clients — OGS-190, làm lại ở OGS-341) — luật THUẦN (không db, không giờ hệ
// thống: "hôm nay" do người gọi truyền vào). Test: ceo-clients-model.test.ts. Đọc DB: ceo-clients-server.ts. Giao diện: ceo-clients-*.tsx.
//
// Thứ tự màn: 4 thẻ KPI (+ Renewal, Churn «Chưa có dữ liệu») → biểu đồ → bảng 5 trạng thái → bảng khách. Chỉ xem, không nhập.
//  - Kỳ = bộ chọn kỳ CHUNG (?ky= / cookie — ceo-period-model.ts). Kỳ chưa tới (YTD năm sau) → mọi số 0 / trống, không lỗi.
//  - DOANH THU (OGS-341 Q1-A): KHÔNG có luật thứ hai — lấy ĐÚNG PlanView của Tab 1 (radar-server.ts loadPlanViewWithOverdue):
//      · Tổng của tab = Revenue Actual khối D (hoá đơn loại Dịch vụ, ngày hoá đơn trong kỳ, GỒM VAT — loadPlanActuals).
//      · Doanh thu từng khách = cột Doanh thu ghi nhận của khối E Client Cashflow (cùng hoá đơn, cùng cách nối hoá đơn → khách; mỗi khách
//        1 dòng dù nhiều hợp đồng / nhãn).
//      · «Chưa gắn khách» = dòng chưa gắn khách của E + phần lệch làm tròn VAT giữa D (gộp theo VAT% rồi làm tròn) và E (làm tròn từng hoá
//        đơn) + doanh thu của khách không còn trong CRM → tổng các dòng LUÔN = Revenue Actual Tab 1 (AC1).
//  - Margin = Doanh thu ghi nhận − chi phí gắn hợp đồng của khách (Đã chi + Dự chi tiếp của E). Tier = Tier khối A (thu Dịch vụ bình quân
//    tháng so với ngưỡng A / B của Cài đặt Radar — tiersOf). Không có dòng E → «Chưa có dữ liệu» (không hiện 0).
//  - Khách = mọi khách của mọi space CRM (CEO). Active = số khách trạng thái «Đang hoạt động»; Khách mới = hồ sơ tạo trong kỳ (giờ VN).
//  - Pipeline = Σ giá trị dự kiến các Deal chưa Thắng / Thua (pha Lead + Qualified, không trọng số). Pha của Deal: stage có tên chuẩn → pha
//    chuẩn (deal-model.ts), stage tự thêm → pha của stage, stage cũ không có pha → dealOutcome (Won / Lost / còn lại Lead). Deal Hủy
//    (việc CANCELLED) hoặc đã đóng việc (DONE) mà stage vẫn mở → không tính (như số Deal mở của màn Khách hàng).
//  - Tập trung Top 5 = doanh thu 5 khách lớn nhất (không tính «Chưa gắn khách») ÷ tổng doanh thu kỳ; tổng = 0 → «—».
//  - HĐ hết hạn = ngày kết thúc gần nhất (≥ hôm nay) của các hợp đồng còn hiệu lực (Đã ký / Đang thực hiện / Đang nghiệm thu).
//  - Risk (Q3-A): nợ quá hạn (Dự thu Dịch vụ của Radar quá hạn thanh toán) · HĐ hết hạn trong 30 ngày tới · trạng thái «Tạm hoãn».
//  - Quyền tiền (finance.view): không có → không đọc / không có số tiền nào (Revenue, Margin, Tier, Pipeline, Top 5, nợ quá hạn), chỉ số khách.

import { addDays, type Ymd } from "@/lib/calendar-time";
import { CLIENT_STATUSES, isClientStatus, statusFromLegacyName, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";
import { NONE_FILTER } from "@/lib/crm/customer-list-filter";
import { customerListCodec } from "@/lib/crm/customer-list-query";
import { canonicalDealStage } from "@/lib/crm/deal-model";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { RADAR_TIERS, type RadarTier } from "@/lib/ceo/radar-model";
import { tiersOf, type PlanView } from "@/lib/ceo/radar-plan-model";

export const NO_CLIENT_STATUS = "none" as const;
export type ClientRowKey = ClientStatusValue | typeof NO_CLIENT_STATUS;

/** Giá trị lọc "chưa có" (khách không có nhãn / PIC / Tier). */
export const FILTER_NONE = "__none__";
/** HĐ hết hạn trong số ngày này → cờ Risk. */
export const RISK_EXPIRY_DAYS = 30;
/** Hợp đồng "còn hiệu lực" (chữ DB của finance-catalog.ts CONTRACT_STATUSES). */
export const EFFECTIVE_CONTRACT_STATUSES: readonly string[] = ["Đã ký", "Đang thực hiện", "Đang nghiệm thu"];
/** Số mục riêng của biểu đồ đóng góp; phần còn lại gộp «Khác». */
export const TOP_N = 5;

export const DEAL_PHASES = ["LEAD", "QUALIFIED", "WON", "LOST"] as const;
export type DealPhase = (typeof DEAL_PHASES)[number];

export type ClientRisk = "overdue" | "expiring" | "paused";
export const CLIENT_RISKS: readonly ClientRisk[] = ["overdue", "expiring", "paused"];

// ---------- Dữ liệu vào ----------

export interface PortfolioCustomerFact {
  id: string;
  spaceId: string;
  name: string;
  code: string | null;
  /** crm_customer.status. */
  status: string;
  /** Người phụ trách khách (crm_customer.ownerId). */
  picId: string | null;
  picName: string | null;
  /** Ngày tạo hồ sơ (giờ VN). */
  createdYmd: Ymd;
  /** Tên các nhãn đang dùng (chưa ẩn). */
  brands: readonly string[];
}

export interface PortfolioDealFact {
  /** WorkItem.status. */
  workStatus: string;
  stageName: string | null;
  stagePhase: string | null;
  /** Giá trị dự kiến (dealValue). */
  value: number | null;
}

export interface PortfolioContractFact {
  customerId: string;
  status: string;
  endYmd: Ymd | null;
}

/** 1 mục danh mục "Trạng thái hồ sơ" cũ của 1 space CRM (link bảng trạng thái → danh sách khách đã lọc). */
export interface LegacyStatusItem {
  id: string;
  spaceId: string;
  name: string;
}

export interface CrmSpaceFact {
  id: string;
  /** ms — space tạo sớm nhất đứng đầu. */
  createdAt: number;
}

/** Số tiền lấy từ Tab 1 (moneySourceOf). */
export interface PortfolioMoneySource {
  /** Revenue Actual khối D (gồm VAT). */
  totalRevenue: number;
  /** Khối E Client Cashflow — mỗi khách 1 dòng; customerId null = «Chưa gắn khách». */
  rows: readonly { customerId: string | null; recognized: number; totalOut: number }[];
  /** customerId → Tier khối A. */
  tiers: Readonly<Record<string, RadarTier>>;
  /** Khách có nợ quá hạn; null = không đọc được. */
  overdueCustomerIds: readonly string[] | null;
}

/** PlanView Tab 1 → số tiền của tab. Khối D hoặc E báo lỗi → null (ô tiền «Chưa có dữ liệu», tab không sập). */
export function moneySourceOf(plan: PlanView, overdueCustomerIds: readonly string[] | null): PortfolioMoneySource | null {
  if (!plan.actuals || !plan.cashflow) return null;
  return {
    totalRevenue: plan.actuals.revenue,
    rows: plan.cashflow.rows.map((r) => ({ customerId: r.customerId, recognized: r.recognized, totalOut: r.totalOut })),
    tiers: tiersOf(plan.radar.clients),
    overdueCustomerIds,
  };
}

// ---------- Kết quả ----------

/** ok = có số tiền; noPermission = thiếu finance.view (chỉ số khách); error = đọc Finance lỗi («Chưa có dữ liệu»). */
export type MoneyState = "ok" | "noPermission" | "error";

export interface ClientStatusRow {
  key: ClientRowKey;
  count: number;
  /** null = không có số tiền (xem `money`). */
  revenue: number | null;
  /** % số khách trên tổng (0–1); tổng 0 → null. */
  countRatio: number | null;
  /** % doanh thu trên tổng (0–1); tổng 0 / không có tiền → null. */
  revenueRatio: number | null;
  /** Link danh sách khách đã lọc; null = không mở được. */
  href: string | null;
}

export type SliceKind = "item" | "noPic" | "noTier" | "other" | "unassigned";

export interface ContributionSlice {
  key: string;
  kind: SliceKind;
  /** Tên khách / PIC / Tier (kind = item). */
  label: string | null;
  amount: number;
  /** Phần trên tổng doanh thu kỳ (0–1); tổng 0 → null. */
  ratio: number | null;
}

export interface PipelinePoint {
  phase: DealPhase;
  count: number;
  /** null = không có quyền xem tiền. */
  value: number | null;
}

export interface ClientTableRow {
  id: string;
  spaceId: string;
  /** Hồ sơ CRM của khách. */
  href: string;
  name: string;
  code: string | null;
  brands: string[];
  picId: string | null;
  picName: string | null;
  status: ClientRowKey;
  /** null = chưa phân loại / không có tiền. */
  tier: RadarTier | null;
  /** null = «Chưa có dữ liệu» (không có dòng Client Cashflow trong kỳ / không có tiền). */
  revenue: number | null;
  margin: number | null;
  /** null = «Chưa có dữ liệu». */
  contractEnd: Ymd | null;
  risks: ClientRisk[];
}

export interface ClientPortfolio {
  period: { from: Ymd; to: Ymd; empty: boolean };
  money: MoneyState;
  kpis: {
    active: number;
    newClients: number;
    pipeline: { count: number; value: number | null };
    /** null = «—» (tổng doanh thu 0) hoặc không có tiền. */
    top5Share: number | null;
  };
  status: { rows: ClientStatusRow[]; total: { count: number; revenue: number | null } };
  /** Doanh thu «Chưa gắn khách» (null = không có tiền). Bảng trạng thái / bảng khách / biểu đồ đều có dòng này khi ≠ 0. */
  unassignedRevenue: number | null;
  /** = Revenue Actual Tab 1 cùng kỳ (null = không có tiền). */
  totalRevenue: number | null;
  charts: { byClient: ContributionSlice[]; byPic: ContributionSlice[]; byTier: ContributionSlice[]; pipeline: PipelinePoint[] };
  table: ClientTableRow[];
  /** Hợp đồng không đọc được → cột HĐ hết hạn «Chưa có dữ liệu», Risk thiếu lý do HĐ. */
  contractsError: boolean;
  /** Điều Risk chưa xét được cho mọi khách: "overdue" (không có tiền / không đọc được nợ quá hạn), "expiring" (hợp đồng lỗi). */
  riskUnchecked: ClientRisk[];
}

// ---------- Luật nhỏ ----------

const ratio = (n: number, total: number): number | null => (total !== 0 ? n / total : null);
const byName = (a: string, b: string) => a.localeCompare(b, "vi");

/** Space tạo sớm nhất (bằng giờ → theo id). */
export function firstSpaceId(spaces: readonly CrmSpaceFact[]): string | null {
  return [...spaces].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0]?.id ?? null;
}

/** Link danh sách Khách hàng của space lọc theo trạng thái mới (qua các mục cũ ánh xạ sang nó). Không có mục nào → null. */
export function clientStatusHref(status: ClientStatusValue, spaceId: string, catalog: readonly LegacyStatusItem[]): string | null {
  const ids = catalog.filter((c) => c.spaceId === spaceId && statusFromLegacyName(c.name) === status).map((c) => c.id);
  if (statusFromLegacyName(null) === status) ids.push(NONE_FILTER);
  if (ids.length === 0) return null;
  const codec = customerListCodec({ showSales: false, picIds: new Set(), sourceIds: new Set() });
  const params = codec.write({ ...codec.parse(new URLSearchParams()), status: ids });
  return `/spaces/${encodeURIComponent(spaceId)}/customers?${params.toString().replace(/%2C/gi, ",")}`;
}

/** Client 360 của 1 khách (OGS-356 — link dạng mới, không qua chuyển hướng của link cũ /customers/<id>). */
export const customerProfileHref = (spaceId: string, customerId: string): string =>
  clientsTabHref(encodeURIComponent(spaceId), "client", customerId);

/** Pha của 1 Deal; null = không tính (Deal Hủy, hoặc việc đã đóng mà stage còn mở). */
export function dealPhaseOf(d: PortfolioDealFact): DealPhase | null {
  if (d.workStatus === "CANCELLED") return null;
  const canonical = canonicalDealStage(d.stageName)?.phase ?? null;
  const own = (DEAL_PHASES as readonly string[]).includes(d.stagePhase ?? "") ? (d.stagePhase as DealPhase) : null;
  let phase: DealPhase | null = canonical ?? own;
  if (!phase) {
    const outcome = dealOutcome(d.workStatus, d.stageName, d.stagePhase);
    phase = outcome === "OPEN" ? "LEAD" : outcome;
  }
  if ((phase === "LEAD" || phase === "QUALIFIED") && d.workStatus === "DONE") return null;
  return phase;
}

/** Pipeline theo 4 pha (số Deal + tổng giá trị dự kiến). */
export function buildPipeline(deals: readonly PortfolioDealFact[], withMoney: boolean): PipelinePoint[] {
  const acc = new Map<DealPhase, { count: number; value: number }>(DEAL_PHASES.map((p) => [p, { count: 0, value: 0 }]));
  for (const d of deals) {
    const phase = dealPhaseOf(d);
    if (!phase) continue;
    const a = acc.get(phase)!;
    a.count++;
    a.value += d.value ?? 0;
  }
  return DEAL_PHASES.map((phase) => ({ phase, count: acc.get(phase)!.count, value: withMoney ? Math.round(acc.get(phase)!.value) : null }));
}

/** Ngày kết thúc gần nhất (≥ hôm nay) của các hợp đồng còn hiệu lực của từng khách. */
export function contractEndOf(contracts: readonly PortfolioContractFact[], today: Ymd): Map<string, Ymd> {
  const out = new Map<string, Ymd>();
  for (const c of contracts) {
    if (!c.endYmd || c.endYmd < today || !EFFECTIVE_CONTRACT_STATUSES.includes(c.status)) continue;
    const cur = out.get(c.customerId);
    if (!cur || c.endYmd < cur) out.set(c.customerId, c.endYmd);
  }
  return out;
}

/** Lý do Risk của 1 khách (theo thứ tự CLIENT_RISKS). */
export function risksOf(input: { status: string; contractEnd: Ymd | null; overdue: boolean; today: Ymd }): ClientRisk[] {
  const out: ClientRisk[] = [];
  if (input.overdue) out.push("overdue");
  if (input.contractEnd && input.contractEnd >= input.today && input.contractEnd <= addDays(input.today, RISK_EXPIRY_DAYS)) out.push("expiring");
  if (input.status === "PAUSED") out.push("paused");
  return out;
}

export type RiskLevel = "low" | "medium" | "high" | "unknown";

/**
 * Mức Risk cho pill của bảng khách (mockup Anna 28/12: Thấp / Vừa / Cao). Không cờ → Thấp; 1 lý do không phải nợ quá hạn → Vừa; nợ quá hạn
 * hoặc từ 2 lý do → Cao. Lý do cụ thể vẫn ghi dưới pill.
 * `unchecked` = điều chưa xét được (thiếu quyền tiền / đọc Finance hay hợp đồng lỗi): không cờ mà còn điều chưa xét → «Chưa đủ dữ liệu»
 * (unknown), KHÔNG hiện «Thấp» — tránh CEO tin khách an toàn khi chưa xét nợ quá hạn (góp ý UI/UX OGS-341).
 */
export function riskLevelOf(risks: readonly ClientRisk[], unchecked: readonly ClientRisk[] = []): RiskLevel {
  if (risks.length === 0) return unchecked.length > 0 ? "unknown" : "low";
  if (risks.includes("overdue") || risks.length >= 2) return "high";
  return "medium";
}

/** Margin % = margin ÷ doanh thu (doanh thu 0 / thiếu → null). */
export function marginRatioOf(revenue: number | null, margin: number | null): number | null {
  if (revenue === null || margin === null || revenue === 0) return null;
  return margin / revenue;
}

/** Độ dài thanh ngang (0–1) theo mục lớn nhất — "Doanh thu theo khách" của mockup (mục đầu = 100%). */
export function barRatios(values: readonly number[]): number[] {
  const max = Math.max(0, ...values.map((v) => Math.abs(v)));
  return values.map((v) => (max > 0 ? Math.abs(v) / max : 0));
}

/** Tìm nhanh trong bảng khách (ô "Tìm client, brand, PIC"): khớp tên / mã khách, nhãn, tên PIC — không phân biệt hoa thường / dấu. */
export function searchClientRows(rows: readonly ClientTableRow[], q: string): ClientTableRow[] {
  const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
  const needle = norm(q);
  if (!needle) return [...rows];
  return rows.filter((r) => [r.name, r.code ?? "", r.picName ?? "", ...r.brands].some((s) => norm(s).includes(needle)));
}

/**
 * Biểu đồ đóng góp: Top 5 mục (doanh thu lớn nhất) + «Khác» (phần còn lại, khi ≠ 0) + «Chưa gắn khách» (khi ≠ 0). Mục doanh thu 0 bỏ qua.
 * `fixedOrder` = giữ thứ tự đưa vào, không cắt Top 5 (biểu đồ Tier). Cộng các phần = `total`.
 */
export function contributionSlices(
  items: readonly { key: string; kind: SliceKind; label: string | null; amount: number }[],
  unassigned: number,
  total: number,
  fixedOrder = false,
): ContributionSlice[] {
  const list = items.filter((i) => i.amount !== 0);
  const sorted = fixedOrder ? list : [...list].sort((a, b) => b.amount - a.amount || byName(a.label ?? "", b.label ?? ""));
  const head = fixedOrder ? sorted : sorted.slice(0, TOP_N);
  const rest = fixedOrder ? 0 : sorted.slice(TOP_N).reduce((s, i) => s + i.amount, 0);
  const out: ContributionSlice[] = head.map((i) => ({ ...i, ratio: ratio(i.amount, total) }));
  if (rest !== 0) out.push({ key: "__other__", kind: "other", label: null, amount: rest, ratio: ratio(rest, total) });
  if (unassigned !== 0) out.push({ key: "__unassigned__", kind: "unassigned", label: null, amount: unassigned, ratio: ratio(unassigned, total) });
  return out;
}

// ---------- Hàm chung của tab ----------

export function buildClientPortfolio(input: {
  customers: readonly PortfolioCustomerFact[];
  deals: readonly PortfolioDealFact[];
  /** null = không đọc được hợp đồng. */
  contracts: readonly PortfolioContractFact[] | null;
  /** null = không có tiền (xem `canViewMoney`). */
  money: PortfolioMoneySource | null;
  canViewMoney: boolean;
  catalog: readonly LegacyStatusItem[];
  spaces: readonly CrmSpaceFact[];
  range: { from: Ymd; to: Ymd; empty: boolean };
  today: Ymd;
}): ClientPortfolio {
  const { range, today } = input;
  const state: MoneyState = !input.canViewMoney ? "noPermission" : input.money ? "ok" : "error";
  const money = state === "ok" ? input.money! : null;

  // Mỗi khách 1 lần (id trùng → lấy dòng đầu).
  const customers = new Map<string, PortfolioCustomerFact>();
  for (const c of input.customers) if (!customers.has(c.id)) customers.set(c.id, c);
  const statusOf = (c: PortfolioCustomerFact): ClientRowKey => (isClientStatus(c.status) ? c.status : NO_CLIENT_STATUS);

  // Doanh thu / chi phí theo khách (khối E); khách không còn trong CRM + lệch làm tròn → «Chưa gắn khách».
  const revenueOf = new Map<string, { recognized: number; cost: number }>();
  let unassigned: number | null = null;
  let total: number | null = null;
  if (money) {
    let assigned = 0;
    for (const r of money.rows) {
      if (!r.customerId || !customers.has(r.customerId)) continue;
      const cur = revenueOf.get(r.customerId) ?? { recognized: 0, cost: 0 };
      cur.recognized += r.recognized;
      cur.cost += r.totalOut;
      revenueOf.set(r.customerId, cur);
      assigned += r.recognized;
    }
    total = money.totalRevenue;
    unassigned = total - assigned;
  }

  const overdue = new Set(money?.overdueCustomerIds ?? []);
  const ends = input.contracts ? contractEndOf(input.contracts, today) : new Map<string, Ymd>();

  const table: ClientTableRow[] = [...customers.values()].map((c) => {
    const rev = revenueOf.get(c.id);
    const contractEnd = ends.get(c.id) ?? null;
    return {
      id: c.id,
      spaceId: c.spaceId,
      href: customerProfileHref(c.spaceId, c.id),
      name: c.name,
      code: c.code,
      brands: [...new Set(c.brands)].sort(byName),
      picId: c.picId,
      picName: c.picId ? c.picName : null,
      status: statusOf(c),
      tier: money ? (money.tiers[c.id] ?? null) : null,
      revenue: rev ? rev.recognized : null,
      margin: rev ? rev.recognized - rev.cost : null,
      contractEnd,
      risks: risksOf({ status: c.status, contractEnd, overdue: overdue.has(c.id), today }),
    };
  });
  table.sort((a, b) => (b.revenue ?? -Infinity) - (a.revenue ?? -Infinity) || byName(a.name, b.name) || a.id.localeCompare(b.id));

  // Bảng 5 trạng thái (+ "Chưa có trạng thái" khi n > 0).
  const counts = new Map<ClientRowKey, number>();
  const statusRevenue = new Map<ClientRowKey, number>();
  for (const r of table) {
    counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    if (r.revenue !== null) statusRevenue.set(r.status, (statusRevenue.get(r.status) ?? 0) + r.revenue);
  }
  const totalCount = customers.size;
  const space = firstSpaceId(input.spaces);
  const keys: ClientRowKey[] = [...CLIENT_STATUSES, ...((counts.get(NO_CLIENT_STATUS) ?? 0) > 0 ? [NO_CLIENT_STATUS] : [])];
  const statusRows = keys.map((key): ClientStatusRow => {
    const count = counts.get(key) ?? 0;
    const rev = total === null ? null : (statusRevenue.get(key) ?? 0);
    return {
      key,
      count,
      revenue: rev,
      countRatio: totalCount > 0 ? count / totalCount : null,
      revenueRatio: rev === null || total === null ? null : ratio(rev, total),
      href: space && key !== NO_CLIENT_STATUS ? clientStatusHref(key, space, input.catalog) : null,
    };
  });

  // Biểu đồ đóng góp.
  const withRevenue = table.filter((r) => r.revenue !== null && r.revenue !== 0);
  const picAcc = new Map<string, { label: string | null; amount: number }>();
  const tierAcc = new Map<string, number>();
  for (const r of withRevenue) {
    const pk = r.picId ?? FILTER_NONE;
    const p = picAcc.get(pk) ?? { label: r.picName, amount: 0 };
    p.amount += r.revenue!;
    picAcc.set(pk, p);
    const tk = r.tier ?? FILTER_NONE;
    tierAcc.set(tk, (tierAcc.get(tk) ?? 0) + r.revenue!);
  }
  const u = unassigned ?? 0;
  const t = total ?? 0;
  const charts = money
    ? {
        byClient: contributionSlices(
          withRevenue.map((r) => ({ key: r.id, kind: "item" as const, label: r.name, amount: r.revenue! })),
          u,
          t,
        ),
        byPic: contributionSlices(
          [...picAcc.entries()].map(([key, p]) => ({ key, kind: key === FILTER_NONE ? ("noPic" as const) : ("item" as const), label: p.label, amount: p.amount })),
          u,
          t,
        ),
        byTier: contributionSlices(
          [...RADAR_TIERS, FILTER_NONE].map((key) => ({
            key,
            kind: key === FILTER_NONE ? ("noTier" as const) : ("item" as const),
            label: key === FILTER_NONE ? null : key,
            amount: tierAcc.get(key) ?? 0,
          })),
          u,
          t,
          true,
        ),
      }
    : { byClient: [], byPic: [], byTier: [] };

  // KPI.
  // Giá trị Deal là số tiền CRM (không phải Finance): chỉ cần finance.view, lỗi Finance không ẩn.
  const pipeline = buildPipeline(range.empty ? [] : input.deals, input.canViewMoney);
  const open = pipeline.filter((p) => p.phase === "LEAD" || p.phase === "QUALIFIED");
  const top5 = table
    .map((r) => r.revenue ?? 0)
    .sort((a, b) => b - a)
    .slice(0, TOP_N)
    .reduce((s, v) => s + v, 0);

  return {
    period: { from: range.from, to: range.to, empty: range.empty },
    money: state,
    kpis: {
      active: range.empty ? 0 : table.filter((r) => r.status === "ACTIVE").length,
      newClients: range.empty ? 0 : [...customers.values()].filter((c) => c.createdYmd >= range.from && c.createdYmd <= range.to).length,
      pipeline: {
        count: open.reduce((s, p) => s + p.count, 0),
        value: input.canViewMoney ? open.reduce((s, p) => s + (p.value ?? 0), 0) : null,
      },
      top5Share: total ? top5 / total : null,
    },
    status: { rows: statusRows, total: { count: totalCount, revenue: total } },
    unassignedRevenue: unassigned,
    totalRevenue: total,
    charts: { ...charts, pipeline },
    table,
    contractsError: input.contracts === null,
    riskUnchecked: CLIENT_RISKS.filter((k) => (k === "overdue" ? !money || money.overdueCustomerIds === null : k === "expiring" ? input.contracts === null : false)),
  };
}

// ---------- Lọc bảng khách ----------

export interface ClientTableFilter {
  /** Tên nhãn; FILTER_NONE = khách chưa có nhãn; null = mọi nhãn. */
  brand: string | null;
  /** id PIC; FILTER_NONE = chưa có PIC. */
  pic: string | null;
  /** A / B / C; FILTER_NONE = chưa phân loại. */
  tier: string | null;
  /** 1 trong 5 trạng thái (hoặc "none"). */
  status: string | null;
}

export const EMPTY_CLIENT_FILTER: ClientTableFilter = { brand: null, pic: null, tier: null, status: null };

/** Bảng chỉ còn khách khớp MỌI điều kiện đang lọc (AC4). */
export function filterClientRows(rows: readonly ClientTableRow[], f: ClientTableFilter): ClientTableRow[] {
  return rows.filter((r) => {
    if (f.brand !== null && !(f.brand === FILTER_NONE ? r.brands.length === 0 : r.brands.includes(f.brand))) return false;
    if (f.pic !== null && (r.picId ?? FILTER_NONE) !== f.pic) return false;
    if (f.tier !== null && (r.tier ?? FILTER_NONE) !== f.tier) return false;
    if (f.status !== null && r.status !== f.status) return false;
    return true;
  });
}

/** Lựa chọn của ô lọc Brand / PIC theo dữ liệu bảng (đã sắp theo tên). */
export function clientFilterOptions(rows: readonly ClientTableRow[]): {
  brands: string[];
  pics: { id: string; name: string }[];
  noBrand: boolean;
  noPic: boolean;
} {
  const brands = new Set<string>();
  const pics = new Map<string, string>();
  let noBrand = false;
  let noPic = false;
  for (const r of rows) {
    if (r.brands.length === 0) noBrand = true;
    for (const b of r.brands) brands.add(b);
    if (r.picId) pics.set(r.picId, r.picName ?? r.picId);
    else noPic = true;
  }
  return {
    brands: [...brands].sort(byName),
    pics: [...pics.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => byName(a.name, b.name)),
    noBrand,
    noPic,
  };
}
