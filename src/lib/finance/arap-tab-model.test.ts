import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildAging, invoiceFacts, matchLegExceedsGross, type AgingInput, type ArApDetail } from "./finance-formulas";
import { outstandingOf } from "./expense-tab-model";
import {
  ARAP_ALERTS,
  ARAP_KPI_KEYS,
  ARAP_TABLE_COLUMNS,
  alertsOf,
  arapBaseValues,
  arapKpis,
  arapSearchMatches,
  cleanArApQuery,
  daysOverdueCell,
  filterArApRows,
  isArApAlert,
  parseAsOf,
  vendorOptionsOf,
} from "./arap-tab-model";

// OGS-405 — Tab 6 Phải thu & Phải trả: luật thuần (cảnh báo, lọc, 7 KPI, 8 cột, file xuất) + nối dây cùng nguồn với Tổng quan / CEO.

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const D = d("2027-03-10");
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000);
const M = 1_000_000;

const detail = (over: Partial<ArApDetail> = {}): ArApDetail => ({
  party: "Adiva",
  partyId: "cus1",
  content: "Media tháng 3",
  pic: "Nguyễn Văn An",
  arKind: "TRADE",
  revenueType: "REVENUE",
  gross: 110 * M,
  allocated: 0,
  allocations: [],
  ...over,
});
const item = (code: string, dueDate: Date | null, outstanding: number, over: Partial<ArApDetail> = {}): AgingInput => ({
  id: code,
  code,
  label: null,
  dueDate,
  outstanding,
  detail: detail(over),
});

const rows = buildAging(
  [
    item("INV-LATE", addDays(D, -10), 50 * M, { allocated: 60 * M }),
    item("INV-SOON", addDays(D, 3), 20 * M, { party: "Nucare", partyId: "cus2", content: "UGC", pic: null }),
    item("INV-FAR", addDays(D, 40), 30 * M, { party: "JapanShop", partyId: "cus3", arKind: "OTHER", revenueType: "DEPOSIT" }),
    item("INV-NODUE", null, 5 * M, { party: "Đông Á", partyId: null, content: "Thu hộ quảng cáo", arKind: "OTHER", revenueType: "COLLECTION_3388" }),
    item("INV-OLD", addDays(D, -75), 7 * M),
  ],
  D,
).rows;
const by = (code: string) => rows.find((r) => r.code === code)!;

test("AC1: bảng ĐÚNG 8 cột, Mã chứng từ cuối; 7 KPI đúng thứ tự", () => {
  assert.deepEqual([...ARAP_TABLE_COLUMNS], ["party", "content", "due", "daysOverdue", "outstanding", "pic", "alert", "code"]);
  assert.equal(ARAP_TABLE_COLUMNS.length, 8);
  assert.equal(ARAP_TABLE_COLUMNS.at(-1), "code");
  assert.deepEqual([...ARAP_KPI_KEYS], ["total", "NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS", "NO_DUE_DATE", "dueSoon"]);
  assert.equal(arapKpis(rows).length, 7);
  assert.equal(arapKpis([]).length, 7, "không có dòng vẫn đủ 7 thẻ (số 0 thật, không phải lỗi)");
});

test("7 KPI: tổng 5 khoảng = Tổng còn nợ; Sắp đến hạn là phần của Chưa đến hạn (không cộng thêm)", () => {
  const k = Object.fromEntries(arapKpis(rows).map((x) => [x.key, x]));
  assert.equal(k.total.total, 112 * M);
  assert.equal(k.total.count, 5);
  assert.equal(k.NOT_DUE.total, 50 * M);
  assert.equal(k.OVERDUE_1_30.total, 50 * M);
  assert.equal(k.OVERDUE_31_60.total, 0);
  assert.equal(k.OVERDUE_60_PLUS.total, 7 * M);
  assert.equal(k.NO_DUE_DATE.total, 5 * M);
  assert.equal(k.dueSoon.total, 20 * M);
  assert.equal(k.dueSoon.count, 1);
  const buckets = ["NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS", "NO_DUE_DATE"].reduce((s, key) => s + k[key].total, 0);
  assert.equal(buckets, k.total.total);
});

test("Cảnh báo tính từ số liệu: Quá hạn · Sắp đến hạn · Thu / Trả một phần · Không có hạn (một dòng có thể nhiều cảnh báo)", () => {
  assert.deepEqual([...ARAP_ALERTS], ["OVERDUE", "DUE_SOON", "PARTIAL", "NO_DUE"]);
  assert.deepEqual(alertsOf(by("INV-LATE")), ["OVERDUE", "PARTIAL"]);
  assert.deepEqual(alertsOf(by("INV-SOON")), ["DUE_SOON"]);
  assert.deepEqual(alertsOf(by("INV-FAR")), []);
  assert.deepEqual(alertsOf(by("INV-NODUE")), ["NO_DUE"]);
  assert.ok(isArApAlert("PARTIAL"));
  assert.ok(!isArApAlert("PAID"));
});

