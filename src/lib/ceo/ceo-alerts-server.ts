import "server-only";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import type { AppLocale } from "@/i18n/locale";
import type { Translate } from "@/i18n/translate";
import { canUseCeoRadar } from "@/lib/ceo/ceo-access-server";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { loadReceivableInvoices } from "@/lib/finance/finance-home";
import { outstandingOf } from "@/lib/finance/finance-dashboard-model";
import { listMyApprovals } from "@/lib/approvals/approval-server";
import { ApprovalError, parseApprovalItemId } from "@/lib/approvals/approval-model";
import { APPROVAL_LEVEL_CEO } from "@/lib/task-approval-model";
import { vnToday } from "@/lib/calendar-time";
import { monthOf } from "@/lib/ceo/ceo-tasks-model";
import { loadMonthPeopleLateFacts } from "@/lib/ceo/ceo-tasks-server";
import {
  CEO_ALERT_MSG,
  CeoAlertError,
  alertTaskDraft,
  alertText,
  buildCeoAlerts,
  isAlertSeen,
  isCeoAlertKey,
  parseCeoAlertThresholds,
  sourcesOf,
  thresholdsOf,
  viewRowsFor,
  vnClock,
  type ApprovalWaitFact,
  type BudgetBurnFact,
  type CeoAlert,
  type CeoAlertFacts,
  type CeoAlertGroup,
  type CeoAlertSeverity,
  type CeoAlertSources,
  type CeoAlertTaskDraft,
  type CeoAlertThresholds,
  type CeoAlertType,
  type CeoAlertViewRow,
  type OverdueInvoiceFact,
} from "@/lib/ceo/ceo-alerts-model";

// Tab "AI-Powered Management" của Tổng quan CEO (OGS-192) — đọc DB rồi gọi luật thuần ceo-alerts-model.ts. Server-only, KHÔNG "use server".
//  - Quyền: OGS-337 — cùng cổng của trang /ceo: CHỈ CEO V6.3 có khoá ceo.radar (canUseCeoRadar; Admin, bot không qua). Xem tab,
//    bấm Đã xem, sửa ngưỡng đều theo cổng này; thiếu → CeoAlertError 403. Số tiền trong mô tả Finance cần thêm finance.view.
//  - Nguồn số DÙNG LẠI hàm sẵn có, không viết luật thứ hai:
//      Chờ CEO duyệt → listMyApprovals (nút "Chờ tôi duyệt" — OGS-179: việc, báo giá, phụ lục, kế hoạch / ngân sách), chỉ bước CEO.
//      Trễ hạn       → loadMonthPeopleLateFacts (tập việc + luật trễ của tab Tasks Performance — OGS-191; việc Riêng tư của người khác
//                      đã bị lớp `db` lọc).
//      Hóa đơn       → loadReceivableInvoices (tập hóa đơn Phải thu của Trang chủ Finance / Dashboard — OGS-197 / OGS-201).
//      Ngân sách     → bảng budgets đã duyệt của tháng hiện tại (OGS-178).
//  - Không dùng hàm cached của Redis (số CEO phải mới — bẫy OGS-191). Không gửi tin nhắn / thông báo nào (AC7): file này chỉ đọc + ghi 2 bảng của nó.

/** Dòng ngưỡng duy nhất (CHECK id = 'company' ở file SQL). */
const THRESHOLD_ROW_ID = "company";
/** Trần an toàn số dòng đọc mỗi nguồn. */
const BUDGET_CAP = 5000;
const VIEW_CAP = 20000;

const denied = () => new CeoAlertError(CEO_ALERT_MSG.denied, 403);

/** Người gọi được dùng tab Quản trị bằng AI không (cùng cổng trang /ceo — luật CEO Radar; Admin, bot không bao giờ). */
export async function canUseCeoAlerts(session: AuthSession): Promise<boolean> {
  return canUseCeoRadar(session);
}

/** Cổng quyền của server action: chưa đăng nhập → lỗi requireAuth; không có quyền → CeoAlertError 403. */
export async function requireCeoAlertsUser(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!(await canUseCeoAlerts(session))) throw denied();
  return session;
}

async function assertCan(session: AuthSession) {
  if (!(await canUseCeoAlerts(session))) throw denied();
}

// ---------- Ngưỡng ----------

export interface CeoAlertThresholdState {
  value: CeoAlertThresholds;
  /** Chưa có dòng trong DB → đang dùng số mặc định. */
  isDefault: boolean;
  updatedAt: string | null;
  updatedByName: string | null;
}

