import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { requireFinanceBankSheet, requireFinanceView } from "@/lib/finance/finance-access";
import { CONTRACT_STATUS_CODE, FINANCE_PLACEHOLDER_TABS, type FinanceLocation } from "@/lib/finance/finance-catalog";
import { PAYMENT_STATUS } from "@/lib/finance/finance-formulas";
import { pnlByMonth, type DashboardView, type DashPnl } from "@/lib/finance/finance-dashboard-model";
import { cdPremiumOf, depositListOf } from "@/lib/finance/deposit-model";
import { loadDepositRows } from "@/lib/finance/deposit-queries";
import type { FinanceFilters } from "@/lib/finance/finance-filter-model";
import { scopeValueMatches } from "@/lib/finance/finance-filter-model";
import { ymd, type ExpenseRow, type InvoiceRow } from "@/lib/finance/finance-model";
import {
  loadArApAging,
  loadBankRows,
  loadExpenseRows,
  loadInvoiceRows,
  loadPeriodRows,
  loadReconciliation,
  loadSubCategoryRows,
  loadVendorRows,
} from "@/lib/finance/finance-queries";
import { ARAP_TABLE_COLUMNS, arapBaseValues, cleanArApQuery, filterArApRows, isArApAlert, parseAsOf, type ArApAlert } from "@/lib/finance/arap-tab-model";
import { pickScopeValue } from "@/lib/finance/finance-filter-model";
import { parseBankAccount } from "@/lib/finance/bank-tab-model";
import { daysOverdueOf, foExpenseExportColumns, foExpenseExportRow, pnlExpenseAmountOf, SHEET04_NAME, type FoExpenseSource } from "@/lib/finance/expense-tab-model";
import { vnDateOnly } from "@/lib/vn-time";
import type { FoExportData } from "@/lib/finance/bank-fo-export";
import { SHEET05_NAME, sheet05ExportColumns, sheet05ExportRow } from "@/lib/finance/bank-sheet05-model";
import { SHEET06_NAME, SHEET06B_SHEET_NAME, sheet06AExportColumns, sheet06AExportRow, sheet06BExportColumns, sheet06BExportRow } from "@/lib/finance/bank-sheet06-model";
import { andWhere, dbDay, expenseScope, invoiceScope, PNL_EXPENSE_WHERE, revenueDateWhere } from "@/lib/finance/finance-scope";
import {
  loadBankRowsFor,
  loadContractRowsFor,
  loadDashboardView,
  loadExpenseRowsFor,
  loadFinTasks,
  loadInvoiceRowsFor,
  loadLegacyAnnexRowsFor,
  loadRevenueInvoiceRows,
} from "@/lib/finance/finance-v63-queries";
import { parseBankMatch } from "@/lib/finance/revenue-tab-model";
import { finMessages, type FinLocale } from "@/lib/finance/pnl-i18n";
import { SHEET03_NAME, sheet03ExportColumns, sheet03ExportRow, sheet03Record } from "@/lib/finance/invoice-sheet03-model";
import { expensePnlLineLabel, parsePnlFilters, parsePnlPeriod, PNL_EXPORT_KINDS, pnlExportMatrix, rowLabel } from "@/lib/finance/pnl-model";
import { loadPnlView } from "@/lib/finance/pnl-queries";
import { loadPrepaidSlices } from "@/lib/finance/pnl-prepaid-queries";
import { prepaidPnlFact } from "@/lib/finance/prepaid-model";
import { annexListFor } from "@/lib/annexes/annex-server";
import {
  apRows,
  arRows,
  bankStatementRows,
  debtTotals,
  monthsInRange,
  pnlMonthlyRows,
  type ExportColumn,
  type ExportPurpose,
  type ExportSheet,
  type ExportValue,
} from "@/lib/finance/finance-export-model";

// Dựng nội dung file Xuất Excel 6 mục đích của /finance (OGS-203) — server-only. Route (src/app/api/finance/export/route.ts) đã kiểm
// finance.view; mỗi loader ở đây vẫn tự kiểm lại (requireFinanceView). Dữ liệu = đúng loader của các tab (cùng bộ lọc chung From–To,
// Client, Brand — finance-scope.ts), nên file chỉ có bản ghi trong bộ lọc và trong quyền xem của người xuất (việc FIN: chỉ việc người
// xuất được thấy ở màn Công việc). Cách sắp cột / tính số thuần ở finance-export-model.ts.

/** Hàm dịch (next-intl) — khoá trong namespace đã chọn. */
export type ExportTranslate = (key: string, values?: Record<string, string | number>) => string;

export interface ExportContext {
  session: AuthSession;
  loc: FinanceLocation;
  /** Bộ lọc trang (Status theo tab đang mở). */
  filters: FinanceFilters;
  /** Query string gốc (period / bộ lọc riêng của tab P&L). */
  params: Record<string, string | undefined>;
  locale: FinLocale;
  now: Date;
  /** components.finance.export */
  t: ExportTranslate;
  /** common (paymentStatus.*, finRevenueType.*, …) */
  tc: ExportTranslate;
  /** components.finance.annexes */
  ta: ExportTranslate;
}