test("Số ngày quá hạn: ghi số khi > 0, còn lại để trống; không có hạn → trống", () => {
  assert.equal(daysOverdueCell(by("INV-LATE")), 10);
  assert.equal(daysOverdueCell(by("INV-SOON")), null);
  assert.equal(daysOverdueCell(by("INV-NODUE")), null);
});

test("Lọc: Trạng thái (cảnh báo), NCC (chỉ AP), ô tìm không phân biệt dấu / hoa thường", () => {
  const f = { status: null, vendor: null, q: "" };
  assert.equal(filterArApRows(rows, f, "ar").length, 5);
  assert.deepEqual(
    filterArApRows(rows, { ...f, status: "OVERDUE" }, "ar").map((r) => r.code),
    ["INV-OLD", "INV-LATE"],
  );
  assert.deepEqual(
    filterArApRows(rows, { ...f, status: "PARTIAL" }, "ar").map((r) => r.code),
    ["INV-LATE"],
  );
  // NCC chỉ áp cho AP; "none" = khoản không có NCC.
  assert.equal(filterArApRows(rows, { ...f, vendor: "cus2" }, "ar").length, 5);
  assert.deepEqual(
    filterArApRows(rows, { ...f, vendor: "cus2" }, "ap").map((r) => r.code),
    ["INV-SOON"],
  );
  assert.deepEqual(
    filterArApRows(rows, { ...f, vendor: "none" }, "ap").map((r) => r.code),
    ["INV-NODUE"],
  );
  assert.ok(arapSearchMatches("dong a", by("INV-NODUE")), "bỏ dấu: Đông Á");
  assert.ok(arapSearchMatches("NGUYEN VAN", by("INV-LATE")), "tìm theo PIC");
  assert.ok(arapSearchMatches("inv-far", by("INV-FAR")), "tìm theo mã");
  assert.deepEqual(
    filterArApRows(rows, { ...f, q: "ugc" }, "ar").map((r) => r.code),
    ["INV-SOON"],
  );
  assert.equal(cleanArApQuery("  abc  "), "abc");
  assert.equal(cleanArApQuery("x".repeat(300)).length, 100);
  assert.equal(cleanArApQuery(undefined), "");
});

test("Ngày báo cáo: ?asof= hợp lệ → ngày đó (kể cả tương lai); thiếu / sai → hôm nay", () => {
  assert.equal(parseAsOf("2026-11-30", "2026-12-30"), "2026-11-30");
  assert.equal(parseAsOf("2027-02-01", "2026-12-30"), "2027-02-01");
  assert.equal(parseAsOf("2026-02-30", "2026-12-30"), "2026-12-30");
  assert.equal(parseAsOf("abc", "2026-12-30"), "2026-12-30");
  assert.equal(parseAsOf(undefined, "2026-12-30"), "2026-12-30");
});

test("Ô NCC: nhà cung cấp có trong danh sách theo tên, có khoản không NCC → thêm 'none'", () => {
  const opts = vendorOptionsOf(rows);
  assert.deepEqual(
    opts.map((o) => o.value),
    ["cus1", "cus3", "cus2", "none"],
  );
  assert.equal(opts[0].label, "Adiva");
});

test("File xuất: 8 giá trị đúng thứ tự cột (ngày YYYY-MM-DD, tiền số nguyên, trống = null)", () => {
  const text = (a: string) => ({ OVERDUE: "Quá hạn", DUE_SOON: "Sắp đến hạn", PARTIAL: "Thu một phần", NO_DUE: "Không có hạn" })[a] ?? a;
  assert.deepEqual(arapBaseValues(by("INV-LATE"), text), ["Adiva", "Media tháng 3", "2027-02-28", 10, 50 * M, "Nguyễn Văn An", "Quá hạn, Thu một phần", "INV-LATE"]);
  assert.deepEqual(arapBaseValues(by("INV-FAR"), text), ["JapanShop", "Media tháng 3", "2027-04-19", null, 30 * M, "Nguyễn Văn An", null, "INV-FAR"]);
  assert.deepEqual(arapBaseValues(by("INV-SOON"), text)[5], null, "PIC trống → ô trống");
});

