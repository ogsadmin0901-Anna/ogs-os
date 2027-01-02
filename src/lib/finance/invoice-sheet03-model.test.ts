import { test } from "node:test";
import assert from "node:assert/strict";
import { exportWorkbook } from "./finance-export-xlsx";
import { readXlsx, writeXlsx } from "@/lib/import/table-reader";
import {
  bankMatchedOf,
  codeKey,
  collectedDateOf,
  DATA_SOURCE_EXCEL,
  formatSheet03,
  invoiceSeqOf,
  locateSheet03,
  parseSheetDate,
  parseSheetMoney,
  parseSheetVat,
  planSheet03Import,
  SHEET03_COLUMNS,
  SHEET03_NAME,
  SHEET03_STATUS,
  sheet03ExportColumns,
  sheet03ExportRow,
  sheet03Record,
  type Sheet03Column,
  type Sheet03FileRow,
  type Sheet03Lookups,
  type Sheet03Source,
  bankCandidate,
  HELD_IMPORT_TYPES,
  IMPORT_COLLECTION_NOTE,
  importSignature,
  pickCustomer,
  type ExistingInvoiceInfo,
  type FreeBankTxn,
} from "./invoice-sheet03-model";
import { HELD_REVENUE_TYPES } from "./revenue-tab-model";

// OGS-249 — 27 cột sheet "03 Revenue & Invoice": tính cột, xuất, đọc file, đối chiếu khi nhập.

const TODAY = new Date(Date.UTC(2026, 11, 24));

function source(over: Partial<Sheet03Source> = {}): Sheet03Source {
  return {
    code: "INV-2026-001",
    contractCode: "CON001",
    customerCode: "CUS006",
    customerOnlyName: "Adiva",
    projectCode: "PRJ001",
    revenueType: "REVENUE",
    installment: "Đợt 1",
    invoiceNo: "0001234",
    docUrl: null,
    issueDate: "2026-11-05",
    servicePeriod: "2026-11",
    revenueRecognitionDate: "2026-11-30",
    vatRate: 8,
    gross: 86_400_000,
    dueDate: "2026-12-05",
    received: 0,
    collectedDate: null,
    daysOverdue: 19,
    bankMatched: false,
    note: "Ghi chú",
    dataSource: "OS",
    paymentMethod: "TRANSFER",
    ...over,
  };
}

function lookups(over: Partial<Sheet03Lookups> = {}): Sheet03Lookups {
  return {
    invoices: new Map(),
    customers: new Map([["CUS006", [{ id: "cus6", name: "Adiva" }]]]),
    contracts: new Map([["CON001", { id: "con1", projectId: "prj1", projectCode: "PRJ001", vatRate: 8 }]]),
    projects: new Map([["PRJ001", [{ id: "prj1", code: "PRJ001" }]]]),
    lockedMonths: new Set(),
    today: TODAY,
    ...over,
  };
}

/** 1 dòng file từ bản ghi 27 cột (đã định dạng như người gõ). */
function fileRow(line: number, rec: Record<Sheet03Column, string | number | null>, over: Partial<Record<Sheet03Column, string>> = {}): Sheet03FileRow {
  const cells: Partial<Record<Sheet03Column, string>> = {};
  for (const c of SHEET03_COLUMNS) cells[c] = formatSheet03(c, rec[c]);
  return { line, cells: { ...cells, ...over } };
}

test("đúng 27 cột, đúng tên + thứ tự sheet 03", () => {
  assert.equal(SHEET03_COLUMNS.length, 27);
  assert.equal(SHEET03_COLUMNS[0], "Invoice_ID");
  assert.equal(SHEET03_COLUMNS[12], "Period (auto)");
  assert.equal(SHEET03_COLUMNS[23], "Bank match (auto)");
  assert.equal(SHEET03_COLUMNS[26], "Hình thức thu");
  assert.deepEqual(
    sheet03ExportColumns().map((c) => c.header),
    [...SHEET03_COLUMNS],
  );
});

test("cột tự tính: Revenue / VAT Amount, Period, Outstanding, Payment Status, Account_Code trống", () => {
  const r = sheet03Record(source());
  assert.equal(r["Revenue Amount (chưa VAT, auto)"], 80_000_000);
  assert.equal(r["VAT Amount (auto)"], 6_400_000);
  assert.equal(r["Period (auto)"], "2026-11");
  assert.equal(r["Outstanding (auto)"], 86_400_000);
  assert.equal(r["Payment Status (auto)"], SHEET03_STATUS.OVERDUE);
  assert.equal(r["Account_Code (auto)"], null);
  assert.equal(r["Khách hàng (auto)"], "Adiva");
  assert.equal(r["Revenue Type"], "Dịch vụ");
  assert.equal(r["Hình thức thu"], "Chuyển khoản");
  assert.equal(formatSheet03("VAT %", r["VAT %"]), "8.0%");
  assert.equal(formatSheet03("Invoice Total (gồm VAT)", r["Invoice Total (gồm VAT)"]), "86.400.000 ₫");
  assert.equal(formatSheet03("Collected Amount", 0), "0 ₫");
  assert.equal(formatSheet03("Invoice Date", r["Invoice Date"]), "05/11/2026");
});

test("Payment Status: đủ → Đã thu đủ; thu một phần (kể cả quá hạn) → Thu một phần; chưa thu chưa tới hạn → Chưa thu", () => {
  assert.equal(sheet03Record(source({ received: 86_400_000, daysOverdue: 0 }))["Payment Status (auto)"], SHEET03_STATUS.PAID);
  assert.equal(sheet03Record(source({ received: 10_000_000 }))["Payment Status (auto)"], SHEET03_STATUS.PARTIAL);
  assert.equal(sheet03Record(source({ daysOverdue: 0 }))["Payment Status (auto)"], SHEET03_STATUS.UNPAID);
});

