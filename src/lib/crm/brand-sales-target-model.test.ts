// node:test — chạy: node --import tsx --test src/lib/crm/brand-sales-target-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { readXlsxFirstSheetCells } from "@/lib/import/table-reader";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import {
  MAX_SALES_AMOUNT,
  TARGET_SHEET_HEADER,
  buildSalesTable,
  changedActuals,
  cumulative,
  formatSalesPct,
  groupDigits,
  homeBrandNmvRows,
  looksLikeXlsx,
  monthPct,
  parseActualsInput,
  parseAmountCell,
  parseSalesYear,
  parseTargetSheet,
  salesTargetCan,
  salesYearsOf,
  targetIssueDto,
  targetIssueMessage,
  targetSnapshot,
  targetTemplateTable,
  type RawCell,
  type TargetIssue,
} from "./brand-sales-target-model";

// OGS-213 — Mục tiêu GMV / NMV của Nhãn: bộ kiểm file mục tiêu (AC1–AC3, mọi lỗi của AC2), cách tính % tháng / % lũy kế (AC4), luật quyền
// (AC6), dòng thẻ Trang chủ (AC7). Dữ liệu giả.

const GMV = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
const NMV = [100, 200, 0, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200];
const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
const header = () => [...TARGET_SHEET_HEADER] as RawCell[];
const row = (label: string, months: RawCell[], total: RawCell): RawCell[] => [label, ...months, total];
const goodSheet = (): RawCell[][] => [header(), row("Target GMV", GMV, sum(GMV)), row("Target NMV", NMV, sum(NMV))];

const codes = (r: ReturnType<typeof parseTargetSheet>) => (r.ok ? [] : r.issues.map((i) => i.code));
const issuesOf = (r: ReturnType<typeof parseTargetSheet>): TargetIssue[] => (r.ok ? assert.fail("phải có lỗi") : r.issues);

// ---------- Đọc file mục tiêu ----------

test("AC1: file đúng mẫu → 24 mục tiêu + 2 tổng năm; thứ tự dòng tuỳ ý, dòng trống bỏ qua", () => {
  const r = parseTargetSheet(goodSheet());
  assert.ok(r.ok);
  assert.deepEqual(r.targets.GMV, GMV);
  assert.deepEqual(r.targets.NMV, NMV);
  assert.deepEqual(r.targets.totals, { GMV: sum(GMV), NMV: sum(NMV) });
  assert.deepEqual(targetSnapshot(r.targets), { gmv: GMV, nmv: NMV, gmv_total: sum(GMV), nmv_total: sum(NMV) });

  const swapped = parseTargetSheet([header(), [], ["", "", null], row(" target nmv ", NMV, sum(NMV)), row("TARGET GMV", GMV, sum(GMV)), []]);
  assert.ok(swapped.ok, "đảo thứ tự, hoa thường, thừa khoảng trắng, dòng trống vẫn nhận");
  assert.deepEqual(swapped.targets.NMV, NMV);
});

test("ô số: nhận số Excel và chữ có dấu chấm / phẩy / khoảng trắng ngăn nghìn", () => {
  assert.deepEqual(parseAmountCell(1500000), { ok: true, value: 1500000 });
  assert.deepEqual(parseAmountCell("1.500.000"), { ok: true, value: 1500000 });
  assert.deepEqual(parseAmountCell("1,500,000"), { ok: true, value: 1500000 });
  assert.deepEqual(parseAmountCell("1 500 000"), { ok: true, value: 1500000 });
  assert.deepEqual(parseAmountCell("1\u00a0500\u00a0000"), { ok: true, value: 1500000 });
  assert.deepEqual(parseAmountCell(" 0 "), { ok: true, value: 0 });
  assert.deepEqual(parseAmountCell("1500"), { ok: true, value: 1500 });
  assert.deepEqual(parseAmountCell(""), { ok: false, code: "empty" });
  assert.deepEqual(parseAmountCell(null), { ok: false, code: "empty" });
  assert.deepEqual(parseAmountCell(-5), { ok: false, code: "negative" });
  assert.deepEqual(parseAmountCell("-1.000"), { ok: false, code: "negative" });
  assert.deepEqual(parseAmountCell(1.5), { ok: false, code: "decimal" });
  assert.deepEqual(parseAmountCell("1,5"), { ok: false, code: "decimal" });
  assert.deepEqual(parseAmountCell("12.5"), { ok: false, code: "decimal" });
  assert.deepEqual(parseAmountCell("abc"), { ok: false, code: "not_number" });
  assert.deepEqual(parseAmountCell("1.000 ₫"), { ok: false, code: "not_number" });
  assert.deepEqual(parseAmountCell("1.00.000"), { ok: false, code: "not_number" }, "nhóm nghìn sai");
  assert.deepEqual(parseAmountCell(MAX_SALES_AMOUNT + 1), { ok: false, code: "too_large" });
  assert.deepEqual(parseAmountCell("99999999999999999"), { ok: false, code: "too_large" });
});