test("AC2 / AC3 / AC5: Còn nợ = gồm VAT − Σ đợt đã trừ có ngày ≤ ngày báo cáo — không dựa vào Status", () => {
  // Hóa đơn 100tr + VAT 10% = 110tr, thu 2 đợt: 50tr (01/03) và 60tr (20/03), cả 2 về OGS + nối NH chiều Vào.
  type Leg = { route: string; amount: number; bankDirection: string | null; date: string };
  const legs: Leg[] = [
    { route: "CLIENT_OGS", amount: 50 * M, bankDirection: "IN", date: "2027-03-01" },
    { route: "CLIENT_OGS", amount: 60 * M, bankDirection: "IN", date: "2027-03-20" },
  ];
  const at = (asOf: string, list: readonly Leg[] = legs) => invoiceFacts({ amountExVat: 100 * M, vatRate: 10, dueDate: d("2027-03-15"), legs: list.filter((l) => l.date <= asOf) }, d(asOf));
  assert.equal(at("2027-02-28").outstanding, 110 * M, "trước đợt 1: còn đủ");
  assert.equal(at("2027-03-10").outstanding, 60 * M, "sau đợt 1: giảm đúng 50tr");
  assert.equal(at("2027-03-19").daysOverdue, 4, "về trước đợt 2: tuổi nợ tính lại tại ngày đó");
  assert.equal(at("2027-03-31").outstanding, 0, "sau đợt 2: hết nợ");
  // Đợt chưa nối NH (Status có thể ghi "Đã thu") → KHÔNG trừ: vẫn còn nợ.
  const unlinked: Leg[] = [{ route: "CLIENT_OGS", amount: 110 * M, bankDirection: null, date: "2027-03-01" }];
  assert.equal(at("2027-03-31", unlinked).outstanding, 110 * M);
  // AP: khoản chi trả 2 đợt — Còn phải trả = gồm VAT − Σ đợt chi có Ngày chi ≤ ngày báo cáo.
  const payments = [
    { amount: 30 * M, paidDate: "2027-03-02" },
    { amount: 25 * M, paidDate: "2027-03-25" },
  ];
  const apAt = (asOf: string) => outstandingOf({ gross: 55 * M, paid: payments.filter((p) => p.paidDate <= asOf).reduce((s, p) => s + p.amount, 0) });
  assert.equal(apAt("2027-03-01"), 55 * M);
  assert.equal(apAt("2027-03-10"), 25 * M);
  assert.equal(apAt("2027-03-31"), 0);
});

