import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assignmentRowIssues,
  canViewEmployee,
  cellKey,
  cellsWithKeptScope,
  canViewSensitive,
  clampPage,
  diffSnapshots,
  EMPLOYEE_FIELD_LABEL,
  HIDDEN_HISTORY_FIELDS,
  filterEmployees,
  filterSensitive,
  flattenTree,
  foldText,
  formatDay,
  groupAssignmentRows,
  latestContract,
  normalizeEmail,
  parseYmd,
  seedWorkEmail,
  splitAssignmentRows,
  toYmd,
  VISIBLE_CATALOG_KINDS,
  withDescendants,
  wouldCreateCycle,
  type FilterableEmployee,
} from "./hr-model";

test("wouldCreateCycle: trực tiếp, gián tiếp, chính mình", () => {
  // A quản lý B, B quản lý C (parentOf = quản lý của từng người)
  const parentOf = new Map<string, string | null>([
    ["A", null],
    ["B", "A"],
    ["C", "B"],
  ]);
  assert.equal(wouldCreateCycle("A", "B", parentOf), true); // B quản lý A khi A đang quản lý B
  assert.equal(wouldCreateCycle("A", "C", parentOf), true); // gián tiếp
  assert.equal(wouldCreateCycle("A", "A", parentOf), true);
  assert.equal(wouldCreateCycle("C", "A", parentOf), false);
  assert.equal(wouldCreateCycle("B", null, parentOf), false);
});

test("wouldCreateCycle: dữ liệu cũ có vòng không treo", () => {
  const parentOf = new Map<string, string | null>([
    ["X", "Y"],
    ["Y", "X"],
    ["Z", null],
  ]);
  assert.equal(wouldCreateCycle("Z", "X", parentOf), false);
});

test("withDescendants: gồm phòng con nhiều cấp", () => {
  const parentOf = new Map<string, string | null>([
    ["root", null],
    ["a", "root"],
    ["b", "a"],
    ["other", null],
  ]);
  assert.deepEqual([...withDescendants(["root"], parentOf)].sort(), ["a", "b", "root"]);
  assert.deepEqual([...withDescendants(["a"], parentOf)].sort(), ["a", "b"]);
});

test("flattenTree: cha trước con, có độ sâu", () => {
  const out = flattenTree([
    { id: "b", parentId: "a", name: "B", sortOrder: 0 },
    { id: "a", parentId: null, name: "A", sortOrder: 0 },
    { id: "c", parentId: null, name: "C", sortOrder: 1 },
  ]);
  assert.deepEqual(
    out.map((n) => [n.id, n.depth]),
    [
      ["a", 0],
      ["b", 1],
      ["c", 0],
    ],
  );
});

test("latestContract: ngày bắt đầu mới nhất", () => {
  const c = (id: string, start: string, created = "2026-01-01") => ({
    id,
    startDate: new Date(start),
    createdAt: new Date(created),
  });
  assert.equal(latestContract([c("1", "2025-01-01"), c("2", "2026-01-01"), c("3", "2024-06-01")])?.id, "2");
  assert.equal(latestContract([c("1", "2026-01-01", "2026-01-01"), c("2", "2026-01-01", "2026-02-01")])?.id, "2");
  assert.equal(latestContract([]), null);
});

test("quyền xem: NV thường không thấy nghỉ việc, chỉ chính chủ thấy dữ liệu nhạy cảm", () => {
  const staff = { userId: "u1", canManage: false };
  const hr = { userId: "hr", canManage: true };
  assert.equal(canViewEmployee(staff, { status: "RESIGNED", userId: "u2" }), false);
  assert.equal(canViewEmployee(staff, { status: "ACTIVE", userId: "u2" }), true);
  assert.equal(canViewEmployee(hr, { status: "RESIGNED", userId: "u2" }), true);
  assert.equal(canViewSensitive(staff, { userId: "u2" }), false);
  assert.equal(canViewSensitive(staff, { userId: "u1" }), true);
  assert.equal(canViewSensitive(staff, { userId: null }), false);
  assert.equal(canViewSensitive(hr, { userId: null }), true);
});

