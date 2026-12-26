import "server-only";
import { Prisma } from "@prisma/client";
import { Workbook } from "exceljs";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { vnToday } from "@/lib/calendar-time";
import type { AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { canOpenCustomer } from "@/lib/tasks/work-view-model";
import { readXlsxFirstSheetCells } from "@/lib/import/table-reader";
import { clampStartYear } from "@/lib/company-start";
import {
  MONTH_COUNT,
  SALES_METRICS,
  SALES_MSG,
  TARGET_COLUMN_COUNT,
  TARGET_FILE_MAX_BYTES,
  TARGET_TEMPLATE_SHEET,
  buildSalesTable,
  changedActuals,
  looksLikeXlsx,
  parseActualsInput,
  parseSalesYear,
  parseTargetSheet,
  salesTargetCan,
  salesYearsOf,
  targetIssueDto,
  targetSnapshot,
  targetTemplateTable,
  type BrandSalesView,
  type TargetIssue,
  type TargetIssueDto,
} from "@/lib/crm/brand-sales-target-model";

// Mục tiêu GMV / NMV của Nhãn (OGS-213) — lớp máy chủ dùng chung cho API /api/v1/brands/<id>/sales-targets (GET xem, POST upload),
// /sales-targets/template (GET file mẫu), /sales-actuals (PUT số thực tế) và tab "Mục tiêu GMV/NMV" của trang Nhãn. Server-only, KHÔNG
// "use server". Quyền (spec mục 8 — chặn ở đây, giao diện chỉ ẩn nút):
//  - Vai: xem = isCommercialScope (CEO / Commercial Manager / Staff); ghi = Commercial Manager / Staff (CEO, Admin chỉ xem) → không thì 403,
//    kiểm TRƯỚC khi đọc Nhãn.
//  - Nhãn có thật + mở được khách theo OGS-174 (canOpenCustomer) + là thành viên space CRM của khách (trừ CEO / Admin) → không thì 404.
// Luật thuần: brand-sales-target-model.ts. NMV không đụng doanh thu / KPI OGS, không ẩn theo quyền tiền OGS-170.

/** Lỗi có mã HTTP riêng (API /api/v1 đọc `httpStatus`). */
export class SalesTargetError extends ActionError {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}

const forbidden = (msg: string = SALES_MSG.forbidden) => new SalesTargetError(msg, 403);
const notFound = () => new SalesTargetError(SALES_MSG.brandNotFound, 404);

interface SalesBrand {
  id: string;
  name: string;
}

/** Kiểm quyền + nạp Nhãn. `need` = "write" → phải ghi được (403 với CEO / Admin / Finance / People). */
async function loadSalesBrand(session: AuthSession, brandId: unknown, need: "view" | "write"): Promise<{ brand: SalesBrand; canWrite: boolean }> {
  const scope = session.user.workScope;
  const can = salesTargetCan(scope);
  if (!can.view || !scope) throw forbidden();
  if (need === "write" && !can.write) throw forbidden(SALES_MSG.writeForbidden);
  if (!isId(brandId)) throw notFound();
  const row = await db.customerBrand.findUnique({
    where: { id: brandId },
    select: { id: true, name: true, customer: { select: { spaceId: true, ownerId: true, teamId: true } } },
  });
  if (!row || !canOpenCustomer(scope, row.customer)) throw notFound();
  if (scope.kind !== "all" && !(await loadCustomerPolicy(session, row.customer.spaceId))) throw notFound();
  return { brand: { id: row.id, name: row.name }, canWrite: can.write };
}

const currentYearOf = (now: Date) => Number(vnToday(now).slice(0, 4));
const currentMonthOf = (now: Date) => Number(vnToday(now).slice(5, 7));

/** Năm được ghi: năm trước, năm nay, năm sau (giờ VN). */
function writableYear(raw: unknown, now: Date): number {
  const year = parseSalesYear(raw);
  if (year === null || !salesYearsOf(currentYearOf(now)).includes(year)) throw new SalesTargetError(SALES_MSG.yearInvalid, 400);
  return year;
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Chạy lại 1 lần khi đụng khoá duy nhất (2 người ghi cùng lúc — lần ghi sau thắng). */
async function retryOnConflict<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return run();
  }
}

// ---------- Xem ----------