test("AC2: Tổng năm lệch, ô trống, số âm, chữ lạ → lỗi theo dòng và cột, không trả mục tiêu nào", () => {
  const sheet = goodSheet();
  sheet[1] = row("Target GMV", GMV, sum(GMV) + 1); // Tổng năm lệch
  const nmv: RawCell[] = [...NMV];
  nmv[4] = ""; // Tháng 5 trống
  nmv[5] = -10; // Tháng 6 âm
  nmv[6] = "abc"; // Tháng 7 chữ lạ
  nmv[7] = 2.5; // Tháng 8 số lẻ
  sheet[2] = row("Target NMV", nmv, sum(NMV));
  const r = parseTargetSheet(sheet);
  assert.equal(r.ok, false);
  const issues = issuesOf(r);
  assert.deepEqual(
    issues.map((i) => [i.code, i.row, i.metric, i.col]),
    [
      ["total_mismatch", 2, "GMV", 13],
      ["empty", 3, "NMV", 5],
      ["negative", 3, "NMV", 6],
      ["not_number", 3, "NMV", 7],
      ["decimal", 3, "NMV", 8],
    ],
  );
  assert.equal(issues[0].expected, sum(GMV));
  assert.equal(targetIssueMessage(issues[1]), "Dòng 3 (Target NMV), cột Tháng 5: ô trống");
  assert.equal(targetIssueMessage(issues[2]), "Dòng 3 (Target NMV), cột Tháng 6: số âm");
  assert.equal(targetIssueMessage(issues[3]), 'Dòng 3 (Target NMV), cột Tháng 7: không phải số ("abc")');
  assert.equal(targetIssueMessage(issues[0]), "Dòng 2 (Target GMV), cột Tổng năm: lệch tổng 12 tháng (tổng 12 tháng là 780)");
  // API trả snake_case + message.
  assert.deepEqual(Object.keys(targetIssueDto(issues[0])).sort(), ["code", "col", "expected", "first_row", "message", "metric", "row", "value"]);
});

test("AC2 / mục 9: chữ khác ở cột A, thiếu dòng, dòng lặp 2 lần → lỗi", () => {
  const unknown = parseTargetSheet([...goodSheet(), row("Target ABC", GMV, sum(GMV))]);
  assert.deepEqual(codes(unknown), ["unknown_label"]);
  assert.equal(issuesOf(unknown)[0].row, 4);
  assert.match(targetIssueMessage(issuesOf(unknown)[0]), /^Dòng 4: cột Chỉ tiêu phải là "Target GMV" hoặc "Target NMV" \(đang là "Target ABC"\)$/);

  const noLabel = parseTargetSheet([...goodSheet(), row("", GMV, sum(GMV))]);
  assert.deepEqual(codes(noLabel), ["unknown_label"], "có số mà cột A trống cũng báo lỗi");

  const missing = parseTargetSheet([header(), row("Target NMV", NMV, sum(NMV))]);
  assert.deepEqual(codes(missing), ["missing_label"]);
  assert.equal(targetIssueMessage(issuesOf(missing)[0]), "Thiếu dòng Target GMV");

  const dup = parseTargetSheet([...goodSheet(), row("Target NMV", NMV, sum(NMV))]);
  assert.deepEqual(codes(dup), ["duplicate_label"]);
  assert.equal(issuesOf(dup)[0].firstRow, 3);

  assert.deepEqual(codes(parseTargetSheet([header()])), ["missing_label", "missing_label"]);
});

test("mục 9: sheet đầu sai tiêu đề / trống → lỗi, không đọc tiếp", () => {
  const h = header();
  h[5] = "Thang 5";
  const bad = parseTargetSheet([h, row("Target GMV", GMV, sum(GMV))]);
  assert.deepEqual(codes(bad), ["bad_header"]);
  assert.equal(issuesOf(bad)[0].col, 5);
  assert.deepEqual(codes(parseTargetSheet([header().slice(0, 13), ...goodSheet().slice(1)])), ["bad_header"], "thiếu cột Tổng năm");
  assert.deepEqual(codes(parseTargetSheet([])), ["empty_sheet"]);
  assert.deepEqual(codes(parseTargetSheet([[""], [null]])), ["empty_sheet"]);
});

