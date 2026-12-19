import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_HEADER,
  REVIEW_SHEET,
  buildReviewSheets,
  dataFixRefusal,
  findMismatches,
  normalizeValue,
  parseApprovedAt,
  parseReviewTable,
  reviewFileName,
  selectConversions,
  shrunkTables,
  type ProposalRow,
} from "./data-fix-model";
import { DATA_FIX_CONVERSIONS, REVENUE_TYPE_FIELD, conversionByKey, fieldOf } from "./data-fix-conversions";

const DEV = { DATABASE_URL: "postgresql://u:p@localhost:5432/ogs_os_dev" };
const PROD = { DATABASE_URL: "postgresql://u:p@db:5432/ogs_os" };
const head = [...REVIEW_HEADER];
const row = (id: string, oldV: string, newV: string, extra: Partial<Record<"table" | "column" | "code", string>> = {}) => [
  extra.table ?? "fin_invoice",
  id,
  extra.code ?? `INV-${id}`,
  extra.column ?? "revenue_type",
  oldV,
  newV,
  "ghi chú",
];

test("AC4: apply / rollback thiếu --approved-by → từ chối trước khi mở DB; preview chạy được ở mọi DB (kể cả production)", () => {
  assert.equal(dataFixRefusal("preview", {}, PROD), null);
  assert.equal(dataFixRefusal("preview", {}, DEV), null);
  assert.match(dataFixRefusal("apply", { file: "a.xlsx" }, DEV) ?? "", /approved-by/);
  assert.match(dataFixRefusal("apply", { file: "a.xlsx", "approved-by": "true" }, DEV) ?? "", /approved-by/);
  assert.match(dataFixRefusal("apply", { file: "a.xlsx", "approved-by": "   " }, DEV) ?? "", /approved-by/);
  assert.match(dataFixRefusal("rollback", { batch: "IMP-1" }, PROD) ?? "", /approved-by/);
  // Có người duyệt → được ghi, kể cả DB production (chỗ duy nhất nới chốt "chỉ DB giả").
  assert.equal(dataFixRefusal("apply", { file: "a.xlsx", "approved-by": "Anna" }, PROD), null);
  assert.equal(dataFixRefusal("rollback", { batch: "IMP-1", "approved-by": "Anna" }, PROD), null);
  assert.match(dataFixRefusal("apply", { "approved-by": "x".repeat(121) }, DEV) ?? "", /120/);
  assert.match(dataFixRefusal("xoa", {}, DEV) ?? "", /preview \| apply \| rollback/);
  assert.match(dataFixRefusal(undefined, {}, DEV) ?? "", /lệnh phải là/);
  assert.match(dataFixRefusal("preview", {}, {}) ?? "", /DATABASE_URL/);
});

test("danh sách lần chuyển: chỉ cột khai báo được sửa; mã lần chuyển đúng", () => {
  assert.equal(fieldOf("fin_invoice", "revenue_type"), REVENUE_TYPE_FIELD);
  assert.equal(fieldOf("user", "role"), undefined);
  assert.equal(conversionByKey("invoice-revenue-type")?.ticket, "OGS-182");
  for (const c of DATA_FIX_CONVERSIONS) {
    assert.match(c.proposalSql, /^\s*SELECT/i, c.key);
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i, c.key);
    for (const col of ['"id"', '"code"', '"old"', '"new"', '"note"']) assert.ok(c.proposalSql.includes(`AS ${col}`), `${c.key} thiếu ${col}`);
  }
  assert.deepEqual(selectConversions(undefined).conversions.map((c) => c.key), DATA_FIX_CONVERSIONS.map((c) => c.key));
  assert.match(selectConversions("khong-co").error ?? "", /không có lần chuyển khong-co/);
  // Chọn theo mã US: mọi mục của US đó.
  assert.deepEqual(selectConversions("ogs-180").conversions.map((c) => c.ticket), ["OGS-180", "OGS-180", "OGS-180", "OGS-180"]);
  assert.deepEqual(selectConversions("OGS-182").conversions.map((c) => c.key), ["invoice-revenue-type"]);
});

test("parseReviewTable: dòng của mục chỉ xem trước (OGS-180) bị từ chối — file SQL tự chạy khi phát hành, không áp bằng lệnh", () => {
  const r = parseReviewTable([head, ["notification", "n1", "", "category", "system", "chat", ""]]);
  assert.equal(r.rows.length, 0);
  assert.match(r.errors[0], /Dòng 2: "notification.category" là mục chỉ xem trước của OGS-180 — file SQL tự chạy khi phát hành, không áp bằng lệnh/);
});

test("normalizeValue: nhận mã và chữ hiển thị (không dấu, không phân biệt hoa thường); giá trị lạ / trống → không hợp lệ", () => {
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, "DEPOSIT"), { ok: true, value: "DEPOSIT" });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, " đặt cọc "), { ok: true, value: "DEPOSIT" });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, "Thu hộ (TK 3388)"), { ok: true, value: "COLLECTION_3388" });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, "3388"), { ok: true, value: "COLLECTION_3388" });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, "revenue"), { ok: true, value: "REVENUE" });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, "Doanh thu"), { ok: true, value: "REVENUE" });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, "Tiền khác"), { ok: false });
  assert.deepEqual(normalizeValue(REVENUE_TYPE_FIELD, ""), { ok: false });
});