test("filterSensitive: bỏ hẳn trường nhạy cảm khi không có quyền", () => {
  const detail = { id: "e1", fullName: "A", personal: { idNumber: "123" }, contracts: [1], history: [2] };
  const hidden = filterSensitive(detail, false);
  assert.deepEqual(Object.keys(hidden).sort(), ["fullName", "id"]);
  assert.equal(JSON.stringify(hidden).includes("123"), false);
  assert.deepEqual(filterSensitive(detail, true), detail);
});

test("diffSnapshots: mỗi trường đổi 1 dòng, rỗng = trống", () => {
  const out = diffSnapshots(
    { manager: "A", idNumber: "111", address: "" },
    { manager: "B", idNumber: "222", address: null },
    { manager: "Quản lý trực tiếp", idNumber: "Số CCCD" },
    new Set(["idNumber"]),
  );
  assert.deepEqual(out, [
    { field: "Quản lý trực tiếp", oldValue: "A", newValue: "B", isSensitive: false },
    { field: "Số CCCD", oldValue: "111", newValue: "222", isSensitive: true },
  ]);
});

// ---------- Phân công: dòng nhiều ngành (OGS-94) ----------

const names = {
  channel: (id: string) => ({ shopee: "Shopee", tiktok: "Tiktok" })[id] ?? id,
  industry: (id: string) => ({ fmcg: "FMCG", beauty: "Beauty", remaining: "Remaining" })[id] ?? id,
};

test("groupAssignmentRows: hồ sơ cũ 1 ngành/dòng → gộp cặp cùng kênh + vai trò (AC4)", () => {
  const cells = [
    { channelId: "shopee", industryId: "fmcg", role: "OWNER" as const },
    { channelId: "tiktok", industryId: "fmcg", role: "OWNER" as const },
    { channelId: "shopee", industryId: "beauty", role: "OWNER" as const },
    { channelId: "shopee", industryId: "remaining", role: "SUPPORT" as const },
  ];
  assert.deepEqual(groupAssignmentRows(cells), [
    { channelId: "shopee", industryIds: ["fmcg", "beauty"], role: "OWNER" },
    { channelId: "tiktok", industryIds: ["fmcg"], role: "OWNER" },
    { channelId: "shopee", industryIds: ["remaining"], role: "SUPPORT" },
  ]);
  assert.deepEqual(groupAssignmentRows([]), []);
});

test("splitAssignmentRows → groupAssignmentRows: lưu rồi mở lại vẫn đủ ngành (AC1)", () => {
  const rows = [{ channelId: "shopee", industryIds: ["fmcg", "beauty"], role: "OWNER" as const }];
  const cells = splitAssignmentRows(rows);
  assert.deepEqual(cells, [
    { channelId: "shopee", industryId: "fmcg", role: "OWNER" },
    { channelId: "shopee", industryId: "beauty", role: "OWNER" },
  ]);
  assert.deepEqual(groupAssignmentRows(cells), rows);
});

test("assignmentRowIssues: báo đủ mọi ngành đã có owner người khác, đúng dòng (AC2)", () => {
  const rows = [
    { channelId: "tiktok", industryIds: ["fmcg"], role: "OWNER" as const },
    { channelId: "shopee", industryIds: ["fmcg", "beauty", "remaining"], role: "OWNER" as const },
  ];
  const owners = [
    { channelId: "shopee", industryId: "beauty", employeeId: "B", fullName: "Nguyễn B" },
    { channelId: "shopee", industryId: "remaining", employeeId: "C", fullName: "Trần C" },
    { channelId: "shopee", industryId: "fmcg", employeeId: "A", fullName: "Lê A" }, // chính hồ sơ đang sửa
  ];
  assert.deepEqual(assignmentRowIssues(rows, owners, "A", names), [
    [],
    ["Beauty trên Shopee đã có owner: Nguyễn B", "Remaining trên Shopee đã có owner: Trần C"],
  ]);
  // NV mới (chưa có id): cả FMCG cũng trùng.
  assert.equal(assignmentRowIssues(rows, owners, null, names)[1].length, 3);
  // Vai trò Support thì không vướng luật owner.
  assert.deepEqual(assignmentRowIssues([{ ...rows[1], role: "SUPPORT" }], owners, "A", names), [[]]);
});

