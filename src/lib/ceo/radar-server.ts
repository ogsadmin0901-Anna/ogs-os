import "server-only";
import { Prisma, type FinRevenueType } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { canUseCeoRadar } from "@/lib/ceo/ceo-access-server";
import { andWhere, dbDay, PNL_EXPENSE_WHERE, receivableInvoiceWhere, receivedLegWhere, revenueDateWhere } from "@/lib/finance/finance-scope";
import { revenueDateOf } from "@/lib/finance/revenue-recognition";
import { CEO_GROUPS, PAYROLL_CATEGORY_ID, ceoGroupOf, type CeoGroup } from "@/lib/finance/finance-catalog";
import { vnToday } from "@/lib/calendar-time";
import {
  DEFAULT_SCENARIO_INPUTS,
  RADAR_YEARS,
  buildMonthly,
  buildRadarView,
  decideSave,
  grossAmount,
  outstandingOf,
  periodRange,
  periodScenarioYear,
  placeExpectedDate,
  radarScenarioSaveSchema,
  radarSettingsSaveSchema,
  scenarioInputsOf,
  settingsFromRow,
  settingsInputOf,
  type RadarCashItem,
  type RadarPeriod,
  type RadarScenarioKind,
  type RadarSettings,
  type RadarView,
} from "@/lib/ceo/radar-model";
import { buildRadarDashboard, type RadarDashboard } from "@/lib/ceo/radar-dashboard-model";
import {
  buildClientCashflow,
  planActualsOf,
  planScenariosOf,
  revenueOfDays,
  tiersOf,
  type CashflowExpenseFact,
  type CashflowInvoiceFact,
  type ClientCashflow,
  type PlanActuals,
  type PlanView,
} from "@/lib/ceo/radar-plan-model";
import { pnlExpenseAmountOf } from "@/lib/finance/expense-tab-model";
import { loadPrepaidSlices } from "@/lib/finance/pnl-prepaid-queries";
import { prepaidPnlFact } from "@/lib/finance/prepaid-model";

// CEO Radar (OGS-303) — đọc DB rồi gọi luật thuần radar-model.ts. Server-only, KHÔNG "use server".
//  - Quyền: CHỈ CEO V6.3 — isSystemCeoUser (vai V6.3 = CEO, người thật, không phải bot / MCP; Admin không qua) VÀ khoá ceo.radar (quyền
//    "chỉ gán"). Mọi hàm xuất ra (trừ canUseCeoRadar) gọi assertCeoRadar TRƯỚC khi đọc / ghi; thiếu → RadarError 403.
//  - CEO không cần quyền Tài chính / Lương: Radar tự đọc Tài chính qua các hàm lọc dùng chung (receivableInvoiceWhere, receivedLegWhere —
//    finance-scope.ts; tuổi nợ buildAging trong radar-model.ts), đặt sau cổng CEO Radar. KHÔNG gọi loadArApAging (cần quyền đối soát).
//  - Chỉ đọc Tài chính / HR; chỉ ghi 2 bảng ceo_radar_settings, ceo_radar_scenarios + audit_log (AC7). US1 không đọc lương.
//  - OGS-338 (tab 1 Mục tiêu kinh doanh — loadPlanView): khối D đọc khoản chi theo đúng luật báo cáo P&L Finance (PNL_EXPENSE_WHERE) +
//    Nhóm CEO của Sub-category; khối E đọc hoá đơn / khoản chi gắn hợp đồng theo khách. Vẫn chỉ đọc, cùng cổng CEO Radar.
//  - OGS-339 (tab 2 CEO Radar — loadRadarDashboard): CHỈ XEM, không đọc nguồn nào mới — gọi đúng loadPlanView của tab 1 rồi dựng số bằng
//    buildRadarDashboard (radar-dashboard-model.ts) để số 2 tab luôn khớp.

const SETTINGS_ID = "company";
/** Trần an toàn số dòng đọc mỗi nguồn. */
const ROW_CAP = 20000;
/** Loại hoá đơn Radar đọc: Dịch vụ (doanh thu) + Đặt cọc. Thu hộ, thu nhập tài chính / khác không tính. */
const RADAR_REVENUE_TYPES: FinRevenueType[] = ["REVENUE", "DEPOSIT"];

