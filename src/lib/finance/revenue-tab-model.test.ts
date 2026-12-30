import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allocationLines,
  bankMatchMatches,
  buildDrawerHistory,
  contractListDate,
  csvFileName,
  isHeldMoney,
  parseBankMatch,
  recognitionDateOf,
  REVENUE_STATUS_VALUES,
  REVENUE_TABLE_COLUMNS,
  revenueKpis,
  revenueSearchMatches,
  revenueStatusCode,
  revenueStatusMatches,
  sheetToCsv,
  type RevenueKpiRow,
} from "./revenue-tab-model";

// OGS-402 — tab Doanh thu & Hóa đơn V4: 12 cột, kỳ theo ngày ghi nhận, trạng thái sheet 03, Khớp NH, KPI tách cọc / thu hộ, CSV.

test("AC1: bảng đúng 12 cột, đúng thứ tự, Mã INV cuối", () => {
  assert.deepEqual(
    [...REVENUE_TABLE_COLUMNS],
    ["client", "project", "installment", "revenueType", "exVat", "vat", "gross", "received", "outstanding", "due", "status", "code"],
  );
  assert.equal(REVENUE_TABLE_COLUMNS.length, 12);
  assert.equal(REVENUE_TABLE_COLUMNS.at(-1), "code");
});

test("G1: kỳ theo ngày ghi nhận, thiếu thì ngày hóa đơn", () => {
  assert.equal(recognitionDateOf({ revenueRecognitionDate: "2026-11-30", issueDate: "2026-12-02" }), "2026-11-30");
  assert.equal(recognitionDateOf({ revenueRecognitionDate: null, issueDate: "2026-12-02" }), "2026-12-02");
  assert.equal(recognitionDateOf({ revenueRecognitionDate: null, issueDate: null }), null);
});

test("G3: trạng thái = Payment Status sheet 03 (thu một phần đứng trước quá hạn); lọc khớp đúng cột Status", () => {
  assert.equal(revenueStatusCode({ outstanding: 0, received: 100, daysOverdue: 0 }), "PAID");
  assert.equal(revenueStatusCode({ outstanding: -5, received: 105, daysOverdue: 0 }), "PAID");
  assert.equal(revenueStatusCode({ outstanding: 50, received: 50, daysOverdue: 3 }), "PARTIAL");
  assert.equal(revenueStatusCode({ outstanding: 100, received: 0, daysOverdue: 3 }), "OVERDUE");
  assert.equal(revenueStatusCode({ outstanding: 100, received: 0, daysOverdue: 0 }), "UNPAID");
  assert.equal(revenueStatusMatches(null, { outstanding: 1, received: 0, daysOverdue: 0 }), true);
  assert.equal(revenueStatusMatches("OVERDUE", { outstanding: 50, received: 50, daysOverdue: 3 }), false);
  assert.equal(revenueStatusMatches("PARTIAL", { outstanding: 50, received: 50, daysOverdue: 3 }), true);
  assert.equal(revenueStatusMatches("LẠ", { outstanding: 50, received: 50, daysOverdue: 3 }), true);
  assert.deepEqual([...REVENUE_STATUS_VALUES], ["UNPAID", "PARTIAL", "PAID", "OVERDUE"]);
});

test("Lọc Khớp NH / Chưa khớp", () => {
  assert.equal(parseBankMatch("MATCHED"), "MATCHED");
  assert.equal(parseBankMatch("UNMATCHED"), "UNMATCHED");
  assert.equal(parseBankMatch("x"), null);
  assert.equal(parseBankMatch(undefined), null);
  assert.equal(bankMatchMatches(null, false), true);
  assert.equal(bankMatchMatches("MATCHED", true), true);
  assert.equal(bankMatchMatches("MATCHED", false), false);
  assert.equal(bankMatchMatches("UNMATCHED", false), true);
  assert.equal(bankMatchMatches("UNMATCHED", true), false);
});

