import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_HUB_FILTERS,
  HUB_CHIP_GROUPS,
  HUB_SHEET_CLEAR,
  HUB_GROUPS,
  HUB_TABS,
  companyInfoInput,
  firstIssueCode,
  hasHubFilters,
  hubDateError,
  hubChipField,
  hubFilterConditions,
  hubFilterHref,
  hubListWhere,
  hubSheetFilterCount,
  marketUpdateInput,
  pendingFirst,
  parseHubFilters,
  tallyHubGroups,
  templateInput,
  visibleHubChips,
  trainingInput,
  type HubFilters,
  type HubTab,
  type HubViewer,
} from "./hub-model";

// OGS-207 (W13): bộ lọc Company Hub (Bộ phận · Loại tài liệu · Cập nhật Từ–Đến · chip nhóm · từ khoá) + đếm chip. Lọc / đếm chạy ở máy
// chủ bằng điều kiện hubListWhere; test dưới đánh giá chính điều kiện đó trên dữ liệu giả (bộ chạy `matches` hiểu đúng tập toán tử
// Prisma mà Hub dùng) — cùng cách hub-store.countHubGroups đếm: tổng + từng nhóm trên điều kiện KHÔNG có chip.
// OGS-252: chip của Market Update theo Chuyên mục (category), không theo trường Nhóm (groupKey); Market không còn ô "Loại tài liệu".

const staff: HubViewer = { userId: "s", canView: true, canManage: false, canViewCore: false, canDelete: false };
const manager: HubViewer = { userId: "m", canView: true, canManage: true, canViewCore: false, canDelete: false };
const ceo: HubViewer = { userId: "c", canView: true, canManage: true, canViewCore: true, canDelete: true };
const outsider: HubViewer = { userId: "o", canView: false, canManage: false, canViewCore: false, canDelete: false };

// ---------- Bộ chạy điều kiện Prisma (tập con Hub dùng) ----------

type Row = Record<string, unknown>;

function matchField(value: unknown, cond: unknown): boolean {
  if (cond === null || typeof cond !== "object" || cond instanceof Date) return value === cond;
  const c = cond as Record<string, unknown>;
  for (const [op, arg] of Object.entries(c)) {
    if (op === "mode") continue;
    if (op === "in" && !(arg as unknown[]).includes(value)) return false;
    if (op === "contains") {
      const insensitive = c.mode === "insensitive";
      const v = String(value ?? "");
      if (!(insensitive ? v.toLowerCase().includes(String(arg).toLowerCase()) : v.includes(String(arg)))) return false;
    }
    if (op === "gte" && !((value as Date).getTime() >= (arg as Date).getTime())) return false;
    if (op === "lt" && !((value as Date).getTime() < (arg as Date).getTime())) return false;
  }
  return true;
}

function matches(row: Row, where: unknown): boolean {
  const w = where as Record<string, unknown>;
  for (const [k, v] of Object.entries(w)) {
    if (k === "AND") {
      if (!(v as unknown[]).every((x) => matches(row, x))) return false;
    } else if (!matchField(row[k], v)) return false;
  }
  return true;
}

const at = (iso: string) => new Date(iso);