test("AC7: hóa đơn cũ — RRD, Nguồn dữ liệu, Account_Code trống; Period theo Invoice Date; Service Period chữ cũ giữ nguyên", () => {
  const r = sheet03Record(source({ revenueRecognitionDate: null, dataSource: null, servicePeriod: "01/11–30/11/2026", issueDate: "2026-10-20" }));
  assert.equal(r["Revenue Recognition Date"], null);
  assert.equal(r["Nguồn dữ liệu"], null);
  assert.equal(r["Period (auto)"], "2026-10");
  assert.equal(r["Service Period (YYYY-MM)"], "01/11–30/11/2026");
});

test("Collected Date = lần thu gần nhất đã tính Đã thu; Bank match khi mọi lần thu về OGS đã nối NH", () => {
  const legs = [
    { route: "CLIENT_OGS", date: "2026-12-01", bankDirection: "IN" },
    { route: "CLIENT_OGS", date: "2026-12-10", bankDirection: null },
    { route: "CLIENT_OGS", date: "2026-11-15", bankDirection: "IN" },
  ];
  assert.equal(collectedDateOf(legs), "2026-12-01");
  assert.equal(bankMatchedOf(legs), false);
  assert.equal(bankMatchedOf([legs[0], legs[2]]), true);
  assert.equal(bankMatchedOf([]), false);
  assert.equal(sheet03Record(source({ bankMatched: true }))["Bank match (auto)"], "Khớp NH");
});

test("đọc ô: ngày dd/mm/yyyy, tiền có ₫ / dấu chấm, VAT 8.0% hoặc 0.08", () => {
  assert.deepEqual(parseSheetDate("05/11/2026"), { ok: true, value: "2026-11-05" });
  assert.deepEqual(parseSheetDate("2026-11-05"), { ok: true, value: "2026-11-05" });
  assert.equal(parseSheetDate("31/02/2026").ok, false);
  assert.equal(parseSheetDate("hôm qua").ok, false);
  assert.deepEqual(parseSheetMoney("86.400.000 ₫"), { ok: true, value: 86_400_000 });
  assert.deepEqual(parseSheetMoney("86400000"), { ok: true, value: 86_400_000 });
  assert.equal(parseSheetMoney("abc").ok, false);
  assert.equal(parseSheetMoney("-5").ok, false);
  assert.deepEqual(parseSheetVat("8.0%"), { ok: true, value: 8 });
  assert.deepEqual(parseSheetVat("0.08"), { ok: true, value: 8 });
  assert.deepEqual(parseSheetVat("10"), { ok: true, value: 10 });
});

test("tìm hàng tiêu đề ở hàng 4 của sheet 03, bỏ dòng trống; file lạ → badTemplate", () => {
  const rec = sheet03Record(source());
  const table = [["Tiêu đề"], ["ghi chú"], [], [...SHEET03_COLUMNS], SHEET03_COLUMNS.map((c) => formatSheet03(c, rec[c])), SHEET03_COLUMNS.map(() => "")];
  const sheets = new Map([
    ["Khác", [["x"]]],
    [SHEET03_NAME, table],
  ]);
  const got = locateSheet03(sheets);
  assert.ok(got.ok);
  assert.equal(got.rows.length, 1);
  assert.equal(got.rows[0].line, 5);
  assert.equal(got.rows[0].cells.Invoice_ID, "INV-2026-001");
  assert.deepEqual(locateSheet03(new Map([["A", [["Mã", "Tên"]]]])), { ok: false, error: "badTemplate" });
});

test("AC2 + AC3: file vừa xuất tải lên lại → mọi dòng Khớp, không tạo gì", async () => {
  const recs = [
    sheet03Record(source()),
    sheet03Record(source({ code: "INV-2026-002", received: 20_000_000, collectedDate: "2026-12-01", bankMatched: true, revenueRecognitionDate: null })),
    sheet03Record(source({ code: "INV-2026-003", contractCode: null, projectCode: null, servicePeriod: "01/11–30/11/2026", paymentMethod: null, dataSource: null, docUrl: "https://x.vn/a", invoiceNo: null })),
  ];
  const buf = await exportWorkbook([{ name: SHEET03_NAME, columns: sheet03ExportColumns(), rows: recs.map(sheet03ExportRow) }]);
  const located = locateSheet03(readXlsx(Buffer.from(buf)));
  assert.ok(located.ok);
  assert.equal(located.rows.length, 3);
  const plan = planSheet03Import(located.rows, lookups({ invoices: new Map(recs.map((r) => [codeKey(String(r.Invoice_ID)), r])) }));
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.diffs, r.issues]),
    recs.map(() => ["MATCH", [], []]),
  );
  assert.equal(plan.creates.length, 0);
});

test("AC4: Invoice_ID mới + mã hợp lệ → Mới, kế hoạch tạo (Đã thu 0 → không lệch tự tính)", () => {
  const rec = sheet03Record(source({ code: "INV-2026-050", dataSource: DATA_SOURCE_EXCEL }));
  const plan = planSheet03Import([fileRow(5, rec)], lookups());
  assert.equal(plan.rows[0].label, "NEW");
  assert.deepEqual(plan.rows[0].diffs, []);
  assert.equal(plan.creates.length, 1);
  const c = plan.creates[0];
  assert.equal(c.code, "INV-2026-050");
  assert.equal(c.customerId, "cus6");
  assert.equal(c.contractId, "con1");
  assert.equal(c.projectId, "prj1");
  assert.equal(c.amountExVat, 80_000_000);
  assert.equal(c.vatRate, 8);
  assert.equal(c.issueDate, "2026-11-05");
  assert.equal(c.revenueRecognitionDate, "2026-11-30");
  assert.equal(c.servicePeriod, "2026-11");
  assert.equal(c.paymentMethod, "TRANSFER");
  assert.equal(invoiceSeqOf(c.code), 50);
});