test("parseReviewTable: đọc file đã duyệt, gom lỗi theo dòng (bảng / cột lạ, thiếu ID, giá trị mới sai, dòng trùng)", () => {
  const ok = parseReviewTable([head, row("a", "REVENUE", "Đặt cọc"), ["", "", "", "", "", "", ""], row("b", "REVENUE", "REVENUE")]);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(
    ok.rows.map((r) => [r.rowNumber, r.id, r.oldValue, r.newValue]),
    [
      [2, "a", "REVENUE", "DEPOSIT"],
      [4, "b", "REVENUE", "REVENUE"],
    ],
  );

  const bad = parseReviewTable([
    head,
    row("a", "REVENUE", "Tiền lạ"),
    row("b", "REVENUE", "DEPOSIT", { table: "user", column: "role" }),
    row("", "REVENUE", "DEPOSIT"),
    row("c", "REVENUE", "DEPOSIT"),
    row("c", "REVENUE", "REVENUE"),
  ]);
  assert.equal(bad.rows.length, 1);
  assert.equal(bad.errors.length, 4);
  assert.match(bad.errors[0], /^Dòng 2 .*Giá trị mới "Tiền lạ" không hợp lệ/);
  assert.match(bad.errors[1], /^Dòng 3: bảng \/ cột "user.role" không nằm trong danh sách/);
  assert.match(bad.errors[2], /^Dòng 4: thiếu ID/);
  assert.match(bad.errors[3], /^Dòng 6: trùng dòng 5/);

  assert.match(parseReviewTable(undefined).errors[0], /Không thấy sheet "Đối chiếu"/);
  assert.match(parseReviewTable([["Bảng", "ID"]]).errors[0], /thiếu cột "Mã", "Cột", "Giá trị cũ", "Giá trị mới"/);
  assert.match(parseReviewTable([head]).errors[0], /không có dòng nào/);
});

test("AC3: bảng đối chiếu có cũ → mới cho từng dòng; đọc lại đúng nội dung đã xuất", () => {
  const rows: ProposalRow[] = [
    { table: "fin_invoice", id: "i1", code: "INV-2026-001", column: "revenue_type", oldValue: "REVENUE", newValue: "REVENUE", note: "CON-001 · 100.000.000 ₫" },
    { table: "fin_invoice", id: "i2", code: "INV-2026-002", column: "revenue_type", oldValue: "REVENUE", newValue: "DEPOSIT", note: "=HYPERLINK(1)" },
  ];
  const conv = conversionByKey("invoice-revenue-type")!;
  const sheets = buildReviewSheets(rows, { at: new Date("2026-12-19T03:30:00Z"), db: "localhost:5432/ogs_os_dev", conversions: [{ conv, rows: 2, skipped: null }] });
  const review = sheets.get(REVIEW_SHEET)!;
  assert.deepEqual(review[0], head);
  assert.deepEqual(review[1], ["fin_invoice", "i1", "INV-2026-001", "revenue_type", "REVENUE", "REVENUE", "CON-001 · 100.000.000 ₫"]);
  assert.equal(review[2][6], "'=HYPERLINK(1)", "ô Ghi chú không thành công thức");
  const guide = sheets.get("Hướng dẫn")!;
  assert.ok(guide.some((r) => r[0] === "Dòng đề xuất đổi giá trị" && r[1] === "1"));
  assert.ok(guide.some((r) => r[1] === "OGS-182" && String(r[4]).includes("DEPOSIT (Đặt cọc)")));
  const back = parseReviewTable(review);
  assert.deepEqual(back.errors, []);
  const core = (r: ProposalRow) => [r.table, r.id, r.code, r.column, r.oldValue, r.newValue];
  assert.deepEqual(back.rows.map(core), rows.map(core));
  assert.equal(reviewFileName(new Date("2026-12-19T03:30:00Z")), "DOI-CHIEU-V63-20261219-1030.xlsx");
});

test("AC4: findMismatches — giá trị cũ trong file không còn khớp DB / dòng không còn → liệt kê", () => {
  const parsed = parseReviewTable([head, row("a", "REVENUE", "DEPOSIT"), row("b", "REVENUE", "DEPOSIT"), row("c", "REVENUE", "REVENUE")]).rows;
  const current = new Map([
    ["fin_invoice.revenue_type#a", { code: "INV-a", value: "REVENUE" }],
    ["fin_invoice.revenue_type#b", { code: "INV-b", value: "COLLECTION_3388" }],
  ]);
  const m = findMismatches(parsed, current);
  assert.deepEqual(
    m.map((x) => [x.rowNumber, x.id, x.reason]),
    [
      [3, "b", 'Giá trị cũ không khớp: file "REVENUE", DB "COLLECTION_3388"'],
      [4, "c", "Không còn trong DB"],
    ],
  );
});

test("parseApprovedAt: giờ VN, mặc định lúc chạy, sai dạng / ngày không có / tương lai → lỗi", () => {
  const now = new Date("2026-12-20T05:00:00Z");
  assert.deepEqual(parseApprovedAt(undefined, now), { ok: true, at: now });
  assert.deepEqual(parseApprovedAt("2026-12-20 09:15", now), { ok: true, at: new Date("2026-12-20T02:15:00Z") });
  assert.deepEqual(parseApprovedAt("2026-12-19", now), { ok: true, at: new Date("2026-12-18T17:00:00Z") });
  assert.equal(parseApprovedAt("20/12/2026", now).ok, false);
  assert.equal(parseApprovedAt("2026-02-30 10:00", now).ok, false);
  assert.equal(parseApprovedAt("2026-12-20 25:00", now).ok, false);
  assert.equal(parseApprovedAt("2026-12-21 10:00", now).ok, false);
});

test("AC5: shrunkTables — bảng nào số dòng giảm", () => {
  assert.deepEqual(shrunkTables([{ table: "fin_invoice", before: 4, after: 4 }]), []);
  assert.deepEqual(shrunkTables([{ table: "fin_invoice", before: 4, after: 3 }]).map((t) => t.table), ["fin_invoice"]);
});