/** Dữ liệu giả tab Market: có bản Chờ duyệt, bản Nội bộ cốt lõi, bản chưa có nhóm, đủ bộ phận / chuyên mục / ngày sửa. */
const MARKET: Row[] = [
  { id: "m1", topic: "Shopee tăng phí", category: "SHOPEE", groupKey: "shopee", department: "commercial", status: "APPROVED", sharingLevel: "INTERNAL", updatedAt: at("2026-12-01T03:00:00Z") },
  { id: "m2", topic: "Shopee đổi voucher", category: "SHOPEE", groupKey: "shopee", department: "all", status: "APPROVED", sharingLevel: "SHAREABLE", updatedAt: at("2026-12-10T16:30:00Z") },
  { id: "m3", topic: "TikTok phí mới (chờ duyệt)", category: "TIKTOK", groupKey: "tiktok", department: "commercial", status: "PENDING", sharingLevel: "INTERNAL", updatedAt: at("2026-12-05T01:00:00Z") },
  { id: "m4", topic: "Giá chốt đối tác (cốt lõi)", category: "MICRO", groupKey: "others", department: "ceo", status: "APPROVED", sharingLevel: "CORE_INTERNAL", updatedAt: at("2026-12-06T01:00:00Z") },
  { id: "m5", topic: "AI viết caption", category: "AI", groupKey: "ai", department: "all", status: "APPROVED", sharingLevel: "INTERNAL", updatedAt: at("2026-11-20T01:00:00Z") },
  { id: "m6", topic: "Chỉ số GMV", category: "METRIC", groupKey: null, department: "fin", status: "APPROVED", sharingLevel: "INTERNAL", updatedAt: at("2026-12-02T01:00:00Z") },
  { id: "m7", topic: "TikTok cốt lõi chờ duyệt", category: "TIKTOK", groupKey: "tiktok", department: "commercial", status: "PENDING", sharingLevel: "CORE_INTERNAL", updatedAt: at("2026-12-03T01:00:00Z") },
];

/** Như hub-store.listX: dòng khớp điều kiện đầy đủ (có chip). */
const list = (viewer: HubViewer, tab: HubTab, rows: Row[], f: HubFilters) => rows.filter((r) => matches(r, hubListWhere(viewer, tab, f))).map((r) => r.id);

/** Như hub-store.countHubGroups: tổng + từng nhóm, trên điều kiện KHÔNG có chip. */
function count(viewer: HubViewer, tab: HubTab, rows: Row[], f: HubFilters) {
  const where = hubListWhere(viewer, tab, f, false);
  const seen = rows.filter((r) => matches(r, where));
  const keys = HUB_CHIP_GROUPS[tab];
  const field = hubChipField(tab);
  const per = keys.map((k) => ({ groupKey: k, count: seen.filter((r) => r[field] === k).length }));
  return tallyHubGroups(tab, [...per, { groupKey: null, count: seen.length - per.reduce((a, g) => a + g.count, 0) }]);
}

const F = (patch: Partial<HubFilters> = {}): HubFilters => ({ ...EMPTY_HUB_FILTERS, ...patch });

// ---------- Đường dẫn ----------

test("parseHubFilters: đọc dept, type, from, to, group, q; giá trị sai → bỏ qua (coi như không lọc)", () => {
  const f = parseHubFilters("info", { dept: "fin", type: "LOGO", from: "2026-12-01", to: "2026-12-31", group: "brand", q: "  caption  " });
  assert.deepEqual(f, { ...EMPTY_HUB_FILTERS, q: "caption", dept: "fin", type: "LOGO", from: "2026-12-01", to: "2026-12-31", group: "brand" });
  const bad = parseHubFilters("market", { dept: "marketing", type: "PROFILE", from: "2026-02-30", to: "31/12/2026", group: "brand" });
  assert.deepEqual(bad, EMPTY_HUB_FILTERS);
  // OGS-252 — Market: chip = Chuyên mục; đường dẫn cũ theo trường Nhóm (?group=shopee) không khớp chip nào → Tất cả.
  assert.equal(parseHubFilters("market", { group: "CROSS_BORDER" }).group, "CROSS_BORDER");
  assert.equal(parseHubFilters("market", { group: "shopee" }).group, null);
  assert.equal(parseHubFilters("market", { group: "others" }).group, null);
  // Market không có ô Loại tài liệu: ?type=<chuyên mục> cũ thành chip; chip trên đường dẫn thắng.
  assert.deepEqual(parseHubFilters("market", { type: "MACRO" }), { ...EMPTY_HUB_FILTERS, group: "MACRO" });
  assert.equal(parseHubFilters("market", { type: "MACRO", group: "AI" }).group, "AI");
  assert.equal(parseHubFilters("market", { type: "MACRO" }).type, null);
  // "all" = Tất cả bộ phận = không lọc.
  assert.equal(parseHubFilters("info", { dept: "all" }).dept, null);
  // Loại / nhóm phải thuộc ĐÚNG tab.
  assert.equal(parseHubFilters("info", { type: "PROFILE", group: "brand" }).type, "PROFILE");
  assert.equal(parseHubFilters("templates", { type: "PROFILE", group: "brand" }).group, null);
  assert.equal(parseHubFilters("training", { type: "TEST" }).type, "TEST");
  // Mảng (tham số lặp) → lấy giá trị đầu.
  assert.equal(parseHubFilters("info", { dept: ["ceo", "fin"] }).dept, "ceo");
  // status / service chỉ ở Templates.
  assert.equal(parseHubFilters("templates", { status: "ACTIVE", service: "Live" }).status, "ACTIVE");
  assert.equal(parseHubFilters("info", { status: "ACTIVE", service: "Live" }).service, null);
  assert.equal(parseHubFilters("templates", { status: "XYZ" }).status, null);
});