async function loadThresholdState(): Promise<CeoAlertThresholdState> {
  const row = await db.ceoAlertThreshold.findUnique({ where: { id: THRESHOLD_ROW_ID } });
  if (!row) return { value: thresholdsOf(null), isDefault: true, updatedAt: null, updatedByName: null };
  const by = row.updatedById ? await db.user.findUnique({ where: { id: row.updatedById }, select: { name: true } }) : null;
  return { value: thresholdsOf(row), isDefault: false, updatedAt: row.updatedAt.toISOString(), updatedByName: by?.name ?? null };
}

export async function getCeoAlertThresholdsFor(session: AuthSession): Promise<CeoAlertThresholdState> {
  await assertCan(session);
  return loadThresholdState();
}

/** Sửa ngưỡng (chỉ CEO): 4 ô bắt buộc, số nguyên dương. Ghi người sửa, lúc sửa. */
export async function saveCeoAlertThresholdsFor(session: AuthSession, raw: unknown): Promise<CeoAlertThresholdState> {
  await assertCan(session);
  const parsed = parseCeoAlertThresholds(raw);
  if (!parsed.ok) throw new CeoAlertError(parsed.error, 400);
  const data = { ...parsed.value, updatedById: session.user.id };
  await db.ceoAlertThreshold.upsert({ where: { id: THRESHOLD_ROW_ID }, create: { id: THRESHOLD_ROW_ID, ...data }, update: data });
  return loadThresholdState();
}

// ---------- Số liệu ----------

async function loadApprovalFacts(session: AuthSession): Promise<ApprovalWaitFact[] | null> {
  let list;
  try {
    list = await listMyApprovals(session);
  } catch (err) {
    // Người xem không có hàng chờ duyệt (không phải CEO / Quản trị theo phạm vi xem) → "Chưa có nguồn".
    if (err instanceof ApprovalError && err.httpStatus === 403) return null;
    throw err;
  }
  const out: ApprovalWaitFact[] = [];
  for (const item of list.items) {
    if (item.level !== APPROVAL_LEVEL_CEO) continue;
    const parsed = parseApprovalItemId(item.id);
    // OGS-323: listMyApprovals không gồm Duyệt code — chặn thêm cho chắc (cảnh báo CEO giữ nguồn như trước). OGS-423: phiếu OT / chỉnh
    // công không vào cảnh báo CEO (giữ nguồn như trước).
    if (!parsed || parsed.kind === "code" || parsed.kind === "ot" || parsed.kind === "correction") continue;
    out.push({
      kind: parsed.kind,
      id: parsed.sourceId,
      title: item.title,
      code: item.code,
      submittedAt: item.submittedAt ? new Date(item.submittedAt) : null,
      href: item.href,
      ownerId: item.submittedBy?.id ?? null,
    });
  }
  return out;
}

async function loadInvoiceFacts(today: string): Promise<OverdueInvoiceFact[]> {
  const rows = await loadReceivableInvoices(today);
  // Người tạo hóa đơn — gợi ý Người làm khi tạo việc từ thẻ (OGS-243).
  const creators = rows.length
    ? await db.finInvoice.findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, createdById: true } })
    : [];
  const creatorOf = new Map(creators.map((c) => [c.id, c.createdById]));
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    customerName: r.customerName,
    dueYmd: r.dueDate,
    outstanding: outstandingOf(r),
    ownerId: creatorOf.get(r.id) ?? null,
  }));
}

async function loadBudgetFacts(month: string): Promise<BudgetBurnFact[]> {
  const rows = await db.budget.findMany({
    where: { period: month, status: "APPROVED" },
    select: {
      id: true,
      period: true,
      amountLimit: true,
      committed: true,
      used: true,
      submittedById: true,
      project: { select: { name: true, projectCode: true } },
      plan: { select: { brand: { select: { name: true, customer: { select: { id: true, name: true, spaceId: true } } } } } },
    },
    orderBy: { id: "asc" },
    take: BUDGET_CAP,
  });
  return rows.map((r) => {
    const customer = r.plan.brand.customer;
    return {
      id: r.id,
      title: r.project.projectCode ? `${r.project.projectCode} ${r.project.name}` : r.project.name,
      customerName: customer ? `${customer.name} · ${r.plan.brand.name}` : r.plan.brand.name,
      period: r.period,
      amountLimit: Number(r.amountLimit),
      spent: Number(r.committed) + Number(r.used),
      // Ngân sách chưa có trang riêng (OGS-178 chỉ có API) → mở hồ sơ khách như khối Chờ CEO duyệt / tab Điều hành.
      href: customer ? `/spaces/${customer.spaceId}/customers/${customer.id}` : null,
      ownerId: r.submittedById,
    };
  });
}