// i18n-ignore — câu gốc máy chủ; màn hình hiện chữ theo mã HTTP (radar-view.tsx)
export const RADAR_MSG = {
  denied: "Không có quyền",
  invalid: "Dữ liệu không hợp lệ",
  conflict: "Đã có người sửa, tải lại",
} as const;

export class RadarError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

/** Luật quyền (dùng chung cả 7 tab của /ceo — OGS-337): ceo-access-server.ts. */
export { canUseCeoRadar };

/** Cổng quyền của mọi API / loader Radar. */
export async function assertCeoRadar(session: AuthSession): Promise<void> {
  if (!(await canUseCeoRadar(session))) throw new RadarError(RADAR_MSG.denied, 403);
}

const num = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
const json = (v: unknown) => v as Prisma.InputJsonValue;

// ---------- Khoản thu từ Tài chính ----------

/** Khách của 1 dự án (OGS-341: tab Danh mục khách hàng nối hợp đồng → khách bằng đúng luật này). */
export const projectCustomerSelect = {
  crmCustomerLinks: { select: { customer: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" }, take: 1 },
  annex: { select: { client: { select: { id: true, name: true } } } },
  issuedAnnex: { select: { client: { select: { id: true, name: true } } } },
} satisfies Prisma.SpaceProjectSelect;

/** Khách của hoá đơn: khách lưu ở hoá đơn; hoá đơn cũ → khách của dự án (hoá đơn / hợp đồng) như Trang chủ Tài chính. */
const invoiceCustomerSelect = {
  revenueType: true,
  customer: { select: { id: true, name: true } },
  project: { select: projectCustomerSelect },
  contract: { select: { project: { select: projectCustomerSelect } } },
} satisfies Prisma.FinInvoiceSelect;

type InvoiceCustomerSource = Prisma.FinInvoiceGetPayload<{ select: typeof invoiceCustomerSelect }>;
type ProjectCustomerSource = Prisma.SpaceProjectGetPayload<{ select: typeof projectCustomerSelect }>;

export const customerOfProject = (p: ProjectCustomerSource | null | undefined) =>
  p ? (p.crmCustomerLinks[0]?.customer ?? p.annex?.client ?? p.issuedAnnex?.client ?? null) : null;

function customerOf(i: InvoiceCustomerSource): { id: string; name: string } | null {
  return i.customer ?? customerOfProject(i.project) ?? customerOfProject(i.contract?.project) ?? null;
}

const kindOf = (t: FinRevenueType) => (t === "DEPOSIT" ? ("DEPOSIT" as const) : ("SERVICE" as const));

/** Cọc chưa thu: điều kiện như Phải thu (AR) nhưng loại Đặt cọc (spec mục 11). */
function depositInvoiceWhere(asOf: string): Prisma.FinInvoiceWhereInput {
  return { ...receivableInvoiceWhere(asOf), revenueType: "DEPOSIT" };
}

async function loadCashItems(today: string): Promise<{ items: RadarCashItem[]; undatedInvoices: number }> {
  // Đọc 1 lần cả 2026–2027 (mọi kỳ của bộ chọn chung nằm trong khoảng này); lọc theo kỳ ở radar-model.ts.
  const all = { from: `${RADAR_YEARS[0]}-01-01`, to: `${RADAR_YEARS[RADAR_YEARS.length - 1]}-12-31` };
  const openWhere: Prisma.FinInvoiceWhereInput = { OR: [receivableInvoiceWhere(today), depositInvoiceWhere(today)] };
  const [legs, open, openReceived, undated] = await Promise.all([
    // Đã thu: chặng về OGS (đích OGS + giao dịch NH chiều Vào) trong 2026–2027, hoá đơn Dịch vụ / Cọc.
    db.finInvoiceLeg.findMany({
      where: andWhere<Prisma.FinInvoiceLegWhereInput>(receivedLegWhere(all.to), { date: { gte: dbDay(all.from) } }, {
        invoice: { is: { revenueType: { in: RADAR_REVENUE_TYPES } } },
      }),
      select: { amount: true, date: true, invoice: { select: invoiceCustomerSelect } },
      take: ROW_CAP,
    }),
    // Dự thu: hoá đơn đã xuất (tới hôm nay) loại Dịch vụ (= AR) hoặc Cọc.
    db.finInvoice.findMany({
      where: openWhere,
      select: { id: true, amountExVat: true, vatRate: true, dueDate: true, ...invoiceCustomerSelect },
      take: ROW_CAP,
    }),
    db.finInvoiceLeg.groupBy({
      by: ["invoiceId"],
      where: andWhere<Prisma.FinInvoiceLegWhereInput>(receivedLegWhere(today), { invoice: { is: openWhere } }),
      _sum: { amount: true },
    }),
    // Hoá đơn không có cả ngày ghi nhận lẫn ngày xuất: không vào kỳ nào (spec mục 9) — chỉ đếm để cảnh báo.
    db.finInvoice.findMany({
      where: { revenueType: { in: RADAR_REVENUE_TYPES }, issueDate: null, revenueRecognitionDate: null },
      select: { amountExVat: true, vatRate: true, legs: { where: receivedLegWhere(today), select: { amount: true } } },
      take: ROW_CAP,
    }),
  ]);
  if (legs.length >= ROW_CAP || open.length >= ROW_CAP) console.warn(`[ceo-radar] chạm trần ${ROW_CAP} dòng — số có thể thiếu`);

  const items: RadarCashItem[] = [];
  for (const l of legs) {
    const c = customerOf(l.invoice);
    items.push({
      customerId: c?.id ?? null,
      customerName: c?.name ?? null,
      kind: kindOf(l.invoice.revenueType),
      status: "RECEIVED",
      amount: num(l.amount),
      date: ymd(l.date)!,
      dueDate: null,
    });
  }
  const receivedOf = new Map(openReceived.map((r) => [r.invoiceId, num(r._sum.amount)]));
  for (const i of open) {
    const amount = outstandingOf(num(i.amountExVat), num(i.vatRate), receivedOf.get(i.id) ?? 0);
    if (amount <= 0) continue;
    const c = customerOf(i);
    const due = ymd(i.dueDate);
    items.push({
      customerId: c?.id ?? null,
      customerName: c?.name ?? null,
      kind: kindOf(i.revenueType),
      status: "EXPECTED",
      amount,
      date: placeExpectedDate(due, today),
      dueDate: due,
    });
  }
  const undatedInvoices = undated.filter(
    (i) => outstandingOf(num(i.amountExVat), num(i.vatRate), i.legs.reduce((s, l) => s + num(l.amount), 0)) > 0,
  ).length;
  return { items, undatedInvoices };
}

// ---------- Cài đặt ----------

async function loadSettings(client: Prisma.TransactionClient | typeof db = db): Promise<RadarSettings> {
  const row = await client.ceoRadarSetting.findUnique({ where: { id: SETTINGS_ID } });
  if (!row) return settingsFromRow(null);
  const by = row.updatedById ? await client.user.findUnique({ where: { id: row.updatedById }, select: { name: true } }) : null;
  return settingsFromRow(
    {
      targets: row.targets,
      profitMarginTarget: num(row.profitMarginTarget),
      headcountBudgetPct: num(row.headcountBudgetPct),
      tierThresholds: row.tierThresholds,
      insurance: row.insurance,
      roleMapping: row.roleMapping,
      version: row.version,
      updatedAt: row.updatedAt,
    },
    by?.name ?? null,
  );
}

/** Sửa cài đặt (chỉ CEO): zod; phiên bản cũ + nội dung khác → 409 "Đã có người sửa, tải lại"; bấm 2 lần → không ghi thêm; ghi AuditLog. */
export async function saveRadarSettings(session: AuthSession, raw: unknown): Promise<RadarSettings> {
  await assertCeoRadar(session);
  const parsed = radarSettingsSaveSchema.safeParse(raw);
  if (!parsed.success) throw new RadarError(RADAR_MSG.invalid, 400);
  const { version, ...input } = parsed.data;
  try {
    await db.$transaction(async (tx) => {
      const current = await loadSettings(tx);
      const decision = decideSave({ currentVersion: current.version, sentVersion: version, current: settingsInputOf(current), sent: input });
      if (decision === "conflict") throw new RadarError(RADAR_MSG.conflict, 409);
      if (decision === "same") return;
      const data = {
        targets: json(input.targets),
        profitMarginTarget: input.profitMarginTarget,
        headcountBudgetPct: input.headcountBudgetPct,
        tierThresholds: json(input.tierThresholds),
        insurance: json(input.insurance),
        roleMapping: json(input.roleMapping),
        updatedById: session.user.id,
      };
      if (current.version === 0) {
        await tx.ceoRadarSetting.create({ data: { id: SETTINGS_ID, ...data, version: 1 } });
      } else {
        const { count } = await tx.ceoRadarSetting.updateMany({
          where: { id: SETTINGS_ID, version: current.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (count === 0) throw new RadarError(RADAR_MSG.conflict, 409);
      }
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "ceo_radar.settings.update",
          entityType: "ceo_radar_setting",
          entityId: SETTINGS_ID,
          before: current.version === 0 ? undefined : json(settingsInputOf(current)),
          after: json(input),
        },
      });
    });
  } catch (err) {
    // 2 máy cùng lưu lần đầu: máy sau đụng khoá chính → như lệch phiên bản.
    if (isUniqueViolation(err)) throw new RadarError(RADAR_MSG.conflict, 409);
    throw err;
  }
  return loadSettings();
}

// ---------- Kịch bản ----------

export interface RadarScenarioDto {
  id: string;
  year: number;
  kind: RadarScenarioKind;
  version: number;
  updatedAt: string;
  inputs: ReturnType<typeof scenarioInputsOf>;
}

type ScenarioRow = { id: string; year: number; kind: string; version: number; updatedAt: Date; inputs: unknown };

const scenarioDto = (r: ScenarioRow): RadarScenarioDto => ({
  id: r.id,
  year: r.year,
  kind: r.kind as RadarScenarioKind,
  version: r.version,
  updatedAt: r.updatedAt.toISOString(),
  inputs: scenarioInputsOf(r.inputs),
});

/** US1: chưa có kịch bản Base của năm → tạo bằng số giả mặc định (bỏ qua nếu đã có — không ghi đè). */
async function ensureBaseScenario(year: number): Promise<void> {
  await db.ceoRadarScenario.createMany({ data: [{ year, kind: "BASE", inputs: json(DEFAULT_SCENARIO_INPUTS) }], skipDuplicates: true });
}

const yearOf = (raw: string | null) => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null;
};

/** GET /scenarios?year= — các kịch bản của năm (tự tạo Base nếu chưa có). */
export async function listRadarScenarios(session: AuthSession, rawYear: string | null): Promise<RadarScenarioDto[]> {
  await assertCeoRadar(session);
  const year = yearOf(rawYear);
  if (year === null) throw new RadarError(RADAR_MSG.invalid, 400);
  await ensureBaseScenario(year);
  const rows = await db.ceoRadarScenario.findMany({ where: { year }, orderBy: { kind: "asc" } });
  return rows.map(scenarioDto);
}

/** PUT /scenarios — lưu 1 kịch bản: zod; clientRequestId đã ghi → trả bản đã lưu (bấm 2 lần); phiên bản cũ → 409; ghi AuditLog. */
export async function saveRadarScenario(session: AuthSession, raw: unknown): Promise<RadarScenarioDto> {
  await assertCeoRadar(session);
  const parsed = radarScenarioSaveSchema.safeParse(raw);
  if (!parsed.success) throw new RadarError(RADAR_MSG.invalid, 400);
  const input = parsed.data;
  const done = await db.ceoRadarScenario.findUnique({ where: { clientRequestId: input.clientRequestId } });
  if (done) return scenarioDto(done);
  try {
    return await db.$transaction(async (tx) => {
      const row = await tx.ceoRadarScenario.findUnique({ where: { year_kind: { year: input.year, kind: input.kind } } });
      const decision = decideSave({
        currentVersion: row?.version ?? 0,
        sentVersion: input.version,
        current: row ? scenarioInputsOf(row.inputs) : null,
        sent: input.inputs,
      });
      if (decision === "conflict") throw new RadarError(RADAR_MSG.conflict, 409);
      if (decision === "same" && row) return scenarioDto(row);
      const data = { inputs: json(input.inputs), clientRequestId: input.clientRequestId, updatedById: session.user.id };
      let saved: ScenarioRow;
      if (!row) {
        saved = await tx.ceoRadarScenario.create({ data: { year: input.year, kind: input.kind, version: 1, ...data } });
      } else {
        const { count } = await tx.ceoRadarScenario.updateMany({ where: { id: row.id, version: row.version }, data: { ...data, version: { increment: 1 } } });
        if (count === 0) throw new RadarError(RADAR_MSG.conflict, 409);
        saved = (await tx.ceoRadarScenario.findUnique({ where: { id: row.id } }))!;
      }
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "ceo_radar.scenario.update",
          entityType: "ceo_radar_scenario",
          entityId: saved.id,
          before: row ? json({ year: row.year, kind: row.kind, version: row.version, inputs: row.inputs }) : undefined,
          after: json({ year: input.year, kind: input.kind, version: saved.version, inputs: input.inputs }),
        },
      });
      return scenarioDto(saved);
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      // Lần bấm thứ 2 chạy song song đã ghi cùng clientRequestId → trả bản đó; còn lại (2 máy cùng tạo) → báo tải lại.
      const again = await db.ceoRadarScenario.findUnique({ where: { clientRequestId: input.clientRequestId } });
      if (again) return scenarioDto(again);
      throw new RadarError(RADAR_MSG.conflict, 409);
    }
    throw err;
  }
}