test("hubFilterHref: ghi bộ lọc lên đường dẫn, bỏ tham số trống; mở lại link → đúng bộ lọc (AC6)", () => {
  assert.equal(hubFilterHref("info"), "/company-hub");
  assert.equal(hubFilterHref("info", EMPTY_HUB_FILTERS), "/company-hub");
  const f = F({ q: "phí", dept: "commercial", from: "2026-12-01", to: "2026-12-31", group: "SHOPEE" });
  const href = hubFilterHref("market", f);
  assert.equal(href, "/company-hub?tab=market&q=ph%C3%AD&dept=commercial&from=2026-12-01&to=2026-12-31&group=SHOPEE");
  const sp = Object.fromEntries(new URL(href, "https://os.local").searchParams);
  assert.deepEqual(parseHubFilters("market", sp), f);
});

test("Xóa lọc → mặc định: không còn bộ lọc, chip, từ khoá (AC2)", () => {
  assert.equal(hasHubFilters(EMPTY_HUB_FILTERS), false);
  for (const patch of [{ q: "a" }, { dept: "ceo" as const }, { type: "AI" }, { from: "2026-12-01" }, { to: "2026-12-01" }, { group: "ai" }]) {
    assert.equal(hasHubFilters(F(patch)), true, JSON.stringify(patch));
  }
  // Nút Xóa lọc về đúng link tab không tham số.
  assert.equal(hubFilterHref("market", EMPTY_HUB_FILTERS), "/company-hub?tab=market");
});

test("OGS-273 bảng Lọc điện thoại: đếm ô đang bật (Từ / Đến tính 1, không tính từ khoá / chip); Xóa lọc giữ từ khoá + chip", () => {
  assert.equal(hubSheetFilterCount(EMPTY_HUB_FILTERS), 0);
  assert.equal(hubSheetFilterCount(F({ q: "abc", group: "ai" })), 0);
  assert.equal(hubSheetFilterCount(F({ dept: "ceo", type: "AI" })), 2);
  assert.equal(hubSheetFilterCount(F({ from: "2026-12-01" })), 1);
  assert.equal(hubSheetFilterCount(F({ from: "2026-12-01", to: "2026-12-31" })), 1);
  assert.equal(hubSheetFilterCount(F({ status: "ACTIVE", service: "Shopee", to: "2026-12-31" })), 3);
  const cleared = { ...F({ q: "abc", group: "ai", dept: "ceo", type: "AI", from: "2026-12-01", to: "2026-12-31" }), ...HUB_SHEET_CLEAR };
  assert.equal(hubSheetFilterCount(cleared), 0);
  assert.equal(cleared.q, "abc");
  assert.equal(cleared.group, "ai");
});

test("OGS-273 Market điện thoại: bản tin Chờ duyệt lên đầu, giữ thứ tự trong từng phần, không đổi mảng gốc", () => {
  const rows = [
    { id: "a", status: "APPROVED" },
    { id: "b", status: "PENDING" },
    { id: "c", status: "APPROVED" },
    { id: "d", status: "PENDING" },
  ];
  assert.deepEqual(pendingFirst(rows).map((r) => r.id), ["b", "d", "a", "c"]);
  assert.deepEqual(rows.map((r) => r.id), ["a", "b", "c", "d"]);
  assert.deepEqual(pendingFirst([]), []);
});