test("file .xlsx: chặn đuôi khác / nội dung không phải zip; đọc thật sheet ĐẦU qua table-reader, phân biệt số Excel với chữ", () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
  assert.ok(looksLikeXlsx("muc-tieu.xlsx", zip));
  assert.ok(looksLikeXlsx("MUC TIEU.XLSX", zip));
  assert.ok(!looksLikeXlsx("muc-tieu.xls", zip));
  assert.ok(!looksLikeXlsx("muc-tieu.csv", zip));
  assert.ok(!looksLikeXlsx("muc-tieu.xlsx", new TextEncoder().encode("Chỉ tiêu,Tháng 1")));

  const book = XLSX.utils.book_new();
  const data: (string | number)[][] = [[...TARGET_SHEET_HEADER], ["Target GMV", ...GMV, sum(GMV)], ["Target NMV", ...NMV.map(String), String(sum(NMV))]];
  data[2][2] = "200"; // chữ
  data[1][1] = 10; // số
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(data), "Muc tieu");
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["sheet 2 bỏ qua"]]), "Khac");
  const buf = XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
  assert.ok(looksLikeXlsx("x.xlsx", buf.subarray(0, 4)));
  const cells = readXlsxFirstSheetCells(buf);
  assert.ok(cells);
  assert.equal(typeof cells[1][1], "number");
  assert.equal(typeof cells[2][2], "string");
  const r = parseTargetSheet(cells);
  assert.ok(r.ok);
  assert.deepEqual(r.targets.NMV, NMV);

  // Số lẻ trong ô số Excel (1.123) không bị đọc nhầm thành 1123.
  const book2 = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book2, XLSX.utils.aoa_to_sheet([[...TARGET_SHEET_HEADER], ["Target GMV", 1.123, ...GMV.slice(1), sum(GMV)]]), "S");
  const r2 = parseTargetSheet(readXlsxFirstSheetCells(XLSX.write(book2, { type: "buffer", bookType: "xlsx" }) as Buffer) ?? []);
  assert.ok(!r2.ok && r2.issues.some((i) => i.code === "decimal" && i.col === 1));
});

test("file mẫu: đúng 14 cột tiêu đề + 2 dòng Target GMV / Target NMV, ô số trống; upload nguyên mẫu báo ô trống", () => {
  const tpl = targetTemplateTable();
  assert.deepEqual(tpl[0], ["Chỉ tiêu", ...Array.from({ length: 12 }, (_, i) => `Tháng ${i + 1}`), "Tổng năm"]);
  assert.deepEqual(tpl.slice(1).map((r) => r[0]), ["Target GMV", "Target NMV"]);
  assert.ok(tpl.slice(1).every((r) => r.length === 14 && r.slice(1).every((c) => c === "")));
  const r = parseTargetSheet(tpl);
  assert.ok(!r.ok);
  assert.equal(r.issues.length, 26, "13 ô trống × 2 dòng");
});

// ---------- Tính % ----------

test("AC4: NMV T1 100 / T2 200 / T3 0, thực tế 80 / 220 / trống → 80,0% · 110,0% · — · lũy kế 300 ÷ 300 = 100,0%", () => {
  const targets = [
    { metric: "NMV", month: 1, amount: 100 },
    { metric: "NMV", month: 2, amount: 200 },
    { metric: "NMV", month: 3, amount: 0 },
  ];
  const actuals = [
    { month: 1, gmvActual: null, nmvActual: 80, updatedBy: "An", updatedAt: "2027-01-31T00:00:00.000Z" },
    { month: 2, gmvActual: null, nmvActual: 220, updatedBy: "An", updatedAt: "2027-02-28T00:00:00.000Z" },
    { month: 3, gmvActual: null, nmvActual: null, updatedBy: null, updatedAt: null },
  ];
  const t = buildSalesTable(targets, actuals);
  assert.equal(t.rows.length, 12);
  assert.deepEqual(t.rows.slice(0, 3).map((r) => r.nmv_pct), [80, 110, null]);
  assert.deepEqual(t.cumulative.nmv, { actual: 300, target: 300, pct: 100, months: 2 });
  assert.equal(formatSalesPct(t.rows[0].nmv_pct, "vi"), "80,0%");
  assert.equal(formatSalesPct(t.rows[1].nmv_pct, "vi"), "110,0%");
  assert.equal(formatSalesPct(t.rows[2].nmv_pct, "vi"), "—");
  assert.equal(formatSalesPct(t.cumulative.nmv.pct, "vi"), "100,0%");
  assert.equal(formatSalesPct(t.cumulative.nmv.pct, "en"), "100.0%");
  // GMV tính riêng: chưa có mục tiêu / số → "—".
  assert.equal(t.rows[0].gmv_pct, null);
  assert.equal(t.cumulative.gmv.pct, null);
  assert.equal(t.rows[0].updated_by, "An");
});