const num = (d: Prisma.Decimal | number | null | undefined): number => (d == null ? 0 : Number(d));
const PAYMENT_CODE: Record<string, string> = Object.fromEntries(Object.entries(PAYMENT_STATUS).map(([code, text]) => [text, code]));

function labels(ctx: ExportContext) {
  const { t, tc } = ctx;
  return {
    payment: (v: string) => (PAYMENT_CODE[v] ? tc(`paymentStatus.${PAYMENT_CODE[v]}`) : v),
    revenueType: (v: string) => tc(`finRevenueType.${v}`),
    paymentMethod: (v: string | null) => (v ? tc(`finPaymentMethod.${v}`) : null),
    contractStatus: (v: string) => (v in CONTRACT_STATUS_CODE ? tc(`finContractStatus.${CONTRACT_STATUS_CODE[v as keyof typeof CONTRACT_STATUS_CODE]}`) : v),
    yesNo: (v: boolean) => (v ? t("co") : t("khong")),
  };
}

const col = (header: string, kind: ExportColumn["kind"] = "text", width?: number): ExportColumn => ({ header, kind, width });

/** Bộ lọc cho các mục đích ngoài "Bảng đang xem": bỏ Status (mỗi tab một bộ trạng thái). */
const withoutStatus = (f: FinanceFilters): FinanceFilters => ({ ...f, status: null });

// ---------- Cột Thu / Chi (dùng cho Bảng đang xem + Sổ thu chi) ----------

function invoiceSheet(ctx: ExportContext, name: string, rows: InvoiceRow[], full: boolean): ExportSheet {
  const { t } = ctx;
  const l = labels(ctx);
  if (!full) {
    // OGS-249: đúng 27 cột sheet "03 Revenue & Invoice" như bảng (cùng hàm tính — invoice-sheet03-model.ts).
    return { name, columns: sheet03ExportColumns(), rows: rows.map((r) => sheet03ExportRow(sheet03Record(r))) };
  }
  // Sổ thu: cột của tab + đủ ô của form Nhập Thu (Revenue Type, Hình thức thu…).
  return {
    name,
    columns: [
      col(t("col.ma"), "text", 16),
      col(t("col.khachHang"), "text", 28),
      col(t("col.duAn"), "text", 16),
      col("CON", "text", 12),
      col(t("col.dot"), "text", 12),
      col(t("col.soHoaDon"), "text", 14),
      col(t("col.ngayHoaDon"), "date"),
      col(t("col.kyDichVu"), "text", 18),
      col(t("col.hanThanhToan"), "date"),
      col(t("col.truocVat"), "money"),
      col(t("col.vatPhanTram"), "percent", 8),
      col(t("col.gomVat"), "money"),
      col(t("col.daVeOgs"), "money"),
      col(t("col.conPhaiThu"), "money"),
      col(t("col.trangThaiThanhToan"), "text", 16),
      col(t("col.loaiDoanhThu"), "text", 18),
      col(t("col.hinhThucThu"), "text", 20),
      col(t("col.linkChungTu"), "text", 30),
    ],
    rows: rows.map((r) => [
      r.code,
      r.customerName,
      // OGS-446: chưa gắn dự án → Project_ID gốc của file Nhập Excel (nếu có).
      r.projectCode ?? r.projectName ?? r.sourceProjectCode ?? null,
      // OGS-412: chưa gắn hợp đồng → Contract_ID gốc của file Nhập Excel (nếu có).
      r.contractCode ?? r.sourceContractCode ?? null,
      r.installment,
      r.invoiceNo,
      r.issueDate,
      r.servicePeriod,
      r.dueDate,
      r.amountExVat,
      r.vatRate,
      r.gross,
      r.received,
      r.outstanding,
      l.payment(r.paymentStatus),
      l.revenueType(r.revenueType),
      l.paymentMethod(r.paymentMethod),
      r.docUrl,
    ]),
  };
}

/** OGS-403: dữ liệu 37 cột FO sheet 04 của 1 khoản chi (dòng P&L dịch theo ngôn ngữ người xuất; không ghi P&L → "—"). */
export function foExpenseSourceOf(r: ExpenseRow, locale: FinLocale): FoExpenseSource {
  // OGS-448: khoản trả trước có lịch phân bổ → «Chi phí G&A · phân bổ N tháng (…)».
  const pnlLine = expensePnlLineLabel(r, finMessages(locale));
  return { ...r, pnlLine };
}