test("dòng Mới có Collected Amount mà thiếu Collected Date → Cảnh báo (OGS-439), vẫn tạo hóa đơn, không tạo lần thu, báo lệch", () => {
  const rec = sheet03Record(source({ code: "INV-2026-051" }));
  const plan = planSheet03Import([fileRow(5, rec, { "Collected Amount": "5.000.000 ₫" })], lookups());
  assert.equal(plan.rows[0].label, "WARN");
  assert.deepEqual(plan.rows[0].warnings.map((w) => w.code), ["collectedNoDate"]);
  assert.deepEqual(plan.rows[0].diffs, [{ col: "Collected Amount", file: "5.000.000 ₫", os: "0 ₫" }]);
  assert.equal(plan.counts.newWithDiff, 1);
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.collections.length, 0);
});

test("AC5: sửa Invoice Total của hóa đơn đã có → Lệch (cột, số file, số OS), không tạo / sửa", () => {
  const rec = sheet03Record(source());
  const plan = planSheet03Import([fileRow(5, rec, { "Invoice Total (gồm VAT)": "90.000.000" })], lookups({ invoices: new Map([["INV-2026-001", rec]]) }));
  const row = plan.rows[0];
  assert.equal(row.label, "DIFF");
  assert.deepEqual(row.diffs[0], { col: "Invoice Total (gồm VAT)", file: "90.000.000 ₫", os: "86.400.000 ₫" });
  assert.equal(plan.creates.length, 0);
});

test("lệch ≤ 1 ₫ do làm tròn → Khớp; Account_Code trong file không đối chiếu", () => {
  const rec = sheet03Record(source());
  const plan = planSheet03Import(
    [fileRow(5, rec, { "Revenue Amount (chưa VAT, auto)": "80.000.001", "Account_Code (auto)": "5113" })],
    lookups({ invoices: new Map([["INV-2026-001", rec]]) }),
  );
  assert.equal(plan.rows[0].label, "MATCH");
});

test("AC6: Customer_ID không có / ngày sai → Lỗi kèm lý do, không tạo", () => {
  const rec = sheet03Record(source({ code: "INV-2026-060" }));
  const plan = planSheet03Import(
    [fileRow(5, rec, { Customer_ID: "CUS999" }), fileRow(6, { ...rec, Invoice_ID: "INV-2026-061" }, { "Invoice Date": "32/13/2026" })],
    lookups(),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.issues.map((i) => i.code)]),
    [
      ["ERROR", ["customerNotFound"]],
      ["ERROR", ["badDate"]],
    ],
  );
  assert.equal(plan.creates.length, 0);
});

test("Invoice_ID trùng trong file → Lỗi cả 2 dòng; thiếu Invoice_ID → Lỗi; kỳ đã chốt → Lỗi", () => {
  const rec = sheet03Record(source({ code: "INV-2026-070" }));
  const plan = planSheet03Import(
    [fileRow(5, rec), fileRow(6, rec), fileRow(7, rec, { Invoice_ID: "" }), fileRow(8, { ...rec, Invoice_ID: "INV-2026-071" })],
    lookups({ lockedMonths: new Set(["2026-11"]) }),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.issues.map((i) => i.code)]),
    [
      ["ERROR", ["duplicateInFile"]],
      ["ERROR", ["duplicateInFile"]],
      ["ERROR", ["missingInvoiceId"]],
      ["ERROR", ["periodLocked"]],
    ],
  );
  assert.equal(plan.counts.ERROR, 4);
});

test("dòng Mới thiếu Revenue Type / Invoice Total / Service Period sai dạng → Lỗi", () => {
  const rec = sheet03Record(source({ code: "INV-2026-080" }));
  const plan = planSheet03Import([fileRow(5, rec, { "Revenue Type": "", "Invoice Total (gồm VAT)": "", "Service Period (YYYY-MM)": "tháng 11" })], lookups());
  assert.deepEqual(plan.rows[0].issues.map((i) => i.code).sort(), ["revenueTypeMissing", "servicePeriodFormat", "totalMissing"]);
});

test("đọc lại file xlsx có tiêu đề hàng 4 (sheet Anna) bằng bộ đọc của công cụ nhập", () => {
  const rec = sheet03Record(source({ code: "INV-2026-090" }));
  const buf = writeXlsx(new Map([[SHEET03_NAME, [["03 Revenue & Invoice"], [""], [""], [...SHEET03_COLUMNS], SHEET03_COLUMNS.map((c) => formatSheet03(c, rec[c]))]]]));
  const located = locateSheet03(readXlsx(buf));
  assert.ok(located.ok);
  assert.equal(located.rows[0].cells["VAT %"], "8.0%");
  assert.equal(planSheet03Import(located.rows, lookups()).rows[0].label, "NEW");
});

// ---------- OGS-412: Thu nhập tài chính không bắt Customer_ID; Contract_ID chưa có trên OS chỉ Cảnh báo ----------