test("assignmentRowIssues: dòng không ngành hợp lệ (OGS-140), dòng chưa chọn kênh bỏ qua, cặp trùng giữa 2 dòng", () => {
  const rows = [
    { channelId: "shopee", industryIds: ["fmcg"], role: "OWNER" as const },
    { channelId: "shopee", industryIds: [], role: "SUPPORT" as const },
    { channelId: "shopee", industryIds: ["beauty", "fmcg"], role: "SUPPORT" as const },
    { channelId: "tiktok", industryIds: ["fmcg"], role: "SUPPORT" as const },
    { channelId: "", industryIds: [], role: "OWNER" as const },
    { channelId: "shopee", industryIds: [], role: "OWNER" as const },
  ];
  assert.deepEqual(assignmentRowIssues(rows, [], "A", names), [
    [],
    [],
    ["Ngành FMCG trên kênh Shopee đã có ở dòng khác"],
    [],
    [],
    ["Kênh Shopee đã có dòng tất cả ngành ở dòng khác"],
  ]);
});

test("assignmentRowIssues: mỗi kênh 1 phụ trách chính cả kênh, owner theo ngành vẫn có cùng lúc (OGS-140 AC2, AC3)", () => {
  const owners = [{ channelId: "shopee", industryId: null, employeeId: "A", fullName: "Lê A" }];
  const allOwner = [{ channelId: "shopee", industryIds: [], role: "OWNER" as const }];
  // B lưu Shopee · không ngành · Phụ trách chính → lỗi dưới dòng.
  assert.deepEqual(assignmentRowIssues(allOwner, owners, "B", names), [["Kênh này đã có phụ trách chính cả kênh: Lê A"]]);
  // Chính A mở lại hồ sơ → không lỗi; B chỉ Hỗ trợ → không lỗi.
  assert.deepEqual(assignmentRowIssues(allOwner, owners, "A", names), [[]]);
  assert.deepEqual(assignmentRowIssues([{ ...allOwner[0], role: "SUPPORT" }], owners, "B", names), [[]]);
  // B lưu Shopee · Beauty · Phụ trách chính → lưu được.
  assert.deepEqual(assignmentRowIssues([{ channelId: "shopee", industryIds: ["beauty"], role: "OWNER" }], owners, "B", names), [[]]);
  // Owner theo ngành không chặn owner cả kênh.
  const beautyOwner = [{ channelId: "shopee", industryId: "beauty", employeeId: "C", fullName: "Trần C" }];
  assert.deepEqual(assignmentRowIssues(allOwner, beautyOwner, "B", names), [[]]);
});

test("splitAssignmentRows / groupAssignmentRows: dòng không ngành = 1 bản ghi cả kênh, dòng chưa chọn kênh bị bỏ (OGS-140)", () => {
  const rows = [
    { channelId: "shopee", industryIds: [], role: "OWNER" as const },
    { channelId: "", industryIds: ["fmcg"], role: "SUPPORT" as const },
    { channelId: "shopee", industryIds: ["beauty"], role: "OWNER" as const },
  ];
  const cells = splitAssignmentRows(rows);
  assert.deepEqual(cells, [
    { channelId: "shopee", industryId: null, role: "OWNER" },
    { channelId: "shopee", industryId: "beauty", role: "OWNER" },
  ]);
  // Mở lại: dòng cả kênh không gộp với dòng có ngành cùng kênh + vai trò.
  assert.deepEqual(groupAssignmentRows(cells), [rows[0], rows[2]]);
  assert.notEqual(cellKey("shopee", null), cellKey("shopee", "beauty"));
});