function expenseSheet(ctx: ExportContext, name: string, rows: ExpenseRow[], full: boolean): ExportSheet {
  const { t } = ctx;
  const l = labels(ctx);
  const category = (r: ExpenseRow) => r.categoryName ?? t("chuaPhanLoai");
  if (!full) {
    // OGS-403: ĐÚNG 37 cột FO sheet "04 Expense & Payment" (cùng hàm với drawer) — bảng trên màn vẫn 12 cột V4.
    return { name: SHEET04_NAME, columns: foExpenseExportColumns(), rows: rows.map((r) => foExpenseExportRow(foExpenseSourceOf(r, ctx.locale))) };
  }
  return {
    name,
    columns: [
      col(t("col.ma"), "text", 16),
      col(t("col.ngay"), "date"),
      col(t("col.nhaCungCap"), "text", 24),
      col(t("col.noiDung"), "text", 32),
      col(t("col.costCenter"), "text", 8),
      col("CON", "text", 12),
      col(t("col.duAn"), "text", 16),
      col(t("col.truocVat"), "money"),
      col(t("col.vatPhanTram"), "percent", 8),
      col(t("col.gomVat"), "money"),
      col("BNK", "text", 14),
      col(t("col.category"), "text", 18),
      col(t("col.subCategory"), "text", 22),
      col(t("col.accountCode"), "text", 12),
      col(t("col.ghiPnl"), "text", 10),
      col(t("col.pitPhanTram"), "percent", 8),
      col(t("col.pitTien"), "money"),
    ],
    rows: rows.map((r) => [
      r.code,
      r.date,
      r.vendorName,
      r.description || null,
      r.costCenterCode,
      r.contractCode,
      r.projectCode,
      r.amountExVat,
      r.vatRate,
      r.gross,
      // OGS-403: BNK của các đợt chi.
      r.paymentBanks.join(", ") || null,
      category(r),
      r.subCategoryName,
      r.accountCode,
      l.yesNo(r.inPnl),
      r.pitRate,
      r.pitAmount,
    ]),
  };
}

/** OGS-449: sổ Tiền gửi & CCTG (kiểm finance.view trước khi đọc). */
async function loadDepositRowsFor() {
  await requireFinanceView();
  return loadDepositRows();
}

// ---------- 1. Bảng đang xem ----------