test("% tháng / lũy kế: làm tròn 1 chữ số; mục tiêu 0 hoặc chưa có → —; tháng trống không tính, tháng có số mà mục tiêu 0 vẫn cộng", () => {
  assert.equal(monthPct(1, 3), 33.3);
  assert.equal(monthPct(2, 3), 66.7);
  assert.equal(monthPct(0, 100), 0);
  assert.equal(monthPct(50, 0), null);
  assert.equal(monthPct(null, 100), null);
  assert.equal(monthPct(50, null), null);
  assert.deepEqual(cumulative([]), { actual: 0, target: 0, pct: null, months: 0 });
  assert.deepEqual(cumulative([{ actual: 50, target: 0 }]), { actual: 50, target: 0, pct: null, months: 1 });
  assert.deepEqual(cumulative([{ actual: 50, target: 100 }, { actual: 10, target: 0 }, { actual: null, target: 500 }]), { actual: 60, target: 100, pct: 60, months: 2 });
  assert.equal(formatSalesPct(null, "en"), "—");
});

test("mục 9: nhập thực tế khi chưa có mục tiêu → % —, không có tổng mục tiêu", () => {
  const t = buildSalesTable([], [{ month: 4, gmvActual: 5, nmvActual: 7, updatedBy: "B", updatedAt: "x" }]);
  assert.equal(t.target_totals, null);
  assert.equal(t.rows[3].nmv_actual, 7);
  assert.equal(t.rows[3].nmv_pct, null);
  assert.equal(t.cumulative.nmv.pct, null);
  const withT = buildSalesTable(
    GMV.map((amount, i) => ({ metric: "GMV", month: i + 1, amount })).concat(NMV.map((amount, i) => ({ metric: "NMV", month: i + 1, amount }))),
    [],
  );
  assert.deepEqual(withT.target_totals, { gmv: sum(GMV), nmv: sum(NMV) });
});

// ---------- Quyền ----------

const limited = (...groups: ("finance" | "people" | "manager" | "staff")[]): WorkViewScope => ({
  kind: "limited",
  userId: "u1",
  groups,
  clientTeamIds: [],
  internalTeamIds: [],
  ownTeamId: null,
});

test("AC6: Manager / Staff xem + ghi; CEO / Admin chỉ xem; Finance / People không xem, không ghi", () => {
  assert.deepEqual(salesTargetCan(limited("manager")), { view: true, write: true });
  assert.deepEqual(salesTargetCan(limited("staff")), { view: true, write: true });
  assert.deepEqual(salesTargetCan({ kind: "all" }), { view: true, write: false }, "CEO / Admin chỉ xem");
  assert.deepEqual(salesTargetCan(limited("finance")), { view: false, write: false });
  assert.deepEqual(salesTargetCan(limited("people")), { view: false, write: false });
  assert.deepEqual(salesTargetCan(limited("finance", "people")), { view: false, write: false });
  assert.deepEqual(salesTargetCan(limited("finance", "staff")), { view: true, write: true }, "nhiều vai → hợp quyền");
  assert.deepEqual(salesTargetCan(undefined), { view: false, write: false });
});

test("năm: chọn được năm trước / năm nay / năm sau; năm lạ bị chặn", () => {
  assert.deepEqual(salesYearsOf(2027), [2026, 2027, 2028]);
  assert.deepEqual(salesYearsOf(2026), [2026, 2027], "OGS-286: không có năm 2025");
  assert.equal(parseSalesYear("2027"), 2027);
  assert.equal(parseSalesYear(2027), 2027);
  assert.equal(parseSalesYear("27"), null);
  assert.equal(parseSalesYear("2027abc"), null);
  assert.equal(parseSalesYear(1999), null);
  assert.equal(parseSalesYear(null), null);
});

// ---------- Lưu số thực tế ----------

