import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_WORKING_LINK_COLUMNS, type WorkingLinkColumn } from "./customer-working-link-column-model";
import {
  DEFAULT_STUDIO_QUERY,
  STUDIO_PAGE_SIZE,
  STUDIO_RELOAD_MAX,
  appendStudioRows,
  clampStudioTake,
  compareStudioRows,
  isStudioFiltered,
  matchesStudioQuery,
  parseStudioCursor,
  parseStudioQuery,
  studioCursorOf,
  studioPage,
  studioTypeOptions,
  studioVisibleColumns,
  type WorkingLinkStudioQuery,
  type WorkingLinkStudioRow,
} from "./customer-working-link-studio-model";

// OGS-359 — tab Working link của Client Studio V3: tìm không dấu, lọc Type / Source / Status (mặc định Active), phân trang "Tải thêm".

const COLS: WorkingLinkColumn[] = DEFAULT_WORKING_LINK_COLUMNS.map((c) => ({ ...c, options: c.options.map((o) => ({ ...o })) }));
const ACTIVE = "wlo_st_active";
const CLOSED = "wlo_st_closed";

let seq = 0;
function row(p: Partial<WorkingLinkStudioRow> & { status?: string | null; types?: string[] }): WorkingLinkStudioRow {
  seq += 1;
  const cells: WorkingLinkStudioRow["cells"] = {};
  if (p.status !== null) cells.wlc_status = p.status ?? ACTIVE;
  if (p.types) cells.wlc_type = p.types;
  cells.wlc_source = p.internal ? "wlo_src_internal" : "wlo_src_ogs_pmax";
  return {
    id: p.id ?? `l${String(seq).padStart(3, "0")}`,
    name: p.name ?? `Link ${seq}`,
    url: p.url ?? `https://a.com/${seq}`,
    cells: { ...cells, ...(p.cells ?? {}) },
    createdByName: null,
    createdAt: p.createdAt ?? new Date(Date.UTC(2026, 11, 1, 0, 0, seq)).toISOString(),
    canEdit: true,
    canDelete: true,
    customerId: p.customerId ?? "c1",
    customerName: p.customerName ?? "Adiva",
    internal: p.internal ?? false,
  };
}

const q = (p: Partial<WorkingLinkStudioQuery> = {}): WorkingLinkStudioQuery => ({ ...DEFAULT_STUDIO_QUERY, ...p });

test("OGS-431 AC1: lọc Status mặc định là Active; bảng mặc định 8 cột (Tên · [Khách] · URL · Type · Source · Trạng thái · Created date · [Thao tác])", () => {
  assert.deepEqual(DEFAULT_STUDIO_QUERY, { q: "", type: "all", source: "all", status: "active" });
  assert.deepEqual(parseStudioQuery(undefined), DEFAULT_STUDIO_QUERY);
  assert.equal(isStudioFiltered(DEFAULT_STUDIO_QUERY), false);
  // OGS-431: URL và Created date hiện sẵn (Khách / Thao tác do giao diện chèn sau Tên / cuối bảng — ở cả chế độ 1 khách và Tất cả khách).
  assert.deepEqual(
    studioVisibleColumns(COLS).map((c) => c.key),
    ["name", "url", "type", "source", "status", "created_time"],
  );
  assert.equal(COLS.find((c) => c.key === "created_time")?.name, "Created date");
  // CEO / Quản lý vẫn tắt được qua Sửa cột (ô không khoá).
  const hiddenUrl = COLS.map((c) => (c.key === "url" ? { ...c, hidden: true } : c));
  assert.deepEqual(
    studioVisibleColumns(hiddenUrl).map((c) => c.key),
    ["name", "type", "source", "status", "created_time"],
  );
});

test("AC1: Status = Mọi status → đủ mọi link cũ (Active + Closed); Active / Closed lọc đúng", () => {
  const rows = [row({ status: ACTIVE }), row({ status: CLOSED }), row({ status: CLOSED })];
  assert.equal(rows.filter((r) => matchesStudioQuery(r, q({ status: "all" }), COLS)).length, 3);
  assert.equal(rows.filter((r) => matchesStudioQuery(r, q(), COLS)).length, 1);
  assert.equal(rows.filter((r) => matchesStudioQuery(r, q({ status: "closed" }), COLS)).length, 2);
});

test("AC5: tìm không dấu theo tên link, tên khách, tên Type — không tìm URL", () => {
  const report = row({ name: "Báo cáo tháng 12", customerName: "Adiva" });
  const byCustomer = row({ name: "Brief Recap 0810", customerName: "Công ty Báo Cáo Việt" });
  const other = row({ name: "Pitch Deck", customerName: "Pmax", url: "https://drive.google.com/bao-cao" });
  const typed = row({ name: "File A", customerName: "Pmax", types: ["wlo_type_quotation"] });
  const rows = [report, byCustomer, other, typed];
  const hit = (text: string) => rows.filter((r) => matchesStudioQuery(r, q({ q: text, status: "all" }), COLS)).map((r) => r.id);
  assert.deepEqual(hit("bao cao"), [report.id, byCustomer.id]);
  assert.deepEqual(hit("Báo cáo"), [report.id, byCustomer.id]);
  assert.deepEqual(hit("  BAO   CAO "), [report.id, byCustomer.id]);
  assert.deepEqual(hit("quota"), [typed.id]);
  assert.deepEqual(hit("drive.google"), []);
  // Đ / đ không dấu = d.
  const dong = row({ name: "Đề xuất" });
  assert.equal(matchesStudioQuery(dong, q({ q: "de xuat" }), COLS), true);
});