async function readView(brand: SalesBrand, year: number, canWrite: boolean, now: Date): Promise<BrandSalesView> {
  const [targets, actuals, uploads] = await Promise.all([
    db.brandSalesTarget.findMany({ where: { brandId: brand.id, year }, select: { metric: true, month: true, amount: true } }),
    db.brandSalesActual.findMany({
      where: { brandId: brand.id, year },
      select: { month: true, gmvActual: true, nmvActual: true, updatedAt: true, updatedBy: { select: { name: true } } },
    }),
    db.brandSalesTargetUpload.findMany({
      where: { brandId: brand.id, year },
      select: { id: true, uploadedAt: true, fileName: true, uploadedBy: { select: { name: true } } },
      orderBy: [{ uploadedAt: "desc" }, { id: "desc" }],
      take: 100,
    }),
  ]);
  const table = buildSalesTable(
    targets.map((t) => ({ metric: t.metric, month: t.month, amount: Number(t.amount) })),
    actuals.map((a) => ({
      month: a.month,
      gmvActual: a.gmvActual === null ? null : Number(a.gmvActual),
      nmvActual: a.nmvActual === null ? null : Number(a.nmvActual),
      updatedBy: a.updatedBy?.name ?? null,
      updatedAt: a.updatedAt.toISOString(),
    })),
  );
  const currentYear = currentYearOf(now);
  return {
    brand,
    year,
    years: salesYearsOf(currentYear),
    current_month: year === currentYear ? currentMonthOf(now) : null,
    has_target: targets.length > 0,
    can_write: canWrite,
    ...table,
    uploads: uploads.map((u) => ({ id: u.id, uploaded_by: u.uploadedBy?.name ?? null, uploaded_at: u.uploadedAt.toISOString(), file_name: u.fileName })),
  };
}

/** GET: bảng 12 tháng + % + lịch sử upload của 1 Nhãn, 1 năm (mặc định năm nay). */
export async function brandSalesViewFor(session: AuthSession, brandId: unknown, yearRaw?: unknown, now: Date = new Date()): Promise<BrandSalesView> {
  const { brand, canWrite } = await loadSalesBrand(session, brandId, "view");
  const year = yearRaw === undefined || yearRaw === null || yearRaw === "" ? currentYearOf(now) : parseSalesYear(yearRaw);
  if (year === null) throw new SalesTargetError(SALES_MSG.yearInvalid, 400);
  // OGS-286: link cũ trỏ năm trước 2026 → mở năm 2026 (dữ liệu cũ vẫn trong DB, chỉ không xem được qua ô Năm).
  return readView(brand, clampStartYear(year), canWrite, now);
}

// ---------- Upload mục tiêu ----------

export type UploadTargetResult = { ok: true; view: BrandSalesView } | { ok: false; issues: TargetIssueDto[] };

const withMessage = (issues: TargetIssue[]) => issues.map(targetIssueDto);
const fileIssue = (code: "not_xlsx" | "too_big"): UploadTargetResult => ({
  ok: false,
  issues: withMessage([{ code, row: null, metric: null, col: null, value: null, expected: null, firstRow: null }]),
});

/**
 * POST upload: kiểm file (đuôi .xlsx + nội dung zip, ≤ 2 MB, sheet đầu đúng mẫu). Có lỗi → trả danh sách lỗi, KHÔNG ghi gì. Hợp lệ → trong 1
 * transaction: thêm 1 dòng lịch sử (kèm bản chụp 24 số) rồi thay 24 mục tiêu của (Nhãn, năm). 2 người upload cùng lúc: lần ghi sau thắng,
 * cả 2 lần đều có trong lịch sử.
 */