test("OGS-412 AC1: Thu nhập tài chính, Customer_ID trống hoặc CUS000 → Cảnh báo, tạo hóa đơn không gắn khách", () => {
  const rec = sheet03Record(
    source({ code: "INV-2026-101", revenueType: "FINANCIAL_INCOME", contractCode: null, customerCode: null, customerOnlyName: null, projectCode: null, vatRate: 0, gross: 1_250_000 }),
  );
  const plan = planSheet03Import(
    [
      fileRow(5, rec, { Customer_ID: "" }),
      fileRow(6, { ...rec, Invoice_ID: "INV-2026-102" }, { Customer_ID: "CUS000" }),
      // Revenue Type gõ thừa khoảng trắng / khác hoa thường vẫn nhận (G5).
      fileRow(7, { ...rec, Invoice_ID: "INV-2026-103" }, { Customer_ID: "", "Revenue Type": "  thu NHẬP   tài chính " }),
    ],
    lookups(),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.issues.map((i) => i.code), r.warnings.map((w) => w.code)]),
    [
      ["WARN", [], ["customerBlankFinancial"]],
      ["WARN", [], ["customerNotFoundFinancial"]],
      ["WARN", [], ["customerBlankFinancial"]],
    ],
  );
  assert.equal(plan.rows[1].warnings[0].value, "CUS000");
  assert.deepEqual(plan.rows[0].diffs, []);
  assert.equal(plan.creates.length, 3);
  for (const c of plan.creates) {
    assert.equal(c.customerId, null);
    assert.equal(c.revenueType, "FINANCIAL_INCOME");
    assert.equal(c.contractId, null);
    assert.equal(c.sourceContractCode, null);
  }
  assert.equal(plan.counts.WARN, 3);
  assert.equal(plan.counts.NEW, 0);
  assert.equal(plan.counts.ERROR, 0);
});

test("OGS-412 AC2: Contract_ID CON002–CON005 chưa có trên OS → Cảnh báo, vẫn tạo, giữ mã gốc; 27 cột hiện mã gốc", () => {
  const rec = sheet03Record(source({ code: "INV-2026-110", contractCode: "CON002" }));
  const plan = planSheet03Import(
    ["CON002", "CON003", "CON004", "CON005"].map((con, i) => fileRow(5 + i, { ...rec, Invoice_ID: `INV-2026-11${i}` }, { Contract_ID: con })),
    lookups(),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.issues.length, r.warnings.map((w) => `${w.code}:${w.value}`)]),
    [
      ["WARN", 0, ["contractNotLinked:CON002"]],
      ["WARN", 0, ["contractNotLinked:CON003"]],
      ["WARN", 0, ["contractNotLinked:CON004"]],
      ["WARN", 0, ["contractNotLinked:CON005"]],
    ],
  );
  assert.equal(plan.creates.length, 4);
  const c = plan.creates[0];
  assert.equal(c.contractId, null);
  assert.equal(c.sourceContractCode, "CON002");
  assert.equal(c.customerId, "cus6");
  assert.equal(c.projectId, "prj1");
  // Không có hợp đồng → VAT % lấy từ file (8%), không lệch số tự tính.
  assert.equal(c.vatRate, 8);
  assert.deepEqual(plan.rows[0].diffs, []);
  // Drawer / Xuất Excel: hóa đơn chưa gắn hợp đồng → ô Contract_ID = mã gốc; đã gắn → mã hợp đồng.
  assert.equal(sheet03Record(source({ contractCode: null, sourceContractCode: "CON002" })).Contract_ID, "CON002");
  assert.equal(sheet03Record(source({ contractCode: "CON001", sourceContractCode: null })).Contract_ID, "CON001");
  assert.equal(sheet03Record(source({ contractCode: null })).Contract_ID, null);
});

test("OGS-412: Contract_ID gốc dài quá 60 ký tự → Lỗi (không lưu được mã gốc)", () => {
  const rec = sheet03Record(source({ code: "INV-2026-120" }));
  const plan = planSheet03Import([fileRow(5, rec, { Contract_ID: "C".repeat(61) })], lookups());
  assert.equal(plan.rows[0].label, "ERROR");
  assert.deepEqual(plan.rows[0].issues.map((i) => [i.code, i.col]), [["textTooLong", "Contract_ID"]]);
  assert.equal(plan.creates.length, 0);
});

test("OGS-412 AC3: Dịch vụ thiếu / sai Customer_ID vẫn Lỗi; mã khách trùng nhiều khách vẫn Lỗi kể cả Thu nhập tài chính", () => {
  const rec = sheet03Record(source({ code: "INV-2026-130" }));
  const fin = sheet03Record(source({ code: "INV-2026-133", revenueType: "FINANCIAL_INCOME" }));
  const plan = planSheet03Import(
    [
      fileRow(5, rec, { Customer_ID: "" }),
      fileRow(6, { ...rec, Invoice_ID: "INV-2026-131" }, { Customer_ID: "CUS000" }),
      fileRow(7, { ...rec, Invoice_ID: "INV-2026-132" }, { Customer_ID: "CUS001" }),
      fileRow(8, fin, { Customer_ID: "CUS001" }),
    ],
    lookups({
      customers: new Map([
        ["CUS006", [{ id: "cus6", name: "Adiva" }]],
        [
          "CUS001",
          [
            { id: "a", name: "A" },
            { id: "b", name: "B" },
          ],
        ],
      ]),
    }),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.issues.map((i) => i.code)]),
    [
      ["ERROR", ["customerMissing"]],
      ["ERROR", ["customerNotFound"]],
      ["ERROR", ["customerAmbiguous"]],
      ["ERROR", ["customerAmbiguous"]],
    ],
  );
  assert.equal(plan.creates.length, 0);
});