async function viewSheets(ctx: ExportContext): Promise<ExportSheet[]> {
  const { loc, filters: f, t, tc, ta } = ctx;
  const l = labels(ctx);
  const tabName = tc(`financeTab.${loc.tab}`);
  const sheetName = loc.sub ? `${tabName} - ${tc(`financeSub.${loc.sub}`)}` : tabName;
  if (FINANCE_PLACEHOLDER_TABS.includes(loc.tab)) return [{ name: sheetName, columns: [col(t("dangXayDung"), "text", 30)], rows: [] }];
  switch (loc.tab) {
    case "dashboard":
      return dashboardSheets(ctx, f);
    case "tasks": {
      const { rows } = await loadFinTasks(ctx.session, f);
      return [
        {
          name: sheetName,
          columns: [col(t("col.ma"), "text", 14), col(t("col.tieuDe"), "text", 44), col(t("col.nguoiLam"), "text", 22), col(t("col.han"), "date"), col(t("col.trangThai"), "text", 16)],
          rows: rows.map((r) => [r.code, r.title, r.assigneeName, r.deadline, tc(`workStatusHrFin.${r.status}`)]),
        },
      ];
    }
    case "revenue": {
      if (loc.sub === "contracts") {
        // OGS-402: như sub-tab Hợp đồng — chỉ hợp đồng chính (phụ lục cũ nằm ở sub-tab Phụ lục).
        const rows = (await loadContractRowsFor(f)).filter((r) => r.kind !== "ANNEX");
        return [
          {
            name: sheetName,
            columns: [
              col(t("col.ma"), "text", 12),
              col(t("col.duAn"), "text", 16),
              col(t("col.ten"), "text", 36),
              col(t("col.loai"), "text", 18),
              col(t("col.trangThaiHopDong"), "text", 18),
              col(t("col.giaTriGomVat"), "money"),
              col(t("col.conPhaiThu"), "money"),
              col(t("col.trangThaiThanhToan"), "text", 16),
              col(t("col.soNgayQuaHan"), "number", 10),
            ],
            rows: rows.map((r) => [
              r.code,
              r.project ? (r.project.code ?? r.project.name) : null,
              r.title,
              r.kind === "ANNEX" ? t("phuLucCua", { code: r.parentCode ?? "—" }) : tc(`contractKind.${r.kind}`),
              l.contractStatus(r.status),
              r.gross,
              r.outstanding,
              l.payment(r.paymentStatus),
              r.daysOverdue,
            ]),
          },
        ];
      }
      if (loc.sub === "annexes") {
        const [view, legacy] = await Promise.all([annexListFor(ctx.session, f.status), loadLegacyAnnexRowsFor(f)]);
        const annexes = view.annexes.filter((a) => scopeValueMatches(f.client, a.client_id) && scopeValueMatches(f.brand, a.brand_id));
        // OGS-402 (G2): như sub-tab Phụ lục — phụ lục V6.3 + phụ lục cũ (loại "Phụ lục" của bảng hợp đồng), cột Hợp đồng cuối.
        return [
          {
            name: sheetName,
            columns: [
              col(t("col.soPhuLuc"), "text", 16),
              col(t("col.khachNhan"), "text", 36),
              col(t("col.baoGia"), "text", 12),
              col(t("col.trangThai"), "text", 18),
              col(t("col.prj"), "text", 14),
              col(t("col.capNhat"), "date"),
              col(t("col.hopDong"), "text", 16),
            ],
            rows: [
              ...annexes.map((a) => [
                a.number,
                `${a.client.name} · ${a.brand.name}`,
                a.quote ? ta("baoGiaV", { version: a.quote.version }) : null,
                ta(`status.${a.status}`),
                a.project ? (a.project.code ?? a.project.name) : null,
                a.updated_at.slice(0, 10),
                null,
              ]),
              ...legacy.map((a) => [a.code, [a.clientName, a.brandName].filter(Boolean).join(" · ") || null, null, l.contractStatus(a.status), null, null, a.parentCode]),
            ],
          },
        ];
      }
      // OGS-249: tên sheet = tên sheet 03 → tải lên lại (Nhập Excel) đọc đúng sheet.
      // OGS-402: cùng loader với bảng + 4 thẻ KPI (kỳ theo ngày ghi nhận, Status sheet 03, Khớp NH ?match=) — vẫn đủ 27 cột FO.
      return [invoiceSheet(ctx, SHEET03_NAME, await loadRevenueInvoiceRows(f, parseBankMatch(ctx.params.match)), false)];
    }
    case "expense": {
      if (loc.sub === "vendors") {
        const rows = await loadVendorRows();
        return [
          {
            name: sheetName,
            columns: [col(t("col.ma"), "text", 10), col(t("col.ten"), "text", 32), col(t("col.maSoThue"), "text", 16), col(t("col.lienHe"), "text", 36), col(t("col.soKhoanChi"), "number", 10), col(t("col.trangThai"), "text", 12)],
            rows: rows.map((r) => [r.code, r.name, r.taxCode, [r.contactName, r.phone, r.email].filter(Boolean).join(" · ") || null, r.expenseCount, r.active ? t("dangDung") : t("ngungDung")]),
          },
        ];
      }
      if (loc.sub === "subcategories") {
        // OGS-403: danh mục Sub-category — Category | Sub-category | Account code (+ cột đang có của màn).
        const rows = await loadSubCategoryRows();
        return [
          {
            name: sheetName,
            columns: [col(t("col.category"), "text", 18), col(t("col.subCategory"), "text", 28), col(t("col.accountCode"), "text", 12), col(t("col.ghiPnl"), "text", 10), col(t("col.soKhoanChi"), "number", 10)],
            rows: rows.map((r) => [r.categoryName, r.name, r.accountCode, l.yesNo(r.inPnl), r.expenseCount]),
          },
        ];
      }
      // OGS-403: cùng loader + bộ lọc với bảng 12 cột / 4 thẻ KPI (kỳ, Client / Brand, Status tự tính).
      return [expenseSheet(ctx, sheetName, await loadExpenseRowsFor(f, null), false)];
    }
    case "bank": {
      if (loc.sub === "deposits") {
        // OGS-449: sổ Tiền gửi & CCTG — mọi khoản, đủ cột của bảng + Chênh lệch CCTG.
        const rows = depositListOf(await loadDepositRowsFor(), "ALL");
        return [
          {
            name: sheetName,
            columns: [
              col(t("deposit.loai"), "text", 12),
              col(t("deposit.soSo"), "text", 22),
              col(t("deposit.ngayMo"), "date"),
              col(t("deposit.kyHan"), "number", 10),
              col(t("deposit.ngayDaoHan"), "date"),
              col(t("deposit.gocGiaMua"), "money"),
              col(t("deposit.menhGia"), "money"),
              col(t("deposit.chenhLech"), "money"),
              col(t("deposit.laiDaNhan"), "money"),
              col(t("deposit.trangThai"), "text", 14),
              col(t("deposit.ngayTatToan"), "date"),
              col(t("deposit.gdMo"), "text", 16),
              col(t("deposit.gdTatToan"), "text", 16),
              col(t("deposit.ghiChu"), "text", 30),
            ],
            rows: rows.map((r) => [
              t(`deposit.kind.${r.kind}`),
              r.number,
              r.openDate,
              r.termMonths,
              r.maturityDate,
              r.principal,
              r.faceValue,
              cdPremiumOf(r),
              r.interestReceived,
              t(`deposit.status.${r.status}`),
              r.closedDate,
              r.openTxn?.code ?? null,
              r.closeTxn?.code ?? null,
              r.note,
            ]),
          },
        ];
      }
      if (loc.sub === "reconciliation") {
        // OGS-250: bảng A (13 cột) + bảng B (10 cột) của sheet "06 Bank Reconciliation" — 2 sheet, không bộ lọc. OGS-404: sub-tab Đối soát
        // (loader tự kiểm finance.recon.view → thiếu quyền = 403).
        const view = await loadReconciliation({ withOptions: false });
        return [
          { name: SHEET06_NAME, columns: sheet06AExportColumns(), rows: view.matches.map((m) => sheet06AExportRow(m.record)) },
          { name: SHEET06B_SHEET_NAME, columns: sheet06BExportColumns(), rows: view.months.map((m) => sheet06BExportRow(m.record)) },
        ];
      }
      // OGS-250: đúng 25 cột sheet "05 Bank Transactions", tên sheet = tên sheet 05 → tải lên lại (Nhập sao kê) đọc đúng sheet.
      // OGS-404: cùng Kỳ / Tài khoản / Trạng thái với bảng Giao dịch.
      const rows = await loadBankRowsFor(f, parseBankAccount(ctx.params.account));
      return [{ name: SHEET05_NAME, columns: sheet05ExportColumns(), rows: rows.map((r) => sheet05ExportRow(r.sheet)) }];
    }
    case "arap":
      return arapSheets(ctx, sheetName);
    case "pnl": {
      if (loc.sub === "locks") {
        const rows = await loadPeriodRows(ctx.now);
        return [
          {
            name: sheetName,
            columns: [col(t("col.ky"), "text", 10), col(t("col.trangThai"), "text", 12), col(t("col.chotLuc"), "text", 20), col(t("col.nguoiChot"), "text", 22)],
            rows: rows.map((r) => [r.month, r.locked ? t("daChot") : t("dangMo"), r.lockedAt ? r.lockedAt.slice(0, 16).replace("T", " ") : null, r.lockedByName]),
          },
        ];
      }
      // Tab P&L: đúng kỳ + bộ lọc của tab (period / khách / dự án / dịch vụ / nguồn lead / CC / Client / Brand) — cùng hàm với pnl-export.
      const view = await loadPnlView(parsePnlPeriod(ctx.params.period, ctx.now), parsePnlFilters(ctx.params));
      const [header, ...rows] = pnlExportMatrix(view.report, finMessages(ctx.locale));
      return [
        {
          name: sheetName,
          // OGS-406: 7 cột (thêm % DT kế hoạch / % DT thực tế) — kiểu cột theo PNL_EXPORT_KINDS.
          columns: header.map((h, i) => col(String(h), PNL_EXPORT_KINDS[i] ?? "text", i === 0 ? 40 : PNL_EXPORT_KINDS[i] === "percent" ? 14 : 18)),
          rows: rows.map((r) => r.map((c) => (c === "" ? null : c))),
        },
      ];
    }
    default:
      return [{ name: sheetName, columns: [col(t("dangXayDung"), "text", 30)], rows: [] }];
  }
}