export async function uploadBrandSalesTargetFor(
  session: AuthSession,
  brandId: unknown,
  input: { year: unknown; fileName: string; bytes: Uint8Array | null },
  now: Date = new Date(),
): Promise<UploadTargetResult> {
  const { brand, canWrite } = await loadSalesBrand(session, brandId, "write");
  const year = writableYear(input.year, now);
  if (!input.bytes || input.bytes.length === 0) throw new SalesTargetError(SALES_MSG.fileMissing, 400);
  if (input.bytes.length > TARGET_FILE_MAX_BYTES) return fileIssue("too_big");
  if (!looksLikeXlsx(input.fileName, input.bytes.subarray(0, 4))) return fileIssue("not_xlsx");
  let cells: ReturnType<typeof readXlsxFirstSheetCells>;
  try {
    cells = readXlsxFirstSheetCells(Buffer.from(input.bytes), 200, TARGET_COLUMN_COUNT + 6);
  } catch {
    return fileIssue("not_xlsx");
  }
  const parsed = parseTargetSheet(cells ?? []);
  if (!parsed.ok) return { ok: false, issues: withMessage(parsed.issues) };
  const t = parsed.targets;
  const fileName = input.fileName.trim().slice(0, 255) || "muc-tieu.xlsx";
  await retryOnConflict(() =>
    db.$transaction(async (tx) => {
      const upload = await tx.brandSalesTargetUpload.create({
        data: { brandId: brand.id, year, uploadedById: session.user.id, fileName, snapshot: targetSnapshot(t) },
        select: { id: true },
      });
      await tx.brandSalesTarget.deleteMany({ where: { brandId: brand.id, year } });
      await tx.brandSalesTarget.createMany({
        data: SALES_METRICS.flatMap((metric) =>
          t[metric].slice(0, MONTH_COUNT).map((amount, i) => ({ brandId: brand.id, year, metric, month: i + 1, amount: BigInt(amount), uploadId: upload.id })),
        ),
      });
    }),
  );
  return { ok: true, view: await readView(brand, year, canWrite, now) };
}

// ---------- Số thực tế ----------

/**
 * PUT số thực tế cả bảng: chỉ ghi tháng có số khác bản đang lưu (giữ người sửa / lúc sửa của dòng không đổi). Ô trống = xoá số. Cho lưu cả
 * khi chưa có mục tiêu (% hiện "—"). Không khoá tháng cũ.
 */
export async function saveBrandSalesActualsFor(session: AuthSession, brandId: unknown, body: unknown, now: Date = new Date()): Promise<BrandSalesView> {
  const { brand, canWrite } = await loadSalesBrand(session, brandId, "write");
  const input = parseActualsInput(body);
  if (!input.ok) throw new SalesTargetError(input.error, 400);
  const year = writableYear(input.year, now);
  await retryOnConflict(() =>
    db.$transaction(async (tx) => {
      const existing = await tx.brandSalesActual.findMany({
        where: { brandId: brand.id, year },
        select: { month: true, gmvActual: true, nmvActual: true },
      });
      const changed = changedActuals(
        existing.map((e) => ({
          month: e.month,
          gmvActual: e.gmvActual === null ? null : Number(e.gmvActual),
          nmvActual: e.nmvActual === null ? null : Number(e.nmvActual),
        })),
        input.rows,
      );
      for (const r of changed) {
        const values = {
          gmvActual: r.gmv === null ? null : BigInt(r.gmv),
          nmvActual: r.nmv === null ? null : BigInt(r.nmv),
          updatedById: session.user.id,
        };
        await tx.brandSalesActual.upsert({
          where: { brandId_year_month: { brandId: brand.id, year, month: r.month } },
          create: { brandId: brand.id, year, month: r.month, ...values },
          update: values,
          select: { id: true },
        });
      }
    }),
  );
  return readView(brand, year, canWrite, now);
}

// ---------- File mẫu ----------

const TEMPLATE_WIDTHS = [14, ...Array<number>(MONTH_COUNT).fill(12), 14];

/** GET file mẫu (.xlsx): hàng tiêu đề 14 cột + 2 dòng Target GMV / Target NMV, ô số để trống. Ai xem được tab thì tải được. */
export async function brandSalesTemplateFor(session: AuthSession, brandId: unknown): Promise<Uint8Array> {
  await loadSalesBrand(session, brandId, "view");
  const book = new Workbook();
  const sheet = book.addWorksheet(TARGET_TEMPLATE_SHEET);
  for (const row of targetTemplateTable()) sheet.addRow(row.map((v) => (v === "" ? null : v)));
  for (let c = 1; c <= TARGET_COLUMN_COUNT; c++) {
    sheet.getColumn(c).width = TEMPLATE_WIDTHS[c - 1] ?? 12;
    if (c > 1) sheet.getColumn(c).numFmt = "#,##0";
  }
  sheet.getRow(1).font = { bold: true };
  const buf = await book.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