// ---------- Nối dây: cùng 1 hàm cho Tab 6, Tổng quan, CEO; xuất file theo đúng bộ lọc + quyền ----------

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("AC4: Tab 6, Tổng quan, CEO, API cùng hàm buildArApAging; không có hàm công nợ thứ hai", () => {
  const queries = read("src/lib/finance/finance-queries.ts");
  assert.match(queries, /export async function loadArApAging\(scope: ScopeFilter, asOf\?: string\): Promise<ArApView> \{\n\s*await requireFinanceRecon\(\);\n\s*return buildArApAging\(scope, asOf\);/);
  assert.equal((queries.match(/export async function buildArApAging\(/g) ?? []).length, 1);
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /case "arap": \{[\s\S]*?loadArApAging\(filters, parseAsOf\(params\.asof, today\)\)/, "Tab 6 = loadArApAging tại Ngày báo cáo");
  assert.match(read("src/lib/finance/finance-v63-queries.ts"), /buildArApAging\(f, dashboardAsOf\(range, today\)\)/, "Tổng quan");
  assert.match(read("src/lib/ceo/ceo-cash-server.ts"), /buildArApAging\(\{ client: null, brand: null \}\)/, "CEO");
  assert.match(read("src/app/api/v1/finance-arap/route.ts"), /loadArApAging\(/, "API");
  // Tab 6 không tự tính còn nợ / tuổi nợ.
  const tab = read("src/components/finance/arap-v4-tabs.tsx");
  assert.doesNotMatch(tab, /invoiceFacts|withVat|daysBetween|agingBucketOf/);
  // Tổng AR = thương mại + khác (cùng các dòng của view.ar).
  assert.match(queries, /return \{ asOf: reportDay, ar, arTrade: ofKind\("TRADE"\), arOther: ofKind\("OTHER"\), ap \};/);
});

test("AC6: Xuất CSV / Excel Tab 6 qua loader kiểm finance.recon.view + cùng hàm lọc với màn hình", () => {
  const exp = read("src/lib/finance/finance-export.ts");
  assert.match(exp, /case "arap":\n\s*return arapSheets\(ctx, sheetName\);/);
  assert.match(exp, /const view = await loadArApAging\(f, parseAsOf\(params\.asof, today\)\);/);
  assert.match(exp, /filterArApRows\(view\.ap\.rows, filter, "ap"\)/);
  assert.match(exp, /filterArApRows\(view\.ar\.rows, filter, "ar"\)/);
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /exportCsv: revenueInvoices \|\| expenseList \|\| bankTab \|\| arapTab,/);
});

test("AC2: xác nhận khớp hóa đơn ở Đối soát / Nhập từ Sheet tạo đợt thu đi kèm (như khoản chi tạo đợt chi)", () => {
  const bank = read("src/actions/finance-bank.ts");
  assert.match(bank, /if \(doc\.invoiceId\) await legForBankMatch\(tx, \{ id: row\.id,/);
  assert.match(bank, /if \(doc\.invoiceId && doc\.invoiceId !== old\.invoiceId\) \{\n\s*await legForBankMatch\(/);
  assert.match(bank, /await unlinkLegacy\(tx, old\.legacyRef, old\.source\);/);
  const sheet = read("src/actions/finance-bank-sheet.ts");
  assert.equal((sheet.match(/legForBankMatch\(tx, /g) ?? []).length, 2);
  const sync = read("src/lib/finance/bank-match-sync.ts");
  assert.match(sync, /if \(!bank \|\| bank\.direction !== "IN" \|\| match\.amount <= 0\) return;/, "chỉ giao dịch chiều Vào");
  assert.match(sync, /data: \{ legacyRef: legLegacyRef\(leg\.id\) \}/, "dòng khớp đi theo chặng thu vừa tạo");
});

test("Review: đợt thu tự tạo khi khớp INV — chặn tổng chặng về OGS vượt tiền gồm VAT (tránh trừ AR 2 lần)", () => {
  const gross = 110 * M;
  // Hóa đơn đã có chặng nhập tay 110tr → khớp thêm 110tr = vượt.
  assert.equal(matchLegExceedsGross([{ route: "CLIENT_OGS", amount: 110 * M }], { route: "CLIENT_OGS", amount: 110 * M }, gross), true);
  // Thu 2 đợt 60tr + 50tr = đủ, không vượt.
  assert.equal(matchLegExceedsGross([{ route: "CLIENT_OGS", amount: 60 * M }], { route: "CLIENT_OGS", amount: 50 * M }, gross), false);
  // 2 dòng khớp cộng lại vượt (60 + 60 > 110).
  assert.equal(matchLegExceedsGross([{ route: "PARTNER_OGS", amount: 60 * M }], { route: "PARTNER_OGS", amount: 60 * M }, gross), true);
  // Chặng Client → Đối tác không về OGS → không tính.
  assert.equal(matchLegExceedsGross([{ route: "CLIENT_PARTNER", amount: 110 * M }], { route: "PARTNER_OGS", amount: 110 * M }, gross), false);
});

test("Review: legForBankMatch qua assertLegBank (khoá BNK, tổng chặng ≤ số tiền BNK) + chặn vượt gồm VAT TRƯỚC khi tạo chặng", () => {
  const sync = read("src/lib/finance/bank-match-sync.ts");
  const fn = sync.slice(sync.indexOf("export async function legForBankMatch"), sync.indexOf("export async function unlinkLegacy"));
  const create = fn.indexOf("tx.finInvoiceLeg.create(");
  const guard = fn.indexOf("await assertLegBank(tx, match.bankTransactionId, match.amount);");
  const gross = fn.indexOf("throw new ActionError(FIN_MSG.matchLegOverGross");
  assert.ok(create > 0 && guard > 0 && gross > 0, "đủ 2 lớp chặn");
  assert.ok(guard < create && gross < create, "chặn trước khi tạo chặng");
  assert.ok(fn.indexOf('bank.direction !== "IN"') < guard, "giao dịch chiều Ra vẫn bỏ qua như cũ");
  assert.match(fn, /FROM "fin_invoice" WHERE "id" = \$\{match\.invoiceId\} FOR UPDATE/, "khoá hóa đơn");
});

test("Review: phân loại AR thương mại so thẳng loại Dịch vụ, không theo countsAsRevenue", () => {
  const queries = read("src/lib/finance/finance-queries.ts");
  assert.match(queries, /arKind: i\.revenueType === "REVENUE" \? "TRADE" : "OTHER",/);
});

test("Review: page.tsx khai báo arapTab / today / asOf TRƯỚC subtabs (tránh ReferenceError làm sập /finance)", () => {
  const page = read("src/app/(dashboard)/finance/page.tsx");
  const sub = page.indexOf("const subtabs = subtabsOf(loc.tab)");
  for (const decl of ["const arapTab = ", "const today = vnYmd(now);", "const asOf = parseAsOf("]) {
    const at = page.indexOf(decl);
    assert.ok(at > 0 && at < sub, `${decl} phải đứng trước subtabs`);
  }
});

test("Review: ô tìm Tab 6 theo ?q= khi Xoá bộ lọc (không giữ chữ cũ)", () => {
  const tab = read("src/components/finance/arap-v4-tabs.tsx");
  assert.match(tab, /const urlQ = useSearchParams\(\)\.get\("q"\) \?\? "";/);
  assert.match(tab, /if \(cleanArApQuery\(q\) !== cleanArApQuery\(urlQ\)\) setQ\(cleanArApQuery\(urlQ\)\);/);
});