// ---------- OGS-405: Tab 6 Phải thu & Phải trả ----------

/**
 * Sub-tab đang xem (AR hoặc AP) theo ĐÚNG bộ lọc của màn: Ngày báo cáo (?asof=), Client / Brand, Trạng thái (4 cảnh báo), NCC (?vendor=, AP),
 * ô tìm (?q=) — cùng hàm buildArApAging (loadArApAging kiểm finance.recon.view → thiếu quyền = 403) + cùng hàm lọc với màn
 * (arap-tab-model.ts). Cột: 8 cột của bảng (+ AR: Loại phải thu) rồi đủ cột FO của chứng từ gốc (AR: 27 cột sheet 03, AP: 37 cột sheet 04 —
 * giá trị hiện tại của chứng từ, không theo ngày báo cáo). AR: thương mại trước, khác sau (CSV chỉ lấy sheet đầu nên gộp 1 sheet).
 */
async function arapSheets(ctx: ExportContext, sheetName: string): Promise<ExportSheet[]> {
  const { t, params, filters: f } = ctx;
  const side = ctx.loc.sub === "ap" ? "ap" : "ar";
  const today = ymd(vnDateOnly(ctx.now))!;
  const view = await loadArApAging(f, parseAsOf(params.asof, today));
  const filter = { status: isArApAlert(f.status) ? f.status : null, vendor: side === "ap" ? pickScopeValue(params.vendor) : null, q: cleanArApQuery(params.q) };
  const alertText = (a: ArApAlert) => t(side === "ar" ? `arap.alertAr.${a}` : `arap.alertAp.${a}`);
  const base = ARAP_TABLE_COLUMNS.map((c) => {
    const header = t(`arap.col.${c === "party" ? (side === "ar" ? "partyAr" : "partyAp") : c}`);
    if (c === "due") return col(header, "date");
    if (c === "outstanding") return col(header, "money");
    if (c === "daysOverdue") return col(header, "number", 10);
    return col(header, "text", c === "content" ? 36 : c === "alert" ? 26 : c === "code" ? 16 : 22);
  });
  if (side === "ap") {
    const rows = filterArApRows(view.ap.rows, filter, "ap");
    const docs = rows.length ? await loadExpenseRows({ id: { in: rows.map((r) => r.id) } }) : [];
    const byId = new Map(docs.map((d) => [d.id, d]));
    const fo = foExpenseExportColumns();
    return [
      {
        name: sheetName,
        columns: [...base, ...fo],
        rows: rows.map((r) => {
          const doc = byId.get(r.id);
          return [...arapBaseValues(r, alertText), ...(doc ? foExpenseExportRow(foExpenseSourceOf(doc, ctx.locale)) : fo.map(() => null))];
        }),
      },
    ];
  }
  const rows = filterArApRows(view.ar.rows, filter, "ar").sort((a, b) => (a.detail?.arKind === b.detail?.arKind ? 0 : a.detail?.arKind === "TRADE" ? -1 : 1));
  const docs = rows.length ? await loadInvoiceRows({ id: { in: rows.map((r) => r.id) } }) : [];
  const byId = new Map(docs.map((d) => [d.id, d]));
  const fo = sheet03ExportColumns();
  return [
    {
      name: sheetName,
      columns: [...base, col(t("arap.arKind"), "text", 20), ...fo],
      rows: rows.map((r) => {
        const doc = byId.get(r.id);
        return [
          ...arapBaseValues(r, alertText),
          r.detail?.arKind === "TRADE" ? t("arap.trade") : t("arap.other"),
          ...(doc ? sheet03ExportRow(sheet03Record(doc)) : fo.map(() => null)),
        ];
      }),
    },
  ];
}