// ---------- Điều kiện lọc ----------

test("Cập nhật Từ–Đến: theo giờ VN, tính cả 2 đầu; Từ > Đến → không lọc ngày + báo lỗi", () => {
  const [cond] = hubFilterConditions("info", F({ from: "2026-12-01", to: "2026-12-10" }));
  assert.deepEqual(cond, { updatedAt: { gte: new Date("2026-11-30T17:00:00Z"), lt: new Date("2026-12-10T17:00:00Z") } });
  assert.equal(hubDateError(F({ from: "2026-12-10", to: "2026-12-01" })), true);
  assert.equal(hubDateError(F({ from: "2026-12-01", to: "2026-12-01" })), false);
  assert.deepEqual(hubFilterConditions("info", F({ from: "2026-12-10", to: "2026-12-01" })), []);
  // Chỉ 1 đầu.
  assert.deepEqual(hubFilterConditions("info", F({ to: "2026-12-01" })), [{ updatedAt: { lt: new Date("2026-12-01T17:00:00Z") } }]);
  // m2 sửa 23:30 ngày 10/12 giờ VN → vẫn thuộc "Đến 10/12".
  assert.deepEqual(list(ceo, "market", MARKET, F({ from: "2026-12-10", to: "2026-12-10" })), ["m2"]);
});

test("Loại tài liệu theo trường đang có của tab; Bộ phận lọc đúng giá trị (CEO không kéo theo 'Tất cả bộ phận')", () => {
  assert.deepEqual(hubFilterConditions("info", F({ type: "LOGO" })), [{ kind: "LOGO" }]);
  assert.deepEqual(hubFilterConditions("training", F({ type: "TEST" })), [{ kind: "TEST" }]);
  assert.deepEqual(hubFilterConditions("market", F({ type: "AI" })), [{ category: "AI" }]);
  assert.deepEqual(hubFilterConditions("templates", F({ status: "ACTIVE", service: "Live" })), [{ status: "ACTIVE" }, { serviceGroup: "Live" }]);
  assert.deepEqual(hubFilterConditions("info", F({ dept: "ceo" })), [{ department: "ceo" }]);
  assert.deepEqual(list(ceo, "market", MARKET, F({ dept: "ceo" })), ["m4"]);
  // Chip chỉ có ở điều kiện danh sách, không có ở điều kiện đếm.
  assert.deepEqual(hubFilterConditions("info", F({ group: "brand" })), [{ groupKey: "brand" }]);
  assert.deepEqual(hubFilterConditions("info", F({ group: "brand" }), false), []);
});

test("bộ lọc chỉ THÊM điều kiện sau điều kiện quyền + mức chia sẻ + từ khoá (không thay)", () => {
  for (const tab of HUB_TABS) {
    const where = hubListWhere(staff, tab, F({ q: "x", dept: "fin", group: HUB_GROUPS[tab][0] }));
    assert.deepEqual(where.AND[1], { sharingLevel: { in: ["INTERNAL", "SHAREABLE"] } }, tab);
    assert.ok(where.AND.some((c) => JSON.stringify(c).includes('"contains":"x"')), tab);
  }
  assert.ok(hubListWhere(staff, "market", F()).AND.some((c) => JSON.stringify(c) === JSON.stringify({ status: "APPROVED" })));
  assert.ok(!hubListWhere(manager, "market", F()).AND.some((c) => "status" in c));
  assert.ok(hubListWhere(outsider, "info", F()).AND.some((c) => JSON.stringify(c) === JSON.stringify({ id: { in: [] } })));
});

// ---------- AC1: theo quyền ----------