test("OGS-412 AC4: Invoice_ID đã có + Contract_ID chưa có trên OS → vẫn Khớp / Lệch, kèm cảnh báo, không tạo", () => {
  const rec = sheet03Record(source({ code: "INV-2026-140", contractCode: null }));
  const recDiff = sheet03Record(source({ code: "INV-2026-141", contractCode: null }));
  const plan = planSheet03Import(
    [fileRow(5, rec, { Contract_ID: "CON003" }), fileRow(6, recDiff, { Contract_ID: "CON003", "Invoice Total (gồm VAT)": "90.000.000" })],
    lookups({
      invoices: new Map([
        ["INV-2026-140", rec],
        ["INV-2026-141", recDiff],
      ]),
    }),
  );
  const [a, b] = plan.rows;
  assert.deepEqual(a.warnings.map((w) => w.code), ["contractNotFound"]);
  assert.deepEqual(b.warnings.map((w) => w.code), ["contractNotFound"]);
  assert.equal(a.issues.length + b.issues.length, 0);
  // Contract_ID trong file khác OS (trống) → Lệch như mọi cột khác; thêm Invoice Total lệch.
  assert.equal(a.label, "DIFF");
  assert.deepEqual(a.diffs.map((d) => d.col), ["Contract_ID"]);
  assert.equal(b.label, "DIFF");
  assert.deepEqual(b.diffs.map((d) => d.col).sort(), ["Contract_ID", "Invoice Total (gồm VAT)"].sort());
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.counts.existingWithWarning, 2);
  assert.equal(plan.counts.WARN, 0);
});

test("OGS-412: Thu nhập tài chính có mã khách hợp lệ → Mới, gắn khách như cũ", () => {
  const rec = sheet03Record(source({ code: "INV-2026-150", revenueType: "FINANCIAL_INCOME" }));
  const plan = planSheet03Import([fileRow(5, rec)], lookups());
  assert.equal(plan.rows[0].label, "NEW");
  assert.deepEqual(plan.rows[0].warnings, []);
  assert.equal(plan.creates[0].customerId, "cus6");
  assert.equal(plan.creates[0].sourceContractCode, null);
});

test("OGS-432 AC8: Revenue Type theo chữ đầu — bản xem trước giữ chữ gốc cạnh loại Ogs OS nhận; chữ khác → Lỗi", () => {
  const rec = sheet03Record(source({ code: "INV-2026-060", dataSource: DATA_SOURCE_EXCEL }));
  const plan = planSheet03Import(
    [
      fileRow(5, { ...rec, Invoice_ID: "INV-2026-060" }, { "Revenue Type": "Dịch vụ Tháng 12-fixed fee" }),
      fileRow(6, { ...rec, Invoice_ID: "INV-2026-061" }, { "Revenue Type": "Deposit tháng 1" }),
      fileRow(7, { ...rec, Invoice_ID: "INV-2027-044" }, { "Revenue Type": "Stragetic Plan" }),
    ],
    lookups(),
  );
  assert.deepEqual(
    plan.rows.map((r) => [r.line, r.revenueTypeRaw, r.revenueType, r.label]),
    [
      [5, "Dịch vụ Tháng 12-fixed fee", "REVENUE", "NEW"],
      [6, "Deposit tháng 1", "DEPOSIT", "NEW"],
      [7, "Stragetic Plan", null, "ERROR"],
    ],
  );
  assert.equal(plan.rows[2].issues[0].code, "revenueTypeUnknown");
  assert.deepEqual(
    plan.creates.map((c) => c.revenueType),
    ["REVENUE", "DEPOSIT"],
  );
});

// ---------- OGS-439 ----------

function info(over: Partial<ExistingInvoiceInfo> = {}): ExistingInvoiceInfo {
  return { id: "inv1", vatRate: 8, issueDate: "2026-11-05", revenueType: "REVENUE", collectionRoute: "DIRECT", legCount: 0, legTotal: 0, matchedBanks: [], ...over };
}
const bank = (over: Partial<FreeBankTxn> = {}): FreeBankTxn => ({ id: "b192", code: "BNK-2026-0192", date: "2026-12-24", amount: 86_400_000, matchedDocs: [], ...over });

test("OGS-439 AC2: Due Date sớm hơn Invoice Date → Cảnh báo, vẫn tạo, giữ nguyên 2 ngày như file", () => {
  const rec = sheet03Record(source({ code: "INV-2026-002", issueDate: "2026-11-05", dueDate: "2026-11-01" }));
  const plan = planSheet03Import([fileRow(5, rec)], lookups());
  assert.equal(plan.rows[0].label, "WARN");
  assert.deepEqual(plan.rows[0].issues, []);
  assert.deepEqual(plan.rows[0].warnings, [{ code: "dueBeforeIssue", col: "Due Date" }]);
  assert.equal(plan.creates.length, 1);
  assert.equal(plan.creates[0].issueDate, "2026-11-05");
  assert.equal(plan.creates[0].dueDate, "2026-11-01");
});