// ---------- 2. Sổ thu chi ----------

async function ledgerSheets(ctx: ExportContext): Promise<ExportSheet[]> {
  const f = withoutStatus(ctx.filters);
  const [invoices, expenses] = await Promise.all([loadInvoiceRowsFor(f), loadExpenseRowsFor(f, null)]);
  return [invoiceSheet(ctx, ctx.t("sheet.thu"), invoices, true), expenseSheet(ctx, ctx.t("sheet.chi"), expenses, true)];
}

// ---------- 3. Công nợ ----------

function debtColumns(ctx: ExportContext, settledHeader: string): ExportColumn[] {
  const { t } = ctx;
  return [
    col(t("col.ma"), "text", 16),
    col(t("col.doiTac"), "text", 28),
    col(t("col.duAn"), "text", 16),
    col(t("col.ngay"), "date"),
    col(t("col.han"), "date"),
    col(t("col.tong"), "money"),
    col(settledHeader, "money"),
    col(t("col.conLai"), "money"),
    col(t("col.soNgayQuaHan"), "number", 10),
  ];
}

async function debtRows(ctx: ExportContext): Promise<{ ar: ExportValue[][]; ap: ExportValue[][] }> {
  const f = withoutStatus(ctx.filters);
  const today = ymd(vnDateOnly(ctx.now))!;
  const [invoices, expenses] = await Promise.all([loadInvoiceRowsFor(f), loadExpenseRowsFor(f, null)]);
  return {
    ar: arRows(
      invoices.map((r) => ({
        code: r.code,
        partner: r.customerName,
        project: r.projectCode ?? r.projectName,
        date: r.issueDate,
        due: r.dueDate,
        gross: r.gross,
        received: r.received,
        outstanding: r.outstanding,
        daysOverdue: r.daysOverdue,
      })),
    ),
    // OGS-403: chỉ khoản chi đã duyệt; Đã trả = Σ đợt chi (cùng số với tab Chi phí & Thanh toán / Tab 6 AP).
    ap: apRows(
      expenses
        .filter((r) => r.approvalStatus === "DA_DUYET")
        .map((r) => ({
          code: r.code,
          partner: r.vendorName,
          project: r.projectCode,
          date: r.date,
          due: r.dueDate,
          // OGS-432: Tổng phải trả (gồm VAT − thuế TNCN + phí ngoại tệ) — cùng số với tab Chi phí / Phải trả.
          gross: r.payable,
          paid: r.paid,
          daysOverdue: daysOverdueOf({ dueDate: r.dueDate, outstanding: r.outstanding }, today),
        })),
    ),
  };
}

async function debtSheets(ctx: ExportContext): Promise<ExportSheet[]> {
  const { ar, ap } = await debtRows(ctx);
  return [
    { name: ctx.t("sheet.ar"), columns: debtColumns(ctx, ctx.t("col.daThu")), rows: ar },
    { name: ctx.t("sheet.ap"), columns: debtColumns(ctx, ctx.t("col.daTra")), rows: ap },
  ];
}

// ---------- 4. Sao kê ngân hàng ----------

async function bankSheets(ctx: ExportContext): Promise<ExportSheet[]> {
  await requireFinanceView();
  const { filters: f, t } = ctx;
  const from = dbDay(f.from);
  // Giao dịch NH không gắn dự án → không theo Client / Brand (như tab Bank Transactions).
  const [txns, before] = await Promise.all([
    db.finBankTransaction.findMany({
      where: { date: { gte: from, lte: dbDay(f.to) } },
      select: {
        code: true,
        date: true,
        direction: true,
        amount: true,
        account: true,
        counterparty: true,
        content: true,
        // OGS-250: mã chứng từ đã khớp đọc theo bảng khớp (Đối soát) — gồm dòng "OS (cũ)" chuyển từ chặng thu / khoản chi.
        matches: { select: { docCode: true, invoice: { select: { code: true } }, expense: { select: { code: true } } }, orderBy: { code: "asc" } },
      },
      orderBy: [{ date: "asc" }, { code: "asc" }],
    }),
    db.finBankTransaction.groupBy({ by: ["direction"], where: { date: { lt: from } }, _sum: { amount: true } }),
  ]);
  const opening = before.reduce((s, b) => s + (b.direction === "IN" ? num(b._sum.amount) : b.direction === "OUT" ? -num(b._sum.amount) : 0), 0);
  const rows = bankStatementRows(
    opening,
    txns.map((x) => ({
      date: ymd(x.date)!,
      code: x.code,
      direction: x.direction,
      amount: num(x.amount),
      account: x.account,
      counterparty: x.counterparty,
      content: x.content,
      matched: [...new Set(x.matches.map((m) => m.invoice?.code ?? m.expense?.code ?? m.docCode))],
    })),
  );
  return [
    {
      name: t("sheet.saoKe"),
      columns: [
        col(t("col.ngay"), "date"),
        col(t("col.ma"), "text", 16),
        col(t("col.taiKhoan"), "text", 18),
        col(t("col.doiTac"), "text", 26),
        col(t("col.moTa"), "text", 36),
        col(t("col.tienVao"), "money"),
        col(t("col.tienRa"), "money"),
        col(t("col.soDu"), "money"),
        col(t("col.daKhop"), "text", 28),
      ],
      rows: [[null, null, null, null, t("soDuDauKy"), null, null, opening, null], ...rows],
    },
  ];
}