test("Tìm kiếm không phân biệt dấu / hoa thường, theo tên, nội dung, mã", () => {
  const r = {
    code: "INV-2026-001",
    contractCode: "CON-2026-002",
    contractTitle: null,
    customerName: "CUS-01 · Công ty Nucare",
    customerCode: "CUS-01",
    projectCode: "PRJ-7",
    projectName: "UGC tháng 12",
    installment: "Đợt 1",
    servicePeriod: null,
    invoiceNo: "0001234",
    note: null,
  };
  assert.equal(revenueSearchMatches("", r), true);
  assert.equal(revenueSearchMatches("nucare", r), true);
  assert.equal(revenueSearchMatches("dot 1", r), true);
  assert.equal(revenueSearchMatches("inv-2026-001", r), true);
  assert.equal(revenueSearchMatches("prj-7", r), true);
  assert.equal(revenueSearchMatches("1234", r), true);
  assert.equal(revenueSearchMatches("adiva", r), false);
});

const row = (x: Partial<RevenueKpiRow>): RevenueKpiRow => ({
  revenueType: "REVENUE",
  amountExVat: 0,
  received: 0,
  outstanding: 0,
  revenueRecognitionDate: null,
  issueDate: null,
  ...x,
});
const DEC = { from: "2026-12-01", to: "2026-12-31" };

test("AC3: Đặt cọc / Thu hộ chỉ vào thẻ Cọc / thu hộ — không vào Doanh thu ghi nhận, Đã thu, Còn phải thu", () => {
  assert.equal(isHeldMoney("DEPOSIT"), true);
  assert.equal(isHeldMoney("COLLECTION_3388"), true);
  assert.equal(isHeldMoney("REVENUE"), false);
  const k = revenueKpis(
    [
      row({ amountExVat: 100, received: 50, outstanding: 60, revenueRecognitionDate: "2026-12-05" }),
      row({ revenueType: "DEPOSIT", amountExVat: 30, received: 33, outstanding: 0, issueDate: "2026-12-05" }),
      row({ revenueType: "COLLECTION_3388", amountExVat: 20, received: 10, outstanding: 12, issueDate: "2026-12-05" }),
    ],
    DEC,
  );
  assert.equal(k.recognized, 100);
  assert.equal(k.collected, 50);
  assert.equal(k.outstanding, 60);
  assert.deepEqual(k.held, { total: 43, deposit: 33, collection: 10, outstanding: 12 });
});

test("Doanh thu ghi nhận: chỉ Dịch vụ, trước VAT, ngày ghi nhận trong kỳ (thiếu thì ngày hóa đơn); hóa đơn không ngày không tính", () => {
  const k = revenueKpis(
    [
      row({ amountExVat: 100, revenueRecognitionDate: "2026-12-31", issueDate: "2026-11-15" }),
      // Ngày ghi nhận tháng 11 (ngày hóa đơn tháng 12) → không vào kỳ 12.
      row({ amountExVat: 7, revenueRecognitionDate: "2026-11-30", issueDate: "2026-12-01" }),
      row({ amountExVat: 40, issueDate: "2026-12-01" }),
      row({ amountExVat: 9 }),
      // Thu nhập khác / tài chính: không vào Doanh thu ghi nhận nhưng có vào Đã thu.
      row({ revenueType: "OTHER_INCOME", amountExVat: 5, received: 5, issueDate: "2026-12-01" }),
      row({ revenueType: "FINANCIAL_INCOME", amountExVat: 3, received: 3, outstanding: 1, issueDate: "2026-12-01" }),
    ],
    DEC,
  );
  assert.equal(k.recognized, 140);
  assert.equal(k.collected, 8);
  assert.equal(k.outstanding, 1);
});

test("AC2: hóa đơn thu 2 đợt — Đã thu tăng, Còn phải thu giảm đúng sau mỗi đợt; thu thừa không làm giảm nợ hóa đơn khác", () => {
  const inv = (received: number) => row({ amountExVat: 100, received, outstanding: 110 - received, issueDate: "2026-12-01" });
  assert.deepEqual([0, 60, 110].map((r) => revenueKpis([inv(r)], DEC)).map((k) => [k.collected, k.outstanding]), [
    [0, 110],
    [60, 50],
    [110, 0],
  ]);
  const k = revenueKpis([inv(120), inv(0)], DEC);
  assert.equal(k.outstanding, 110);
});