test("OGS-439 AC3: mã khách trùng — đúng 1 khách ở space Clients thì chọn khách đó (khách thử Abc bị bỏ qua); không thì vẫn Lỗi trùng", () => {
  assert.equal(pickCustomer([{ id: "abc", inClients: false }, { id: "couple", inClients: true }])?.id, "couple");
  assert.equal(pickCustomer([{ id: "a", inClients: true }, { id: "b", inClients: true }]), null);
  assert.equal(pickCustomer<{ id: string; inClients?: boolean }>([{ id: "a" }, { id: "b" }]), null);
  assert.equal(pickCustomer([{ id: "only", inClients: false }])?.id, "only");
  const rec = sheet03Record(source({ code: "INV-2026-010", customerCode: "CUS001", customerOnlyName: "Couple TX" }));
  const cus001 = [
    { id: "s105k7giumnohmn3c8530wf4", name: "Abc", inClients: false },
    { id: "couple", name: "Couple TX", inClients: true },
  ];
  const plan = planSheet03Import([fileRow(5, rec)], lookups({ customers: new Map([["CUS001", cus001]]) }));
  assert.equal(plan.rows[0].label, "NEW");
  assert.equal(plan.creates[0].customerId, "couple");
  const both = planSheet03Import([fileRow(5, rec)], lookups({ customers: new Map([["CUS001", cus001.map((c) => ({ ...c, inClients: true }))]]) }));
  assert.deepEqual(both.rows[0].issues.map((i) => i.code), ["customerAmbiguous"]);
});

test("OGS-439 AC7: hóa đơn Mới ghi đã thu đủ + giao dịch NH cùng số tiền, cùng ngày → tạo lần thu nối giao dịch, số tự tính ra Đã thu đủ", () => {
  const rec = sheet03Record(source({ code: "INV-2026-090", received: 86_400_000, collectedDate: "2026-12-24", bankMatched: true, daysOverdue: 0 }));
  const plan = planSheet03Import([fileRow(5, rec)], lookups({ freeBanks: [bank(), bank({ id: "other", code: "BNK-2026-0193", amount: 1_000 })] }));
  const row = plan.rows[0];
  assert.equal(row.label, "NEW");
  assert.deepEqual(row.diffs, []);
  assert.equal(rec["Payment Status (auto)"], SHEET03_STATUS.PAID);
  assert.deepEqual(plan.collections, [
    { line: 5, invoiceCode: "INV-2026-090", invoiceId: null, route: "CLIENT_OGS", amount: 86_400_000, date: "2026-12-24", bankTransactionId: "b192", bankCode: "BNK-2026-0192" },
  ]);
  assert.deepEqual(row.collection, { amount: 86_400_000, date: "2026-12-24", bankCode: "BNK-2026-0192" });
  assert.equal(plan.counts.collections, 1);
  assert.equal(IMPORT_COLLECTION_NOTE, "Nhập Excel sheet 03");
});

test("OGS-439 AC7: hóa đơn đã có (Đã thu 0) + dòng khớp sheet 06 đã có → tạo lần thu nối giao dịch của dòng khớp; hợp đồng qua đối tác → Đối tác → OGS", () => {
  const os = sheet03Record(source({ code: "INV-2026-042" }));
  const plan = planSheet03Import([fileRow(5, os, { "Collected Amount": "86.400.000", "Collected Date": "24/12/2026" })], {
    ...lookups({ invoices: new Map([["INV-2026-042", os]]) }),
    existing: new Map([["INV-2026-042", info({ id: "inv42", collectionRoute: "PARTNER", matchedBanks: [{ id: "bm", code: "BNK-2026-0150", free: 86_400_000 }] })]]),
    freeBanks: [bank()],
  });
  assert.equal(plan.rows[0].label, "DIFF");
  assert.deepEqual(plan.rows[0].warnings, []);
  assert.deepEqual(
    plan.collections.map((c) => [c.invoiceId, c.route, c.bankCode]),
    [["inv42", "PARTNER_OGS", "BNK-2026-0150"]],
  );
  assert.equal(plan.creates.length, 0);
});

test("OGS-439 AC8 + G3: hóa đơn đã có lần thu → không tạo thêm; tổng lệch file → cảnh báo", () => {
  const os = sheet03Record(source({ code: "INV-2026-043", received: 86_400_000, collectedDate: "2026-12-24", bankMatched: true, daysOverdue: 0 }));
  const lk = (legTotal: number) => ({ ...lookups({ invoices: new Map([["INV-2026-043", os]]) }), existing: new Map([["INV-2026-043", info({ legCount: 1, legTotal })]]), freeBanks: [bank()] });
  const same = planSheet03Import([fileRow(5, os)], lk(86_400_000));
  assert.equal(same.rows[0].label, "MATCH");
  assert.equal(same.collections.length, 0);
  assert.deepEqual(same.rows[0].warnings, []);
  const diff = planSheet03Import([fileRow(5, os)], lk(50_000_000));
  assert.equal(diff.collections.length, 0);
  assert.deepEqual(diff.rows[0].warnings, [{ code: "collectionTotalDiff", col: "Collected Amount", amounts: [50_000_000, 86_400_000] }]);
});