test("AC1: tài liệu Chờ duyệt / Nội bộ cốt lõi không có trong danh sách và không được đếm vào chip — 3 vai trò", () => {
  const all = F();
  // Nhân viên (chỉ Xem): không thấy Chờ duyệt (m3, m7), không thấy cốt lõi (m4, m7).
  assert.deepEqual(list(staff, "market", MARKET, all), ["m1", "m2", "m5", "m6"]);
  const s = count(staff, "market", MARKET, all);
  assert.equal(s.total, 4);
  assert.deepEqual(Object.fromEntries(s.groups.map((g) => [g.key, g.count])), {
    SHOPEE: 2,
    TIKTOK: 0,
    METRIC: 1,
    AI: 1,
    CROSS_BORDER: 0,
    SKINCARE: 0,
    MACRO: 0,
    MICRO: 0,
  });
  // Người quản lý không có quyền cốt lõi: thấy Chờ duyệt thường (m3), không thấy cốt lõi (m4, m7).
  assert.deepEqual(list(manager, "market", MARKET, all), ["m1", "m2", "m3", "m5", "m6"]);
  const m = count(manager, "market", MARKET, all);
  assert.equal(m.total, 5);
  assert.equal(m.groups.find((g) => g.key === "TIKTOK")?.count, 1);
  assert.equal(m.groups.find((g) => g.key === "MICRO")?.count, 0);
  // CEO (có quyền cốt lõi + quản lý): thấy hết.
  assert.equal(count(ceo, "market", MARKET, all).total, 7);
  // Bộ lọc + chip vẫn không lộ bản ngoài quyền.
  assert.deepEqual(list(staff, "market", MARKET, F({ group: "TIKTOK" })), []);
  assert.deepEqual(list(staff, "market", MARKET, F({ dept: "ceo" })), []);
  assert.equal(count(staff, "market", MARKET, F({ dept: "commercial" })).total, 1);
  // Không có quyền Xem → 0.
  assert.equal(count(outsider, "market", MARKET, all).total, 0);
});

// ---------- AC3: số trên chip = số dòng ----------

test("AC3: mọi tổ hợp bộ lọc — bấm chip X thì số dòng = số trên chip X; 'Tất cả' = tổng khi chưa chọn chip; nhóm null chỉ ở 'Tất cả'", () => {
  const depts = [null, "commercial", "ceo", "fin"] as const;
  const types = [null];
  const ranges: [string | null, string | null][] = [[null, null], ["2026-12-01", "2026-12-10"], ["2026-12-10", "2026-12-01"], [null, "2026-12-02"]];
  const qs = ["", "shopee", "tiktok"];
  let checked = 0;
  for (const viewer of [staff, manager, ceo]) {
    for (const dept of depts) for (const type of types) for (const [from, to] of ranges) for (const q of qs) {
      const base = F({ dept, type, from, to, q });
      const counts = count(viewer, "market", MARKET, base);
      assert.equal(list(viewer, "market", MARKET, base).length, counts.total);
      for (const g of counts.groups) {
        // Chip đang chọn không đổi số trên các chip (đếm không tính chip).
        assert.deepEqual(count(viewer, "market", MARKET, { ...base, group: g.key }), counts);
        assert.equal(list(viewer, "market", MARKET, { ...base, group: g.key }).length, g.count);
        checked++;
      }
      assert.ok(counts.total >= counts.groups.reduce((a, g) => a + g.count, 0));
    }
  }
  assert.ok(checked > 500);
  // Market (OGS-252): mọi bản tin đều có Chuyên mục → tổng các chip = "Tất cả" (không bản tin nào bị mất); m6 (chưa có trường Nhóm) vẫn ở
  // chip Chỉ số.
  const c = count(ceo, "market", MARKET, F({ dept: "fin" }));
  assert.equal(c.total, 1);
  assert.deepEqual(c.groups.map((g) => g.count), [0, 0, 1, 0, 0, 0, 0, 0]);
  const all = count(ceo, "market", MARKET, F());
  assert.equal(all.groups.reduce((a, g) => a + g.count, 0), all.total);
  // 3 tab đầu vẫn theo trường Nhóm: tài liệu chưa có nhóm chỉ ở "Tất cả".
  const info = count(ceo, "info", [{ id: "i1", name: "x", groupKey: null, kind: "LOGO", department: "all", sharingLevel: "INTERNAL", updatedAt: at("2026-12-01T00:00:00Z") }], F());
  assert.equal(info.total, 1);
  assert.deepEqual(info.groups.map((g) => g.count), [0, 0, 0]);
});