// ---------- Màn Radar ----------

async function loadLookups(): Promise<RadarView["lookups"]> {
  const [levels, jobTitles] = await Promise.all([
    db.hrJobLevel.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { rank: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.hrJobTitle.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  return { levels, jobTitles };
}

/**
 * Số của màn Radar + khoản thu (khối E dùng lại khoản thu Dịch vụ của khối A). Gọi sau cổng quyền.
 * `softCash` (tab 1): đọc khoản thu Finance lỗi → không ném lỗi, trả `cashError` = true với danh sách khoản thu rỗng (thông số / Budget vẫn
 * chạy; khối A, E báo lỗi trong khối). Tab Radar giữ như cũ (ném lỗi → error.tsx).
 */
async function buildRadarFor(
  period: RadarPeriod,
  opts: { softCash?: boolean } = {},
): Promise<{ view: RadarView; items: RadarCashItem[]; today: string; cashError: boolean }> {
  const today = vnToday();
  const year = periodScenarioYear(period);
  await ensureBaseScenario(year);
  const cashP = opts.softCash
    ? loadCashItems(today).catch((err: unknown) => {
        console.error("[ceo-plan] không đọc được khoản thu Finance", err);
        return null;
      })
    : loadCashItems(today);
  const [loaded, settings, scenarioRow, lookups] = await Promise.all([
    cashP,
    loadSettings(),
    db.ceoRadarScenario.findUnique({ where: { year_kind: { year, kind: "BASE" } } }),
    loadLookups(),
  ]);
  const cash = loaded ?? { items: [], undatedInvoices: 0 };
  const view = buildRadarView({
    period,
    today,
    items: cash.items,
    settings,
    scenario: {
      year,
      kind: "BASE",
      version: scenarioRow?.version ?? 0,
      updatedAt: scenarioRow ? scenarioRow.updatedAt.toISOString() : null,
      inputs: scenarioRow ? scenarioInputsOf(scenarioRow.inputs) : DEFAULT_SCENARIO_INPUTS,
    },
    undatedInvoices: cash.undatedInvoices,
    lookups,
  });
  return { view, items: cash.items, today, cashError: loaded === null };
}

/**
 * GET /api/v1/ceo/radar và tab 2 «CEO Radar» (OGS-339): thẻ KPI + biểu đồ — dựng từ ĐÚNG dữ liệu tab 1 (loadPlanView, kịch bản tab 1 áp
 * dụng khi mở trang, bản đã lưu). Lỗi đọc Finance ở 1 khối → khối đó báo lỗi, các khối khác vẫn hiện (như tab 1).
 */
export async function loadRadarDashboard(session: AuthSession, period: RadarPeriod): Promise<RadarDashboard> {
  await assertCeoRadar(session);
  return buildRadarDashboard(await loadPlanView(session, period));
}

// ---------- Tab 1 «Mục tiêu kinh doanh» (OGS-338) ----------

/**
 * Actual của khối D — ĐÚNG luật lọc báo cáo P&L Finance (pnl-queries.ts loadPnlView): Doanh thu = hoá đơn loại Dịch vụ, ngày tính doanh thu
 * trong kỳ (OGS-401 D1: ngày ghi nhận, trống thì ngày hoá đơn — revenueDateWhere / revenueDateOf);
 * khoản chi ngày trong kỳ, bỏ khoản không Ghi P&L (PNL_EXPENSE_WHERE — thuế 3335 / 3331, 242, tiền gửi 1281…; OGS-446: Payroll 334 / 3383
 * nay Ghi P&L nên Lương / Bảo hiểm có số). Nhóm Lương / Bảo hiểm theo cột Nhóm CEO của Sub-category Payroll. Tiền quy về GỒM VAT như Budget (Lương / Bảo hiểm không chịu VAT — xem planActualsOf). Chỉ đọc.
 */
async function loadPlanActuals(range: { from: string; to: string }): Promise<PlanActuals> {
  const dates = { gte: dbDay(range.from), lte: dbDay(range.to) };
  const [revenue, expenses, prepaid, groups] = await Promise.all([
    // OGS-339: nhóm thêm theo ngày để có doanh thu từng tháng (biểu đồ tab 2); tổng vẫn gộp theo VAT% như cũ (revenueOfDays).
    // OGS-401 (D1): ngày = ngày ghi nhận doanh thu, trống thì ngày hoá đơn.
    db.finInvoice.groupBy({
      by: ["vatRate", "issueDate", "revenueRecognitionDate"],
      where: andWhere<Prisma.FinInvoiceWhereInput>(revenueDateWhere(dates), { revenueType: "REVENUE" }),
      _sum: { amountExVat: true },
    }),
    db.finExpense.findMany({
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: dates }, PNL_EXPENSE_WHERE),
      select: {
        amountExVat: true,
        fxFeeAmount: true,
        vatRate: true,
        contractId: true,
        categoryId: true,
        costCenter: { select: { code: true } },
        subCategory: { select: { ceoGroup: true, categoryId: true } },
      },
      take: ROW_CAP,
    }),
    // OGS-448: phân bổ chi phí trả trước — phần của các tháng trong kỳ vào Chi phí G&A (như tab P&L Finance).
    loadPrepaidSlices(range.from.slice(0, 7), range.to.slice(0, 7)),
    db.finExpenseSubCategory.findMany({
      // Chỉ Sub-category "Ghi P&L = Có" mới là nguồn số (như assignedCeoGroups): gán cho dòng 334 / 3383 → vẫn «Chưa có dữ liệu», không phải 0.
      where: { categoryId: PAYROLL_CATEGORY_ID, ceoGroup: { in: [...CEO_GROUPS] }, inPnl: true },
      select: { ceoGroup: true },
      distinct: ["ceoGroup"],
    }),
  ]);
  if (expenses.length >= ROW_CAP) console.warn(`[ceo-plan] chạm trần ${ROW_CAP} khoản chi — số có thể thiếu`);
  const rev = revenueOfDays(
    revenue.map((g) => ({
      date: revenueDateOf({ revenueRecognitionDate: ymd(g.revenueRecognitionDate), issueDate: ymd(g.issueDate) }),
      amountExVat: num(g._sum.amountExVat),
      vatRate: num(g.vatRate),
    })),
  );
  return planActualsOf({
    revenue: rev.total,
    revenueByMonth: rev.byMonth,
    expenses: [
      ...expenses.map((e) => ({
        // OGS-432: chi phí P&L = trước VAT + phí ngoại tệ (như tab P&L Finance).
        amountExVat: pnlExpenseAmountOf({ amountExVat: num(e.amountExVat), fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount) }),
        vatRate: num(e.vatRate),
        categoryId: e.categoryId,
        hasContract: !!e.contractId,
        ccCode: e.costCenter?.code ?? null,
        ceoGroup: ceoGroupOf(e.subCategory?.ceoGroup),
        subCategoryCategoryId: e.subCategory?.categoryId ?? null,
      })),
      ...prepaid.map((x) => ({ ...prepaidPnlFact(x), vatRate: x.vatRate, ceoGroup: null, subCategoryCategoryId: null })),
    ],
    assignedGroups: groups.map((g) => ceoGroupOf(g.ceoGroup)).filter((g): g is CeoGroup => g !== null),
  });
}