test("CSV: BOM, tiêu đề, số nguyên, ngày dd/mm/yyyy, VAT %, dấu phẩy / ngoặc kép, chặn công thức", () => {
  const csv = sheetToCsv({
    name: "03",
    columns: [
      { header: "Invoice_ID" },
      { header: "Invoice Date", kind: "date" },
      { header: "VAT %", kind: "ratio" },
      { header: "Total", kind: "vnd" },
      { header: "Ghi chú" },
    ],
    rows: [
      ["INV-1", "2026-12-24", 0.08, 1080000, 'A, "B"'],
      ["INV-2", null, null, 0, "=HYPERLINK(1)"],
    ],
  });
  assert.ok(csv.startsWith("\uFEFF"));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines[0], "Invoice_ID,Invoice Date,VAT %,Total,Ghi chú");
  assert.equal(lines[1], 'INV-1,24/12/2026,8.0%,1080000,"A, ""B"""');
  assert.equal(lines[2], "INV-2,,,0,'=HYPERLINK(1)");
  assert.equal(lines[3], "");
  assert.equal(csvFileName("OGS_FIN_BangDangXem_2026-12-01_2026-12-31.xlsx"), "OGS_FIN_BangDangXem_2026-12-01_2026-12-31.csv");
});

test("Ngày của dòng Hợp đồng: ngày ký → ngày bắt đầu → ngày tạo", () => {
  assert.equal(contractListDate({ signedDate: "2026-12-15", startDate: "2026-12-01", createdAt: "2026-11-01T03:00:00.000Z" }), "2026-12-15");
  assert.equal(contractListDate({ signedDate: null, startDate: "2026-12-01", createdAt: "2026-11-01T03:00:00.000Z" }), "2026-12-01");
  assert.equal(contractListDate({ signedDate: null, startDate: null, createdAt: "2026-11-01T03:00:00.000Z" }), "2026-11-01");
});

test("Phân bổ: 1 giao dịch NH trả nhiều hóa đơn → liệt kê đủ, đánh dấu hóa đơn đang xem; chưa có dòng khớp → theo chặng", () => {
  const byMatch = allocationLines(
    "i1",
    [
      { code: "MAT-1", docType: "INV", docCode: "INV-1", amount: 60, invoiceId: "i1" },
      { code: "MAT-2", docType: "INV", docCode: "INV-2", amount: 40, invoiceId: "i2" },
    ],
    [{ invoiceId: "i1", invoiceCode: "INV-1", amount: 60 }],
  );
  assert.deepEqual(byMatch.map((l) => [l.code, l.docCode, l.amount, l.current]), [
    ["MAT-1", "INV-1", 60, true],
    ["MAT-2", "INV-2", 40, false],
  ]);
  const byLeg = allocationLines("i2", [], [
    { invoiceId: "i1", invoiceCode: "INV-1", amount: 60 },
    { invoiceId: "i2", invoiceCode: "INV-2", amount: 40 },
  ]);
  assert.deepEqual(byLeg.map((l) => [l.code, l.docCode, l.current]), [
    [null, "INV-1", false],
    [null, "INV-2", true],
  ]);
});

test("Lịch sử drawer: mới nhất trước, có tạo / đợt thu / khớp NH; sửa gần nhất chỉ khi khác lúc tạo", () => {
  const h = buildDrawerHistory({
    createdAt: "2026-12-01T01:00:00.000Z",
    createdBy: "An",
    dataSource: "OS",
    updatedAt: "2026-12-01T01:00:20.000Z",
    legs: [
      { createdAt: "2026-12-05T01:00:00.000Z", createdBy: "Bình", amount: 60, bankCode: "BNK-1" },
      { createdAt: "2026-12-20T01:00:00.000Z", createdBy: "Bình", amount: 50, bankCode: null },
    ],
    matches: [{ createdAt: "2026-12-06T01:00:00.000Z", createdBy: null, amount: 60, code: "MAT-1" }],
  });
  assert.deepEqual(h.map((x) => [x.kind, x.amount]), [
    ["leg", 50],
    ["match", 60],
    ["leg", 60],
    ["created", null],
  ]);
  const edited = buildDrawerHistory({ createdAt: "2026-12-01T01:00:00.000Z", createdBy: null, dataSource: null, updatedAt: "2026-12-03T01:00:00.000Z", legs: [], matches: [] });
  assert.deepEqual(edited.map((x) => x.kind), ["updated", "created"]);
});