test("thân lưu thực tế: số / chữ có dấu ngăn nghìn / trống = xoá; tháng trùng, số âm, số lẻ → lỗi", () => {
  const ok = parseActualsInput({
    year: 2027,
    rows: [
      { month: 1, gmv_actual: 1000, nmv_actual: "1.500" },
      { month: 2, gmv_actual: null, nmv_actual: "" },
    ],
  });
  assert.deepEqual(ok, { ok: true, year: 2027, rows: [{ month: 1, gmv: 1000, nmv: 1500 }, { month: 2, gmv: null, nmv: null }] });
  assert.deepEqual(parseActualsInput({ year: 2027, rows: [{ month: 3, gmv_actual: -1 }] }), { ok: false, error: "Tháng 3, Thực tế GMV: số âm" });
  assert.deepEqual(parseActualsInput({ year: 2027, rows: [{ month: 3, nmv_actual: 1.5 }] }), {
    ok: false,
    error: "Tháng 3, Thực tế NMV: số lẻ, chỉ nhận số nguyên",
  });
  assert.equal(parseActualsInput({ year: 2027, rows: [{ month: 1 }, { month: 1 }] }).ok, false);
  assert.equal(parseActualsInput({ year: 2027, rows: [{ month: 13 }] }).ok, false);
  assert.equal(parseActualsInput({ year: "x", rows: [] }).ok, false);
  assert.equal(parseActualsInput({ year: 2027, rows: Array.from({ length: 13 }, (_, i) => ({ month: (i % 12) + 1 })) }).ok, false);
  assert.equal(parseActualsInput(null).ok, false);
  assert.equal(parseActualsInput({ year: 2027, rows: [{ month: 1, gmv_actual: { x: 1 } }] }).ok, false);
});

test("chỉ ghi tháng có số đổi (giữ người sửa cũ); dòng chưa có mà gửi trống → bỏ qua; xoá số → ghi trống", () => {
  const existing = [
    { month: 1, gmvActual: 10, nmvActual: 20 },
    { month: 2, gmvActual: 5, nmvActual: null },
  ];
  const changed = changedActuals(existing, [
    { month: 1, gmv: 10, nmv: 20 }, // không đổi
    { month: 2, gmv: null, nmv: null }, // xoá số
    { month: 3, gmv: null, nmv: null }, // chưa có, gửi trống
    { month: 4, gmv: 0, nmv: null }, // số 0 khác trống
  ]);
  assert.deepEqual(changed.map((r) => r.month), [2, 4]);
});

test("ô nhập: chèn dấu ngăn nghìn theo ngôn ngữ, bỏ chữ", () => {
  assert.equal(groupDigits("1500000", "vi"), "1.500.000");
  assert.equal(groupDigits("1.500.0001", "vi"), "15.000.001");
  assert.equal(groupDigits("abc12x3", "en"), "123");
  assert.equal(groupDigits("", "vi"), "");
  assert.equal(groupDigits("000", "vi"), "0");
});

// ---------- Thẻ Trang chủ ----------

test("AC7: thẻ trang chủ — Nhãn có mục tiêu NMV, xếp theo tên, tối đa 5; số khớp bảng của tab", () => {
  const brands = ["Gamma", "Alpha", "Beta", "Delta", "Epsilon", "Zeta", "Không mục tiêu"].map((name, i) => ({
    id: `b${i}`,
    name,
    customerName: "Khách",
    href: `/brand/${i}`,
  }));
  const targets = brands
    .filter((b) => b.name !== "Không mục tiêu")
    .flatMap((b) => [
      { brandId: b.id, metric: "NMV", month: 1, amount: 100 },
      { brandId: b.id, metric: "NMV", month: 2, amount: 200 },
      { brandId: b.id, metric: "NMV", month: 3, amount: 0 },
    ]);
  const actuals = [
    { brandId: "b1", month: 1, nmvActual: 80 },
    { brandId: "b1", month: 2, nmvActual: 220 },
  ];
  const rows = homeBrandNmvRows({ brands, targets, actuals, month: 2, limit: 5 });
  assert.deepEqual(rows.map((r) => r.brandName), ["Alpha", "Beta", "Delta", "Epsilon", "Gamma"]);
  assert.deepEqual(rows[0], { brandId: "b1", brandName: "Alpha", customerName: "Khách", target: 200, actual: 220, monthPct: 110, ytdPct: 100, href: "/brand/1" });
  assert.deepEqual([rows[1].actual, rows[1].monthPct, rows[1].ytdPct], [null, null, null]);
  assert.deepEqual(homeBrandNmvRows({ brands, targets: [], actuals, month: 1, limit: 5 }), [], "không Nhãn nào có mục tiêu → trống");
});