/** Loại hoá đơn khối E đọc: Dịch vụ (doanh thu ghi nhận), Đặt cọc, Thu hộ (2 cột riêng). */
const CASHFLOW_REVENUE_TYPES: FinRevenueType[] = ["REVENUE", "DEPOSIT", "COLLECTION_3388"];

/**
 * Khối E: hoá đơn (Dịch vụ / Cọc / Thu hộ) có ngày tính doanh thu trong kỳ (OGS-401 D1: ngày ghi nhận, trống thì ngày hoá đơn) + khoản chi GẮN
 * HỢP ĐỒNG ngày trong kỳ (khách = khách của dự án của hợp đồng; OGS-403: chỉ khoản chi ĐÃ DUYỆT, đã chi = Σ đợt chi có Ngày chi ≤ hôm nay —
 * cùng nguồn với Phải trả của Finance) + khoản thu Dịch vụ của khối A + brand của khách. Chỉ đọc.
 */
async function loadClientCashflow(view: RadarView, items: readonly RadarCashItem[], today: string): Promise<ClientCashflow> {
  const dates = { gte: dbDay(view.range.from), lte: dbDay(view.range.to) };
  const [invoices, expenses] = await Promise.all([
    db.finInvoice.findMany({
      where: andWhere<Prisma.FinInvoiceWhereInput>(revenueDateWhere(dates), { revenueType: { in: CASHFLOW_REVENUE_TYPES } }),
      select: { amountExVat: true, vatRate: true, issueDate: true, revenueRecognitionDate: true, ...invoiceCustomerSelect },
      take: ROW_CAP,
    }),
    db.finExpense.findMany({
      where: { date: dates, contractId: { not: null }, approvalStatus: "DA_DUYET" },
      select: {
        amountExVat: true,
        vatRate: true,
        date: true,
        payments: { where: { deletedAt: null, paidDate: { lte: dbDay(today) } }, select: { amount: true } },
        contract: { select: { project: { select: projectCustomerSelect } } },
      },
      take: ROW_CAP,
    }),
  ]);
  if (invoices.length >= ROW_CAP || expenses.length >= ROW_CAP) console.warn(`[ceo-plan] chạm trần ${ROW_CAP} dòng — số có thể thiếu`);
  const invoiceFacts: CashflowInvoiceFact[] = invoices.map((i) => {
    const c = customerOf(i);
    return {
      customerId: c?.id ?? null,
      customerName: c?.name ?? null,
      revenueType: i.revenueType,
      // OGS-401 (D1): ngày xếp kỳ = ngày ghi nhận, trống thì ngày hoá đơn.
      issueDate: revenueDateOf({ revenueRecognitionDate: ymd(i.revenueRecognitionDate), issueDate: ymd(i.issueDate) }),
      gross: grossAmount(num(i.amountExVat), num(i.vatRate)),
    };
  });
  const expenseFacts: CashflowExpenseFact[] = expenses.map((e) => {
    const c = customerOfProject(e.contract?.project);
    return {
      customerId: c?.id ?? null,
      customerName: c?.name ?? null,
      date: ymd(e.date)!,
      gross: grossAmount(num(e.amountExVat), num(e.vatRate)),
      paid: e.payments.reduce((sum, p) => sum + num(p.amount), 0),
    };
  });
  const customerIds = [
    ...new Set([...invoiceFacts, ...expenseFacts, ...items].map((x) => x.customerId).filter((id): id is string => !!id)),
  ];
  const brandRows = customerIds.length
    ? await db.customerBrand.findMany({
        where: { customerId: { in: customerIds }, archivedAt: null },
        select: { customerId: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const brands: Record<string, string[]> = {};
  for (const b of brandRows) (brands[b.customerId] ??= []).push(b.name);
  return buildClientCashflow({ period: view.period, invoices: invoiceFacts, expenses: expenseFacts, cashItems: items, brands, tiers: tiersOf(view.clients) });
}

/**
 * GET /api/v1/ceo/radar/plan và tab Mục tiêu kinh doanh: khối A–C (số Radar + 3 kịch bản Mô phỏng 01–03), khối D (Actual P&L), khối E
 * (Client Cashflow). Lỗi đọc Finance ở D / E → khối đó null (báo lỗi trong khối), các khối khác vẫn hiện.
 */
export async function loadPlanView(session: AuthSession, period: RadarPeriod): Promise<PlanView> {
  await assertCeoRadar(session);
  return (await planWithCash(period)).plan;
}

/**
 * Tab 4 «Danh mục khách hàng» (OGS-341): ĐÚNG PlanView của tab 1 (Revenue Actual khối D, Client Cashflow khối E, Tier khối A) + khách có nợ
 * quá hạn (khoản Dự thu Dịch vụ của Radar có hạn thanh toán trước hôm nay). Khoản thu Finance lỗi → `overdueCustomerIds` = null.
 */
export async function loadPlanViewWithOverdue(
  session: AuthSession,
  period: RadarPeriod,
): Promise<{ plan: PlanView; overdueCustomerIds: string[] | null }> {
  await assertCeoRadar(session);
  const { plan, items, today } = await planWithCash(period);
  if (plan.cashError) return { plan, overdueCustomerIds: null };
  const overdue = new Set<string>();
  for (const i of items) {
    if (i.kind === "SERVICE" && i.status === "EXPECTED" && i.customerId && i.dueDate && i.dueDate < today && i.amount > 0) overdue.add(i.customerId);
  }
  return { plan, overdueCustomerIds: [...overdue] };
}

/** Dựng PlanView (gọi SAU cổng quyền) + khoản thu Radar dùng để dựng nó. */
async function planWithCash(period: RadarPeriod): Promise<{ plan: PlanView; items: RadarCashItem[]; today: string }> {
  const { view, items, today, cashError } = await buildRadarFor(period, { softCash: true });
  const soft = <T>(label: string, p: Promise<T>): Promise<T | null> =>
    p.catch((err: unknown) => {
      console.error(`[ceo-plan] không đọc được ${label}`, err);
      return null;
    });
  const [rows, actuals, cashflow] = await Promise.all([
    db.ceoRadarScenario.findMany({ where: { year: view.scenario.year } }),
    soft("P&L", loadPlanActuals(view.range)),
    // Khoản thu Finance lỗi → E (Đã thu / Dự thu dùng chung khoản thu đó) cũng báo lỗi, không hiện số thiếu.
    cashError ? Promise.resolve(null) : soft("Client Cashflow", loadClientCashflow(view, items, today)),
  ]);
  const plan: PlanView = {
    radar: view,
    cashError,
    scenarios: planScenariosOf(
      rows.map((r) => ({ kind: r.kind, version: r.version, updatedAt: r.updatedAt.toISOString(), inputs: scenarioInputsOf(r.inputs) })),
      view.scenario.inputs,
    ),
    months: periodRange(period).months.length,
    actuals,
    cashflow,
    // Cùng khoản thu Dịch vụ của khối E → cộng các tháng = Đã thu / Dự thu tiếp của E.
    cashMonthly: cashflow ? buildMonthly(items.filter((i) => i.kind === "SERVICE"), period) : null,
  };
  return { plan, items, today };
}

/**
 * OGS-361 (bảng «Công nợ theo khách» của tab Dòng tiền & Công nợ): khách của các hóa đơn theo ĐÚNG luật khách của khối E (customerOf) —
 * để Đã thu (khối E) và Còn phải thu (AR Finance) cùng một khách. Chỉ đọc; nơi gọi đã kiểm cổng CEO + finance.view.
 */
export async function customersOfInvoices(ids: readonly string[]): Promise<Record<string, { id: string; name: string } | null>> {
  if (ids.length === 0) return {};
  const rows = await db.finInvoice.findMany({ where: { id: { in: [...ids] } }, select: { id: true, ...invoiceCustomerSelect } });
  return Object.fromEntries(rows.map((r) => [r.id, customerOf(r)]));
}
