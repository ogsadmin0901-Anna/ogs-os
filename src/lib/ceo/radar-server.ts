import "server-only";
import { Prisma, type FinRevenueType } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthSession } from "@/lib/require-auth";
import { can } from "@/lib/rbac/can";
import { isSystemCeoUser } from "@/lib/data-hub/data-hub-access";
import { andWhere, dbDay, receivableInvoiceWhere, receivedLegWhere } from "@/lib/finance/finance-scope";
import { vnToday } from "@/lib/calendar-time";
import {
  DEFAULT_SCENARIO_INPUTS,
  RADAR_YEARS,
  buildRadarView,
  decideSave,
  outstandingOf,
  periodRange,
  periodScenarioYear,
  placeExpectedDate,
  radarAccessAllowed,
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

// CEO Radar (OGS-303) — đọc DB rồi gọi luật thuần radar-model.ts. Server-only, KHÔNG "use server".
//  - Quyền: CHỈ CEO V6.3 — isSystemCeoUser (vai V6.3 = CEO, người thật, không phải bot / MCP; Admin không qua) VÀ khoá ceo.radar (quyền
//    "chỉ gán"). Mọi hàm xuất ra (trừ canUseCeoRadar) gọi assertCeoRadar TRƯỚC khi đọc / ghi; thiếu → RadarError 403.
//  - CEO không cần quyền Tài chính / Lương: Radar tự đọc Tài chính qua các hàm lọc dùng chung (receivableInvoiceWhere, receivedLegWhere —
//    finance-scope.ts; tuổi nợ buildAging trong radar-model.ts), đặt sau cổng CEO Radar. KHÔNG gọi loadArApAging (cần quyền đối soát).
//  - Chỉ đọc Tài chính / HR; chỉ ghi 2 bảng ceo_radar_settings, ceo_radar_scenarios + audit_log (AC7). US1 không đọc lương.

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

/** Người gọi được dùng CEO Radar không (chỉ CEO V6.3 có khoá ceo.radar; Admin, bot không bao giờ). */
export async function canUseCeoRadar(session: AuthSession): Promise<boolean> {
  if (session.user.role === "SYSTEM") return false;
  const [systemCeo, hasRadarKey] = await Promise.all([isSystemCeoUser(session.user.id), can(session.user.id, "ceo.radar")]);
  return radarAccessAllowed({ systemCeo, hasRadarKey });
}

/** Cổng quyền của mọi API / loader Radar. */
export async function assertCeoRadar(session: AuthSession): Promise<void> {
  if (!(await canUseCeoRadar(session))) throw new RadarError(RADAR_MSG.denied, 403);
}

const num = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
const json = (v: unknown) => v as Prisma.InputJsonValue;

// ---------- Khoản thu từ Tài chính ----------

const projectCustomerSelect = {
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

const customerOfProject = (p: ProjectCustomerSource | null | undefined) =>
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
  const all = periodRange({ mode: "range", year: RADAR_YEARS[0], quarter: 1, month: 1 });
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

/** GET /api/v1/ceo/radar và tab Mục tiêu kinh doanh: toàn bộ số của màn Radar cho kỳ đang chọn. */
export async function loadRadarView(session: AuthSession, period: RadarPeriod): Promise<RadarView> {
  await assertCeoRadar(session);
  const today = vnToday();
  const year = periodScenarioYear(period);
  await ensureBaseScenario(year);
  const [cash, settings, scenarioRow, lookups] = await Promise.all([
    loadCashItems(today),
    loadSettings(),
    db.ceoRadarScenario.findUnique({ where: { year_kind: { year, kind: "BASE" } } }),
    loadLookups(),
  ]);
  return buildRadarView({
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
}