// ---------- 5. P&L theo tháng ----------

function pnlSheetOf(ctx: ExportContext, pnl: DashPnl): ExportSheet {
  const fm = finMessages(ctx.locale);
  return {
    name: ctx.t("sheet.pnl"),
    columns: [col(fm.cols.line, "text", 40), ...pnl.months.map((m) => col(m, "money", 16)), col(ctx.t("col.tongKy"), "money", 18)],
    rows: pnlMonthlyRows(pnl, (key) => rowLabel(key, fm)),
  };
}

async function pnlMonthlySheet(ctx: ExportContext, f: FinanceFilters): Promise<ExportSheet> {
  await requireFinanceView();
  const range = { gte: dbDay(f.from), lte: dbDay(f.to) };
  const months = monthsInRange(f.from, f.to);
  const [invoices, expenses, prepaid] = await Promise.all([
    db.finInvoice.findMany({
      // OGS-401 (D1): theo ngày ghi nhận doanh thu, trống thì ngày hóa đơn — như tab P&L / Tổng quan.
      where: andWhere<Prisma.FinInvoiceWhereInput>(revenueDateWhere(range), invoiceScope(f)),
      select: { issueDate: true, revenueRecognitionDate: true, amountExVat: true, revenueType: true },
    }),
    db.finExpense.findMany({
      // Chỉ khoản chi Ghi P&L (OGS-203) — như tab P&L / Dashboard.
      where: andWhere<Prisma.FinExpenseWhereInput>({ date: range }, PNL_EXPENSE_WHERE, expenseScope(f)),
      select: { date: true, amountExVat: true, fxFeeAmount: true, contractId: true, categoryId: true, costCenter: { select: { code: true } } },
    }),
    // OGS-448: phân bổ chi phí trả trước vào Chi phí G&A từng tháng (như tab P&L).
    loadPrepaidSlices(months[0], months[months.length - 1], expenseScope(f)),
  ]);
  const pnl = pnlByMonth(
    months,
    invoices.map((i) => ({ issueDate: ymd(i.issueDate), revenueRecognitionDate: ymd(i.revenueRecognitionDate), amountExVat: num(i.amountExVat), revenueType: i.revenueType })),
    [
      ...expenses.map((e) => ({ date: ymd(e.date)!, amountExVat: pnlExpenseAmountOf({ amountExVat: num(e.amountExVat), fxFeeAmount: e.fxFeeAmount == null ? null : num(e.fxFeeAmount) }), hasContract: !!e.contractId, ccCode: e.costCenter?.code ?? null, categoryId: e.categoryId })),
      ...prepaid.map((x) => ({ date: x.date, ...prepaidPnlFact(x) })),
    ],
  );
  return pnlSheetOf(ctx, pnl);
}

// ---------- 6. Báo cáo tháng cho CEO ----------

/**
 * Số của tab Tổng quan (cùng số, cùng cách tính — loadDashboardView, OGS-401): 4 KPI, Thu / Chi thực tế, dòng tiền ròng, P&L nhanh. Ô chưa có
 * dữ liệu (vd chưa có số dư đầu kỳ từ FO) để TRỐNG — không ghi 0.
 */