test("OGS-252 chip Market: chỉ chuyên mục đang có bản tin (+ chip đang chọn); 3 tab đầu hiện đủ chip; điều kiện lọc theo category", () => {
  const counts = { total: 3, groups: HUB_CHIP_GROUPS.market.map((key) => ({ key, count: key === "CROSS_BORDER" ? 2 : key === "MACRO" ? 1 : 0 })) };
  assert.deepEqual(visibleHubChips("market", counts, null).map((g) => g.key), ["CROSS_BORDER", "MACRO"]);
  assert.deepEqual(visibleHubChips("market", counts, "MICRO").map((g) => g.key), ["CROSS_BORDER", "MACRO", "MICRO"]);
  const info = { total: 0, groups: HUB_CHIP_GROUPS.info.map((key) => ({ key, count: 0 })) };
  assert.equal(visibleHubChips("info", info, null).length, 3);
  assert.deepEqual(hubFilterConditions("market", F({ group: "CROSS_BORDER" })), [{ category: "CROSS_BORDER" }]);
  assert.deepEqual(hubFilterConditions("training", F({ group: "reference" })), [{ groupKey: "reference" }]);
  assert.deepEqual(HUB_CHIP_GROUPS.market, ["SHOPEE", "TIKTOK", "METRIC", "AI", "CROSS_BORDER", "SKINCARE", "MACRO", "MICRO"]);
});

test("tallyHubGroups: đủ chip của tab theo thứ tự, chip 0 vẫn có, nhóm lạ bị bỏ khỏi chip nhưng vẫn tính vào Tất cả", () => {
  const t = tallyHubGroups("info", [
    { groupKey: "brand", count: 2 },
    { groupKey: null, count: 3 },
    { groupKey: "shopee", count: 1 },
  ]);
  assert.equal(t.total, 6);
  assert.deepEqual(t.groups, [
    { key: "company_profile", count: 0 },
    { key: "brand", count: 2 },
    { key: "policy", count: 0 },
  ]);
  assert.deepEqual(HUB_GROUPS.market, ["shopee", "tiktok", "metric", "ai", "others"]);
});

// ---------- Form Thêm / Sửa ----------

test("form: Bộ phận mặc định Tất cả bộ phận; Nhóm bắt buộc và chỉ nhận nhóm của đúng tab", () => {
  const link = [{ url: "https://drive.google.com/x" }];
  const ok = companyInfoInput.safeParse({ kind: "PROFILE", groupKey: "company_profile", name: "Hồ sơ", ownerId: "u", links: link });
  assert.ok(ok.success);
  assert.equal(ok.data.department, "all");
  const noGroup = companyInfoInput.safeParse({ kind: "PROFILE", name: "Hồ sơ", ownerId: "u", links: link });
  assert.equal(!noGroup.success && firstIssueCode(noGroup.error), "groupRequired");
  const otherTab = templateInput.safeParse({ name: "A", kind: "SOP", groupKey: "brand", serviceGroup: "L", ownerId: "u", links: link });
  assert.equal(!otherTab.success && firstIssueCode(otherTab.error), "groupRequired");
  const badDept = trainingInput.safeParse({ topic: "A", groupKey: "os_guide", department: "marketing", content: "x" });
  assert.equal(!badDept.success && firstIssueCode(badDept.error), "departmentInvalid");
  const mk = marketUpdateInput.safeParse({ issueDate: "2026-12-01", topic: "A", category: "MICRO", groupKey: "others", department: "fin", links: link });
  assert.ok(mk.success);
  assert.equal(mk.data.department, "fin");
});