test("cellsWithKeptScope: giữ scope cũ theo kênh + ngành kể cả khi đổi vai trò, cặp mới để trống (AC6)", () => {
  const current = [
    { channelId: "shopee", industryId: "fmcg", scopeId: "ops" },
    { channelId: "shopee", industryId: "beauty", scopeId: null },
    { channelId: "tiktok", industryId: "fmcg", scopeId: "ads" }, // bị bỏ khi lưu
  ];
  const cells = splitAssignmentRows([{ channelId: "shopee", industryIds: ["fmcg", "beauty", "remaining"], role: "SUPPORT" }]);
  assert.deepEqual(
    cellsWithKeptScope(cells, current).map((c) => [c.industryId, c.role, c.scopeId]),
    [
      ["fmcg", "SUPPORT", "ops"],
      ["beauty", "SUPPORT", null],
      ["remaining", "SUPPORT", null],
    ],
  );
});

test("VISIBLE_CATALOG_KINDS: trang danh mục không còn Scope (AC3)", () => {
  assert.ok(!VISIBLE_CATALOG_KINDS.includes("scope"));
  assert.ok(VISIBLE_CATALOG_KINDS.includes("industry"));
});

const row = (over: Partial<FilterableEmployee> & { id: string }): FilterableEmployee & { id: string } => ({
  code: null,
  fullName: "Người",
  workEmail: null,
  status: "ACTIVE",
  departmentId: null,
  secondaryDepartmentIds: [],
  jobTitleId: null,
  levelId: null,
  contractType: null,
  assignments: [],
  ...over,
});

test("filterEmployees: lọc theo ngành vẫn hiện người phụ trách cả kênh (OGS-140 AC5)", () => {
  const rows = [
    row({ id: "all", assignments: [{ channelId: "shopee", industryId: null }] }),
    row({ id: "beauty", assignments: [{ channelId: "shopee", industryId: "beauty" }] }),
    row({ id: "fmcg", assignments: [{ channelId: "shopee", industryId: "fmcg" }] }),
    row({ id: "tiktokAll", assignments: [{ channelId: "tiktok", industryId: null }] }),
  ];
  const scope = { canManage: true, departmentIds: null };
  assert.deepEqual(filterEmployees(rows, { industryId: "beauty" }, scope).map((r) => r.id), ["all", "beauty", "tiktokAll"]);
  assert.deepEqual(filterEmployees(rows, { channelId: "shopee", industryId: "beauty" }, scope).map((r) => r.id), ["all", "beauty"]);
});

test("filterEmployees: phòng cha gồm phòng con + kênh (AC8)", () => {
  const rows = [
    row({ id: "1", departmentId: "parent", assignments: [{ channelId: "shopee", industryId: "fmcg" }] }),
    row({ id: "2", departmentId: "child", assignments: [{ channelId: "shopee", industryId: "beauty" }] }),
    row({ id: "3", departmentId: "child", assignments: [{ channelId: "tiktok", industryId: "fmcg" }] }),
    row({ id: "4", departmentId: "other", assignments: [{ channelId: "shopee", industryId: "fmcg" }] }),
  ];
  const out = filterEmployees(rows, { departmentId: "parent", channelId: "shopee" }, {
    canManage: true,
    departmentIds: new Set(["parent", "child"]),
  });
  assert.deepEqual(out.map((r) => r.id), ["1", "2"]);
});

test("filterEmployees: lọc phòng tính cả kiêm nhiệm + phòng con, mỗi người 1 dòng (OGS-21 AC3)", () => {
  const rows = [
    row({ id: "1", departmentId: "A" }),
    row({ id: "2", departmentId: "X", secondaryDepartmentIds: ["A"] }),
    row({ id: "3", departmentId: "X", secondaryDepartmentIds: ["A1", "A"] }),
    row({ id: "4", departmentId: "A1", secondaryDepartmentIds: ["A"] }),
    row({ id: "5", departmentId: "X", secondaryDepartmentIds: ["Y"] }),
    row({ id: "6", departmentId: null, secondaryDepartmentIds: ["A1"] }),
  ];
  const out = filterEmployees(rows, { departmentId: "A" }, { canManage: true, departmentIds: new Set(["A", "A1"]) });
  assert.deepEqual(out.map((r) => r.id), ["1", "2", "3", "4", "6"]);
});