function kpiSheetOf(ctx: ExportContext, v: DashboardView): ExportSheet {
  const { t } = ctx;
  const fm = finMessages(ctx.locale);
  const period = v.range.fromMonth === v.range.toMonth ? v.range.fromMonth : `${v.range.fromMonth} – ${v.range.toMonth}`;
  const cash = (n: number): number | null => (v.bank.hasActivity ? n : null);
  const pnl = (n: number): number | null => (v.pnl.empty ? null : n);
  return {
    name: t("sheet.kpi"),
    columns: [col(t("col.chiSo"), "text", 44), col(t("col.giaTri"), "money", 20)],
    rows: [
      [t("kpi.doanhThuThang", { month: period }), v.revenue],
      [t("kpi.soDuDauKy", { month: v.range.fromMonth }), v.bank.opening],
      [t("kpi.soDuNganHang", { date: v.range.to }), v.bank.closing],
      // OGS-449: Thu / Chi thực tế bỏ tiền chuyển vào / tất toán tiền gửi (2 dòng riêng) + 4 ô tiền tại ngày cuối kỳ.
      [t("kpi.thuThucTe"), cash(v.cash.actualIn)],
      [t("kpi.chiThucTe"), cash(v.cash.actualOut)],
      [t("kpi.dongTienRong"), cash(v.cash.net)],
      [t("kpi.chuyenVaoTienGui"), cash(v.cash.toDeposit)],
      [t("kpi.tatToanTienGui"), cash(v.cash.fromDeposit)],
      [t("kpi.gopVon"), cash(v.cash.capital)],
      // OGS-449 (bổ sung): Số dư đầu kỳ (4 ô tại ngày trước đầu kỳ) + Vốn góp lũy kế.
      [t("kpi.dauKyTkThanhToan", { date: v.openingAssets.asOf }), v.openingAssets.checking],
      [t("kpi.dauKyTienGui", { date: v.openingAssets.asOf }), v.openingAssets.savings],
      [t("kpi.dauKyCctg", { date: v.openingAssets.asOf }), v.openingAssets.cd],
      [t("kpi.dauKyTongTien", { date: v.openingAssets.asOf }), v.openingAssets.total],
      [t("kpi.tkThanhToan", { date: v.assets.asOf }), v.assets.checking],
      [t("kpi.tienGuiKyHan", { date: v.assets.asOf }), v.assets.savings],
      [v.assets.cdMissingFace > 0 ? t("kpi.cctgTamGiaMua", { date: v.assets.asOf, count: v.assets.cdMissingFace }) : t("kpi.cctg", { date: v.assets.asOf }), v.assets.cd],
      [t("kpi.tongTien", { date: v.assets.asOf }), v.assets.total],
      [t("kpi.vonGop", { date: v.capital.asOf }), v.capital.total],
      [t("kpi.phaiThu", { date: v.asOf }), v.receivable.total],
      [t("kpi.phaiThuQuaHan"), v.receivable.overdue],
      [t("kpi.phaiTra", { date: v.asOf }), v.payable.total],
      [t("kpi.phaiTraQuaHan"), v.payable.overdue],
      [rowLabel("GROSS", fm), pnl(v.pnl.values.GROSS)],
      [rowLabel("EBITDA", fm), pnl(v.pnl.values.EBITDA)],
      [rowLabel("NPAT", fm), pnl(v.pnl.values.NPAT)],
    ],
  };
}

/** Tab Tổng quan đang mở: bảng số + P&L theo tháng của kỳ đang chọn (trọn tháng). */
async function dashboardSheets(ctx: ExportContext, f: FinanceFilters): Promise<ExportSheet[]> {
  const v = await loadDashboardView(f);
  return [kpiSheetOf(ctx, v), await pnlMonthlySheet(ctx, { ...f, from: v.range.from, to: v.range.to })];
}

async function ceoSheets(ctx: ExportContext): Promise<ExportSheet[]> {
  const f = withoutStatus(ctx.filters);
  const { t } = ctx;
  // P&L của báo cáo CEO: mỗi tháng trong kỳ From–To một cột (như mục đích 5).
  const [dash, pnl, debts] = await Promise.all([loadDashboardView(f), pnlMonthlySheet(ctx, f), debtRows(ctx)]);
  const kpi = kpiSheetOf(ctx, dash);
  const d = debtTotals(debts.ar, debts.ap);
  return [
    kpi,
    pnl,
    {
      name: t("sheet.congNo"),
      columns: [col(t("col.chiSo"), "text", 36), col(t("col.conLai"), "money", 20), col(t("col.soChungTu"), "number", 12)],
      rows: [
        [t("debt.phaiThu"), d.ar, d.arCount],
        [t("debt.phaiThuQuaHan"), d.arOverdue, null],
        [t("debt.phaiTra"), d.ap, d.apCount],
      ],
    },
  ];
}

/** Các sheet của file theo mục đích. */
export async function buildExportSheets(purpose: ExportPurpose, ctx: ExportContext): Promise<ExportSheet[]> {
  switch (purpose) {
    case "view":
      return viewSheets(ctx);
    case "ledger":
      return ledgerSheets(ctx);
    case "arap":
      return debtSheets(ctx);
    case "bank":
      return bankSheets(ctx);
    case "pnl":
      return [await pnlMonthlySheet(ctx, withoutStatus(ctx.filters))];
    case "ceo":
      return ceoSheets(ctx);
  }
}

// ---------- OGS-395: Xuất Excel (FO) — sheet 05 + 06 giữ công thức ----------

/**
 * Dữ liệu file "Xuất Excel (FO)" của tab Giao dịch NH / Đối soát: 25 cột MỌI giao dịch (Running Balance cần toàn bộ lịch sử) + bảng A + bảng
 * B; lọc tháng + ghi công thức ở bank-fo-export.ts. Quyền riêng finance.bank.sheet — kiểm TRƯỚC khi đọc (route cũng kiểm).
 */
export async function loadBankFoExport(month: string | null): Promise<FoExportData> {
  await requireFinanceBankSheet();
  const [bank, recon] = await Promise.all([loadBankRows(), loadReconciliation({ withOptions: false })]);
  return { month, bank: bank.map((b) => b.sheet), matches: recon.matches.map((m) => m.record), months: recon.months.map((m) => m.record) };
}