/** Số liệu cả 4 nguồn (đọc song song). Lỗi 1 nguồn → cả tab báo lỗi (màn có nút Thử lại). */
export async function loadCeoAlertFacts(session: AuthSession, now: Date): Promise<CeoAlertFacts> {
  const today = vnToday(now);
  const month = monthOf(today);
  const [approvals, people, invoices, budgets] = await Promise.all([
    loadApprovalFacts(session),
    loadMonthPeopleLateFacts(session, month, now),
    loadInvoiceFacts(today),
    loadBudgetFacts(month),
  ]);
  return {
    approvals,
    latePeople: people.map((p) => ({ userId: p.userId, name: p.name, total: p.total, late: p.late, openCount: p.openCount })),
    invoices,
    budgets,
  };
}

async function loadViews(alerts: readonly CeoAlert[]): Promise<CeoAlertViewRow[]> {
  const ids = [...new Set(alerts.flatMap((a) => a.records.map((r) => r.sourceId)))];
  if (ids.length === 0) return [];
  return db.ceoAlertView.findMany({
    where: { alertType: { in: [...new Set(alerts.map((a) => a.type))] }, sourceId: { in: ids } },
    select: { alertType: true, sourceType: true, sourceId: true, severityAtView: true },
    take: VIEW_CAP,
  });
}

// ---------- Dữ liệu gửi xuống giao diện / API ----------

export interface CeoAlertCardView {
  key: string;
  type: CeoAlertType;
  group: CeoAlertGroup;
  severity: CeoAlertSeverity;
  /** Đã xem và mức chưa tăng → ẩn khỏi danh sách mặc định. */
  seen: boolean;
  href: string;
  title: string;
  lines: string[];
  suggestion: string;
  /** Nội dung điền sẵn của form Tạo việc (mô tả KHÔNG có số tiền) + Không gian chọn sẵn + Người làm gợi ý (OGS-243). */
  task: CeoAlertTaskDraft;
}

export interface CeoAlertsView {
  /** Lần tính (ISO) + "HH:mm" giờ VN. */
  computedAt: string;
  computedClock: string;
  cards: CeoAlertCardView[];
  sources: CeoAlertSources;
  /** Người xem không có hàng chờ duyệt → mục "Chờ CEO duyệt" chưa có nguồn. */
  approvalsMissing: boolean;
  showMoney: boolean;
  thresholds: CeoAlertThresholdState;
}

export interface CeoAlertTextDeps {
  t: Translate;
  locale: AppLocale;
}

/** Toàn bộ dữ liệu tab: tính cảnh báo theo ngưỡng hiện tại, đánh dấu Đã xem, dựng chữ theo ngôn ngữ người xem. */
export async function loadCeoAlertsView(session: AuthSession, now: Date, { t, locale }: CeoAlertTextDeps): Promise<CeoAlertsView> {
  await assertCan(session);
  const [thresholds, facts, finance] = await Promise.all([loadThresholdState(), loadCeoAlertFacts(session, now), financeViewerOf(session.user.id)]);
  const alerts = buildCeoAlerts(facts, thresholds.value, now);
  const views = await loadViews(alerts);
  const cards = alerts.map((a): CeoAlertCardView => {
    const text = alertText(a, { t, locale, showMoney: finance.canView });
    const plain = finance.canView ? alertText(a, { t, locale, showMoney: false }) : text;
    return {
      key: a.key,
      type: a.type,
      group: a.group,
      severity: a.severity,
      seen: isAlertSeen(a, views),
      href: a.href,
      title: text.title,
      lines: text.lines,
      suggestion: text.suggestion,
      task: alertTaskDraft(plain, a, t),
    };
  });
  return {
    computedAt: now.toISOString(),
    computedClock: vnClock(now),
    cards,
    sources: sourcesOf(facts),
    approvalsMissing: facts.approvals === null,
    showMoney: finance.canView,
    thresholds,
  };
}

/**
 * Bấm "Đã xem" 1 thẻ: tính lại cảnh báo ở máy chủ (không tin mức từ trình duyệt), ghi mỗi bản ghi của thẻ 1 dòng (người xem, lúc xem,
 * mức hiện tại). Thẻ không còn (đã hết vượt ngưỡng) → 404. Không gửi thông báo nào.
 */
export async function markCeoAlertSeenFor(session: AuthSession, key: unknown, now: Date): Promise<{ key: string; viewedAt: string }> {
  await assertCan(session);
  if (!isCeoAlertKey(key)) throw new CeoAlertError(CEO_ALERT_MSG.alertKeyInvalid, 400);
  const [thresholds, facts] = await Promise.all([loadThresholdState(), loadCeoAlertFacts(session, now)]);
  const alert = buildCeoAlerts(facts, thresholds.value, now).find((a) => a.key === key);
  if (!alert) throw new CeoAlertError(CEO_ALERT_MSG.alertGone, 404);
  await db.ceoAlertView.createMany({
    data: viewRowsFor(alert).map((v) => ({ ...v, viewedById: session.user.id, viewedAt: now })),
  });
  return { key, viewedAt: now.toISOString() };
}