test("filterEmployees: NV thường không thấy nghỉ việc, không lọc theo loại HĐ (AC1)", () => {
  const rows = [
    row({ id: "1", status: "ACTIVE", contractType: "OFFICIAL" }),
    row({ id: "2", status: "PROBATION", contractType: "PROBATION" }),
    row({ id: "3", status: "RESIGNED" }),
  ];
  const staff = filterEmployees(rows, { contractType: "OFFICIAL", status: "RESIGNED" }, { canManage: false, departmentIds: null });
  assert.deepEqual(staff.map((r) => r.id), []);
  const staffAll = filterEmployees(rows, { contractType: "OFFICIAL" }, { canManage: false, departmentIds: null });
  assert.deepEqual(staffAll.map((r) => r.id), ["1", "2"]);
  const hr = filterEmployees(rows, { contractType: "OFFICIAL" }, { canManage: true, departmentIds: null });
  assert.deepEqual(hr.map((r) => r.id), ["1"]);
});

test("filterEmployees: tìm theo tên không dấu, mã, email", () => {
  const rows = [
    row({ id: "1", fullName: "Nguyễn Văn Đức", code: "NV001", workEmail: "duc@ogs.vn" }),
    row({ id: "2", fullName: "Trần Thị B", code: "NV002", workEmail: "b@ogs.vn" }),
  ];
  const find = (q: string) => filterEmployees(rows, { q }, { canManage: true, departmentIds: null }).map((r) => r.id);
  assert.deepEqual(find("nguyen van duc"), ["1"]);
  assert.deepEqual(find("nv002"), ["2"]);
  assert.deepEqual(find("b@ogs"), ["2"]);
  assert.equal(foldText("Đặng"), "dang");
});

test("ngày: parseYmd nhận ngày sinh cũ, từ chối ngày sai", () => {
  assert.equal(toYmd(parseYmd("1985-02-28")), "1985-02-28");
  assert.equal(parseYmd("2025-02-30"), null);
  assert.equal(parseYmd("abc"), null);
  assert.equal(formatDay(parseYmd("2026-12-04")), "04/12/2026");
  assert.equal(formatDay(null), "—");
});

test("seedWorkEmail: email liên hệ → tên đăng nhập → null; bỏ email đã dùng", () => {
  assert.equal(seedWorkEmail({ username: "an", contactEmail: " An@OGS.vn " }, new Set()), "an@ogs.vn");
  assert.equal(seedWorkEmail({ username: "an@ogs.vn", contactEmail: null }, new Set()), "an@ogs.vn");
  assert.equal(seedWorkEmail({ username: "an", contactEmail: null }, new Set()), null);
  assert.equal(seedWorkEmail({ username: "an", contactEmail: "a@ogs.vn" }, new Set(["a@ogs.vn"])), null);
  assert.equal(normalizeEmail("  X@Y.Z "), "x@y.z");
});

test("clampPage", () => {
  assert.equal(clampPage(5, 30, 20), 2);
  assert.equal(clampPage(0, 30, 20), 1);
  assert.equal(clampPage(1, 0, 20), 1);
});

test("HIDDEN_HISTORY_FIELDS: ẩn dòng lịch sử Trưởng phòng, các trường khác vẫn hiện (OGS-95)", () => {
  assert.deepEqual([...HIDDEN_HISTORY_FIELDS], [EMPLOYEE_FIELD_LABEL.headOf]);
  assert.ok(!HIDDEN_HISTORY_FIELDS.includes(EMPLOYEE_FIELD_LABEL.department));
  assert.ok(!HIDDEN_HISTORY_FIELDS.includes(EMPLOYEE_FIELD_LABEL.secondaryDepartments));
});