test("OGS-439 AC10: không tìm được giao dịch NH (không có / khác số tiền / khác ngày / đã khớp chứng từ khác) → vẫn tạo lần thu, cảnh báo chưa nối", () => {
  const rec = sheet03Record(source({ code: "INV-2026-091", received: 86_400_000, collectedDate: "2026-12-24", bankMatched: true, daysOverdue: 0 }));
  for (const freeBanks of [[], [bank({ amount: 86_000_000 })], [bank({ date: "2026-12-25" })], [bank({ matchedDocs: ["EXP-2026-0001"] })], [bank(), bank({ id: "b2", code: "BNK-2" })]]) {
    const plan = planSheet03Import([fileRow(5, rec)], lookups({ freeBanks }));
    assert.equal(plan.rows[0].label, "WARN");
    assert.deepEqual(plan.rows[0].warnings.map((w) => w.code), ["collectionNotLinked"]);
    assert.equal(plan.collections.length, 1);
    assert.equal(plan.collections[0].bankTransactionId, null);
    // Chưa nối → chưa tính Đã thu (luật D9) → Collected Amount lệch vẫn báo.
    assert.ok(plan.rows[0].diffs.some((d) => d.col === "Collected Amount"));
  }
  // Giao dịch đã khớp đúng hóa đơn này ở sheet 06 → vẫn dùng được.
  assert.deepEqual(bankCandidate("INV-2026-091", undefined, 86_400_000, "2026-12-24", [bank({ matchedDocs: ["INV-2026-091"] })]), { id: "b192", code: "BNK-2026-0192" });
  // Dòng khớp có sẵn nhưng giao dịch đã nối hết tiền → sang cách 2.
  assert.deepEqual(bankCandidate("X", { matchedBanks: [{ id: "bm", code: "BM", free: 0 }] }, 86_400_000, "2026-12-24", [bank()]), { id: "b192", code: "BNK-2026-0192" });
  assert.equal(bankCandidate("X", { matchedBanks: [{ id: "a", code: "A", free: 9e9 }, { id: "b", code: "B", free: 9e9 }] }, 1, "2026-12-24", [bank()]), null);
});

test("OGS-439: 2 dòng cùng nhắm 1 giao dịch NH → không nối dòng nào (tránh nối nhầm)", () => {
  const a = sheet03Record(source({ code: "INV-2026-092", received: 86_400_000, collectedDate: "2026-12-24", bankMatched: true, daysOverdue: 0 }));
  const b = { ...a, Invoice_ID: "INV-2026-093" };
  const plan = planSheet03Import([fileRow(5, a), fileRow(6, b)], lookups({ freeBanks: [bank()] }));
  assert.deepEqual(
    plan.collections.map((c) => c.bankTransactionId),
    [null, null],
  );
});

test("OGS-439: thiếu Collected Date → không tạo lần thu; kỳ ngày thu đã chốt → không tạo; thu vượt số hóa đơn → vẫn tạo + cảnh báo; cọc → cảnh báo tách riêng", () => {
  const rec = sheet03Record(source({ code: "INV-2026-094" }));
  const noDate = planSheet03Import([fileRow(5, rec, { "Collected Amount": "1.000.000" })], lookups());
  assert.deepEqual(noDate.rows[0].warnings.map((w) => w.code), ["collectedNoDate"]);
  assert.equal(noDate.collections.length, 0);
  const locked = planSheet03Import([fileRow(5, rec, { "Collected Amount": "1.000.000", "Collected Date": "05/01/2026" })], lookups({ lockedMonths: new Set(["2026-01"]) }));
  assert.deepEqual(locked.rows[0].warnings, [{ code: "collectionPeriodLocked", col: "Collected Date", value: "2026-01" }]);
  assert.equal(locked.collections.length, 0);
  const over = planSheet03Import([fileRow(5, rec, { "Collected Amount": "90.000.000", "Collected Date": "24/12/2026" })], lookups());
  assert.deepEqual(over.rows[0].warnings.map((w) => w.code), ["collectionNotLinked", "collectionOverGross"]);
  assert.deepEqual(over.rows[0].warnings[1].amounts, [86_400_000, 90_000_000]);
  assert.equal(over.collections[0].amount, 90_000_000);
  const dep = sheet03Record(source({ code: "INV-2026-095", revenueType: "DEPOSIT" }));
  const held = planSheet03Import([fileRow(5, dep, { "Collected Amount": "86.400.000", "Collected Date": "24/12/2026" })], lookups({ freeBanks: [bank()] }));
  assert.deepEqual(held.rows[0].warnings.map((w) => w.code), ["collectionHeld"]);
  assert.equal(held.collections.length, 1);
  assert.deepEqual([...HELD_IMPORT_TYPES].sort(), [...HELD_REVENUE_TYPES].sort());
});

test("OGS-439 AC11: hóa đơn đã có, Invoice Total file đổi → cảnh báo cũ → mới, cập nhật khi kỳ chưa khóa; kỳ khóa → chỉ cảnh báo", () => {
  const os = sheet03Record(source({ code: "INV-2026-042", gross: 104_024_386 }));
  const row = fileRow(5, os, { "Invoice Total (gồm VAT)": "104.512.757" });
  const lk = (locked: string[]) => ({ ...lookups({ invoices: new Map([["INV-2026-042", os]]), lockedMonths: new Set(locked) }), existing: new Map([["INV-2026-042", info({ id: "inv42" })]]) });
  const open = planSheet03Import([row], lk([]));
  assert.deepEqual(open.rows[0].warnings, [{ code: "amountChanged", col: "Invoice Total (gồm VAT)", amounts: [104_024_386, 104_512_757] }]);
  assert.equal(open.updates.length, 1);
  const u = open.updates[0];
  assert.deepEqual([u.invoiceId, u.oldGross, u.newGross, u.issueDate], ["inv42", 104_024_386, 104_512_757, "2026-11-05"]);
  assert.equal(Math.round((u.amountExVat * 108) / 100), 104_512_757);
  assert.deepEqual(open.rows[0].amountUpdate, { oldGross: 104_024_386, newGross: 104_512_757 });
  assert.equal(open.counts.updates, 1);
  const locked = planSheet03Import([row], lk(["2026-11"]));
  assert.deepEqual(locked.rows[0].warnings, [{ code: "amountChangedLocked", col: "Invoice Total (gồm VAT)", value: "2026-11", amounts: [104_024_386, 104_512_757] }]);
  assert.equal(locked.updates.length, 0);
  // Lệch ≤ 1 ₫ → không cập nhật.
  assert.equal(planSheet03Import([fileRow(5, os, { "Invoice Total (gồm VAT)": "104.024.387" })], lk([])).updates.length, 0);
});