test("lọc Type (Multi-select / Select) và Source (Internal = cờ internal; External = còn lại)", () => {
  const brief = row({ types: ["wlo_type_brief", "wlo_type_report"] });
  const report = row({ types: ["wlo_type_report"], internal: true });
  const none = row({});
  const rows = [brief, report, none];
  const ids = (query: WorkingLinkStudioQuery) => rows.filter((r) => matchesStudioQuery(r, query, COLS)).map((r) => r.id);
  assert.deepEqual(ids(q({ type: "wlo_type_report" })), [brief.id, report.id]);
  assert.deepEqual(ids(q({ type: "wlo_type_brief" })), [brief.id]);
  assert.deepEqual(ids(q({ source: "internal" })), [report.id]);
  assert.deepEqual(ids(q({ source: "external" })), [brief.id, none.id]);
  // Cột Type đổi sang Select vẫn lọc được.
  const single = COLS.map((c) => (c.key === "type" ? { ...c, type: "SELECT" as const } : c));
  const s = row({ cells: { wlc_type: "wlo_type_brief" } });
  assert.equal(matchesStudioQuery(s, q({ type: "wlo_type_brief" }), single), true);
  assert.equal(matchesStudioQuery(s, q({ type: "wlo_type_report" }), single), false);
  // Ô lọc Type chỉ liệt kê Type đang có trong dữ liệu, đúng thứ tự lựa chọn của cột.
  assert.deepEqual(
    studioTypeOptions(rows, COLS).map((o) => o.id),
    ["wlo_type_brief", "wlo_type_report"],
  );
});

test("dữ liệu ô lọc từ trình duyệt: giá trị lạ → mặc định của ô đó; ô tìm cắt 2 đầu, tối đa 200 ký tự", () => {
  assert.deepEqual(parseStudioQuery({ q: "  a ", type: "x'; drop", source: "bad", status: "bad" }), { q: "a", type: "all", source: "all", status: "active" });
  assert.deepEqual(parseStudioQuery({ q: 5, type: "wlo_type_brief", source: "internal", status: "all" }), {
    q: "",
    type: "wlo_type_brief",
    source: "internal",
    status: "all",
  });
  assert.equal(parseStudioQuery({ q: "x".repeat(500) }).q.length, 200);
  assert.equal(isStudioFiltered(q({ status: "all" })), true);
  assert.equal(isStudioFiltered(q({ q: "a" })), true);
  assert.equal(clampStudioTake(undefined), STUDIO_PAGE_SIZE);
  assert.equal(clampStudioTake(0), 1);
  assert.equal(clampStudioTake(1e9), STUDIO_RELOAD_MAX);
});

test("AC8: nhiều hơn 1 trang — Tải thêm nạp tiếp đến hết, không mất / không lặp dòng, kể cả khi có dòng mới thêm giữa chừng", () => {
  seq = 0;
  const all = Array.from({ length: 250 }, () => row({})).sort(compareStudioRows);
  const p1 = studioPage(all, null, 100);
  assert.equal(p1.rows.length, 100);
  assert.ok(p1.nextCursor);
  // Có người thêm link mới (mới nhất) trước khi bấm Tải thêm.
  const newer = row({ createdAt: "2027-01-01T00:00:00.000Z" });
  const after = [newer, ...all].sort(compareStudioRows);
  const p2 = studioPage(after, p1.nextCursor, 100);
  const p3 = studioPage(after, p2.nextCursor, 100);
  assert.equal(p3.rows.length, 50);
  assert.equal(p3.nextCursor, null);
  const got = appendStudioRows(appendStudioRows(p1.rows, p2.rows), p3.rows);
  assert.deepEqual(
    got.map((r) => r.id),
    all.map((r) => r.id),
  );
  // Bấm Tải thêm 2 lần cùng trang → không lặp dòng.
  assert.equal(appendStudioRows(got, p3.rows).length, 250);
  // Đúng 1 trang → không còn Tải thêm.
  assert.equal(studioPage(all.slice(0, 100), null, 100).nextCursor, null);
});

test("thứ tự dòng: mới thêm trước; cùng lúc → theo id; con trỏ trang đọc lại được", () => {
  const a = row({ id: "b", createdAt: "2026-12-01T00:00:00.000Z" });
  const b = row({ id: "a", createdAt: "2026-12-01T00:00:00.000Z" });
  const c = row({ id: "c", createdAt: "2026-12-02T00:00:00.000Z" });
  assert.deepEqual(
    [a, b, c].sort(compareStudioRows).map((r) => r.id),
    ["c", "a", "b"],
  );
  assert.deepEqual(parseStudioCursor(studioCursorOf(c)), { createdAt: "2026-12-02T00:00:00.000Z", id: "c" });
  for (const bad of [null, "", "abc", "|x", "not-a-date|x", `${"x".repeat(120)}|y`]) assert.equal(parseStudioCursor(bad), null, String(bad));
});