test("OGS-439: chữ ký kế hoạch đổi khi lần thu / số tiền cập nhật đổi (xác nhận phải đúng bản xem trước)", () => {
  const rec = sheet03Record(source({ code: "INV-2026-096", received: 86_400_000, collectedDate: "2026-12-24", bankMatched: true, daysOverdue: 0 }));
  const a = planSheet03Import([fileRow(5, rec)], lookups({ freeBanks: [bank()] }));
  const b = planSheet03Import([fileRow(5, rec)], lookups());
  assert.notEqual(importSignature(a), importSignature(b));
  assert.equal(importSignature(a), importSignature(planSheet03Import([fileRow(5, rec)], lookups({ freeBanks: [bank()] }))));
});

// ---------- OGS-446: Project_ID chưa có trên OS chỉ Cảnh báo khi khách tìm được; Loại thu lệch không ghi đè ----------

test("OGS-446 AC6: INV-2026-050 — Project_ID PRJ016 + Contract_ID CON022 chưa có, Customer_ID có → Cảnh báo, tạo không gắn dự án, giữ mã gốc", () => {
  const rec = sheet03Record(source({ code: "INV-2026-050", contractCode: "CON022", projectCode: "PRJ016", gross: 59_875_200, revenueRecognitionDate: "2026-12-24", issueDate: "2026-12-24", dueDate: "2027-01-24", servicePeriod: "2026-12" }));
  const plan = planSheet03Import([fileRow(5, rec)], lookups());
  assert.deepEqual(
    plan.rows.map((r) => [r.label, r.issues.map((i) => i.code), r.warnings.map((w) => `${w.code}:${w.value}`)]),
    [["WARN", [], ["contractNotLinked:CON022", "projectNotLinked:PRJ016"]]],
  );
  assert.equal(plan.creates.length, 1);
  const c = plan.creates[0];
  assert.equal(c.projectId, null);
  assert.equal(c.sourceProjectCode, "PRJ016");
  assert.equal(c.customerId, "cus6");
  assert.equal(c.amountExVat, 55_440_000);
  // 27 cột OS sẽ tính hiện lại mã gốc → không báo lệch Project_ID.
  assert.ok(!plan.rows[0].diffs.some((d) => d.col === "Project_ID"));
  assert.equal(sheet03Record(source({ projectCode: null, sourceProjectCode: "PRJ016" })).Project_ID, "PRJ016");
});

test("OGS-446 AC7: sau khi đổi PRJ021 → PRJ016 trên OS, nhập lại thì INV-2026-050 gắn đúng dự án đó (không cảnh báo dự án)", () => {
  const rec = sheet03Record(source({ code: "INV-2026-050", contractCode: "CON022", projectCode: "PRJ016" }));
  const plan = planSheet03Import([fileRow(5, rec)], lookups({ projects: new Map([["PRJ016", [{ id: "xcvptvb0jwnlbrkrzz3p3y6g", code: "PRJ016" }]]]) }));
  assert.deepEqual(plan.rows[0].warnings.map((w) => w.code), ["contractNotLinked"]);
  assert.equal(plan.creates[0].projectId, "xcvptvb0jwnlbrkrzz3p3y6g");
  assert.equal(plan.creates[0].sourceProjectCode, null);
});

test("OGS-446: Project_ID và Customer_ID đều không tìm thấy → vẫn Lỗi; hóa đơn đã có mà Project_ID chưa có → Cảnh báo chỉ đối chiếu", () => {
  const rec = sheet03Record(source({ code: "INV-2026-051", projectCode: "PRJ099" }));
  const both = planSheet03Import([fileRow(5, rec, { Customer_ID: "CUS999" })], lookups());
  assert.deepEqual(both.rows[0].issues.map((i) => i.code), ["customerNotFound", "projectNotFound"]);
  assert.equal(both.creates.length, 0);
  const osRec = sheet03Record(source({ code: "INV-2026-052" }));
  const existing = planSheet03Import([fileRow(5, osRec, { Project_ID: "PRJ099" })], lookups({ invoices: new Map([["INV-2026-052", osRec]]) }));
  assert.equal(existing.rows[0].label, "DIFF");
  assert.deepEqual(existing.rows[0].warnings.map((w) => `${w.code}:${w.value}`), ["projectNotFoundExisting:PRJ099"]);
  assert.equal(existing.creates.length, 0);
});

test("OGS-446 (G3): hóa đơn đã có, Loại thu trên OS (Đặt cọc) khác file (Dịch vụ) → Cảnh báo, KHÔNG ghi đè Loại thu", () => {
  const osRec = sheet03Record(source({ code: "INV-2026-041", revenueType: "DEPOSIT" }));
  const plan = planSheet03Import([fileRow(5, { ...osRec, "Revenue Type": "Dịch vụ" })], lookups({ invoices: new Map([["INV-2026-041", osRec]]) }));
  const row = plan.rows[0];
  assert.equal(row.label, "DIFF");
  assert.deepEqual(row.warnings.map((w) => `${w.code}:${w.value}`), ["revenueTypeKept:Đặt cọc → Dịch vụ"]);
  assert.deepEqual(row.diffs.map((d) => d.col), ["Revenue Type"]);
  assert.equal(plan.creates.length, 0);
  assert.equal(plan.updates.length, 0);
});
