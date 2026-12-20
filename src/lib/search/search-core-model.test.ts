import { test } from "node:test";
import assert from "node:assert/strict";
import {
  customerScopeWhere,
  exactCodeFilter,
  parseSearchType,
  searchGroupWhere,
  textMatchWhere,
  toSearchApiResponse,
  workPermissionWhere,
} from "@/lib/search/search-core-model";
import { canSearch, escapeLikePattern, foldSearchText, normalizeSearchQuery, rankSearchHits, SEARCH_QUERY_MAX, type SearchGroup } from "@/lib/search/global-search-model";
import { customerViewWhere, type WorkViewScope } from "@/lib/tasks/work-view-model";
import { privateWorkWhere } from "@/lib/private-work-model";

// Bộ chạy điều kiện Prisma tối giản (AND / OR / in / so bằng / quan hệ `is`) — đủ để kiểm điều kiện ghép ra lọc đúng dòng.
type Row = Record<string, unknown>;
function matches(row: Row | null | undefined, where: unknown): boolean {
  if (!where || typeof where !== "object") return true;
  if (!row) return false;
  for (const [key, cond] of Object.entries(where as Record<string, unknown>)) {
    if (key === "AND") {
      if (!(cond as unknown[]).every((w) => matches(row, w))) return false;
    } else if (key === "OR") {
      if (!(cond as unknown[]).some((w) => matches(row, w))) return false;
    } else if (cond !== null && typeof cond === "object" && "in" in cond) {
      if (!(cond as { in: unknown[] }).in.includes(row[key])) return false;
    } else if (cond !== null && typeof cond === "object" && "is" in cond) {
      if (!matches(row[key] as Row | null, (cond as { is: unknown }).is)) return false;
    } else if (row[key] !== cond) {
      return false;
    }
  }
  return true;
}

// ---------- Chuẩn hoá q ----------

test("normalizeSearchQuery: bỏ khoảng trắng hai đầu, gộp dấu rời (NFC), cắt 100 ký tự", () => {
  assert.equal(normalizeSearchQuery("  khach hang  "), "khach hang");
  assert.equal(normalizeSearchQuery("Kha\u0301ch"), "Khách");
  assert.equal(normalizeSearchQuery("x".repeat(250)).length, SEARCH_QUERY_MAX);
  assert.equal(SEARCH_QUERY_MAX, 100);
  assert.equal(canSearch(normalizeSearchQuery(" a ")), false);
  assert.equal(canSearch(normalizeSearchQuery("ab")), true);
});

test("foldSearchText: bỏ dấu tiếng Việt + chữ thường (cùng ý hàm SQL ogs_search_norm)", () => {
  assert.equal(foldSearchText("Khách Hàng ABC"), "khach hang abc");
  assert.equal(foldSearchText("Đà Nẵng"), "da nang");
  assert.equal(foldSearchText("Ổn định Ưu tiên"), "on dinh uu tien");
});

test("rankSearchHits: gõ không dấu vẫn xếp tên bắt đầu bằng từ khoá lên trước", () => {
  const hits = [
    { id: "1", title: "Công ty Khách hàng", exact: false },
    { id: "2", title: "Khách hàng ABC", exact: false },
  ];
  assert.deepEqual(
    rankSearchHits(hits, "khach hang").map((h) => h.id),
    ["2", "1"],
  );
});

// ---------- Escape ký tự đại diện ----------

test("escapeLikePattern: % _ \\ được escape, chữ thường giữ nguyên", () => {
  assert.equal(escapeLikePattern("50%"), "50\\%");
  assert.equal(escapeLikePattern("a_b"), "a\\_b");
  assert.equal(escapeLikePattern("c:\\x"), "c:\\\\x");
  assert.equal(escapeLikePattern("khách hàng"), "khách hàng");
  assert.equal(escapeLikePattern("%_"), "\\%\\_");
});

// ---------- Kiểm type ----------

test("parseSearchType: thiếu / rỗng / all → 4 nhóm; từng loại → 1 nhóm; giá trị lạ → null (422)", () => {
  assert.deepEqual(parseSearchType(null)?.groups, ["customer", "deal", "project", "task"]);
  assert.deepEqual(parseSearchType("")?.groups, ["customer", "deal", "project", "task"]);
  assert.equal(parseSearchType("all")?.type, "all");
  assert.deepEqual(parseSearchType("client")?.groups, ["customer"]);
  assert.deepEqual(parseSearchType("deal")?.groups, ["deal"]);
  assert.deepEqual(parseSearchType("project")?.groups, ["project"]);
  assert.deepEqual(parseSearchType(" Task ")?.groups, ["task"]);
  assert.equal(parseSearchType("abc"), null);
  assert.equal(parseSearchType("clients"), null);
  assert.equal(parseSearchType("label"), null);
});

// ---------- Ghép điều kiện quyền ----------

const staffA: WorkViewScope = { kind: "limited", userId: "staff-a", groups: ["staff"], clientTeamIds: ["team-a"], internalTeamIds: [], ownTeamId: "team-a" };

test("khách (AC2): Staff nhóm A chỉ ra khách nhóm A, dòng và số đếm cùng điều kiện", () => {
  const rows: Row[] = [
    { id: "c-a", spaceId: "crm", teamId: "team-a", ownerId: null },
    { id: "c-b", spaceId: "crm", teamId: "team-b", ownerId: null },
    { id: "c-own", spaceId: "crm", teamId: "team-b", ownerId: "staff-a" },
    { id: "c-other-space", spaceId: "crm-2", teamId: "team-a", ownerId: null },
  ];
  const matchIds = ["c-a", "c-b", "c-own", "c-other-space"];
  const where = searchGroupWhere(customerScopeWhere(["crm"], customerViewWhere(staffA)), textMatchWhere(matchIds));
  assert.deepEqual(
    rows.filter((r) => matches(r, where)).map((r) => r.id),
    ["c-a", "c-own"],
  );
  // CEO (all): mọi khách của space CRM xem được.
  const ceo = searchGroupWhere(customerScopeWhere(["crm"], customerViewWhere({ kind: "all" })), textMatchWhere(matchIds));
  assert.equal(rows.filter((r) => matches(r, ceo)).length, 3);
  // Không khớp chữ → không ra, kể cả có quyền.
  const none = searchGroupWhere(customerScopeWhere(["crm"], customerViewWhere(staffA)), textMatchWhere([]));
  assert.equal(rows.filter((r) => matches(r, none)).length, 0);
});

test("việc (AC3): việc Riêng tư của X — CEO / người khác / bot không thấy, X thấy", () => {
  const rows: Row[] = [
    { id: "t-private", isPrivate: true, reporterId: "x", parentId: null, parent: null },
    { id: "t-public", isPrivate: false, reporterId: "x", parentId: null, parent: null },
    { id: "t-child", isPrivate: false, reporterId: "y", parentId: "t-private", parent: { id: "t-private", isPrivate: true, reporterId: "x", parentId: null } },
  ];
  const ids = rows.map((r) => r.id as string);
  // CEO: lớp quyền thường không giới hạn ({}), chỉ còn bộ lọc Riêng tư.
  const seen = (viewer: Parameters<typeof privateWorkWhere>[0]) =>
    rows
      .filter((r) => matches(r, searchGroupWhere(workPermissionWhere({ readable: {}, hrFin: {}, privacy: privateWorkWhere(viewer) }), textMatchWhere(ids))))
      .map((r) => r.id);
  assert.deepEqual(seen({ kind: "user", userId: "ceo" }), ["t-public"]);
  assert.deepEqual(seen({ kind: "user", userId: "y" }), ["t-public"]);
  assert.deepEqual(seen({ kind: "agent" }), ["t-public"]);
  assert.deepEqual(seen({ kind: "user", userId: "x" }), ["t-private", "t-public", "t-child"]);
});

test("workPermissionWhere: AND đủ 3 lớp (quyền xem, HR & FIN, Riêng tư) — không lớp nào bị bỏ", () => {
  const readable = { spaceId: "s1" };
  const hrFin = { opsGroup: null };
  const privacy = privateWorkWhere({ kind: "user", userId: "u" });
  const where = workPermissionWhere({ readable, hrFin, privacy });
  assert.deepEqual(where, { AND: [readable, hrFin, privacy] });
  const row = { id: "t", spaceId: "s1", opsGroup: null, isPrivate: false, reporterId: "z", parentId: null };
  assert.equal(matches(row, where), true);
  assert.equal(matches({ ...row, spaceId: "s2" }, where), false);
  assert.equal(matches({ ...row, opsGroup: "HR" }, where), false);
  assert.equal(matches({ ...row, isPrivate: true }, where), false);
});

test("textMatchWhere: khớp chữ HOẶC đúng mã; searchGroupWhere luôn AND với phạm vi", () => {
  const where = searchGroupWhere<Row>({ spaceId: "s1" }, textMatchWhere<Row>(["a"], [{ taskCode: "TASK-0007" }]));
  assert.equal(matches({ id: "a", spaceId: "s1", taskCode: null }, where), true);
  assert.equal(matches({ id: "b", spaceId: "s1", taskCode: "TASK-0007" }, where), true);
  assert.equal(matches({ id: "b", spaceId: "s2", taskCode: "TASK-0007" }, where), false);
  assert.equal(matches({ id: "c", spaceId: "s1", taskCode: null }, where), false);
});

test("exactCodeFilter: từ khoá có % _ \\ so đúng từng ký tự (không ILIKE) — mục 9; còn lại không phân biệt hoa thường", () => {
  assert.deepEqual(exactCodeFilter("CUS001"), { equals: "CUS001", mode: "insensitive" });
  assert.deepEqual(exactCodeFilter("prj12"), { equals: "prj12", mode: "insensitive" });
  for (const q of ["%%", "CUS00_", "cus%", "a\\b", "A_"]) {
    const f = exactCodeFilter(q);
    assert.deepEqual(f, { equals: q }, q);
    assert.equal("mode" in f, false, `${q}: không được dùng mode insensitive (Prisma → ILIKE không escape)`);
  }
});

// ---------- JSON API ----------

test("toSearchApiResponse: snake_case, chỉ nhóm được hỏi, nhóm rỗng vẫn có total 0", () => {
  const groups: SearchGroup[] = [
    {
      key: "customer",
      label: "Khách",
      total: 3,
      hits: [{ id: "c1", title: "Khách hàng ABC", code: "CUS001", oldCode: null, meta: "Clients", href: "/spaces/s/customers/c1", exact: false }],
    },
  ];
  assert.deepEqual(toSearchApiResponse(["customer"], groups), {
    clients: { total: 3, items: [{ id: "c1", title: "Khách hàng ABC", code: "CUS001", old_code: null, subtitle: "Clients", link: "/spaces/s/customers/c1" }] },
  });
  const all = toSearchApiResponse(["customer", "deal", "project", "task"], []);
  assert.deepEqual(Object.keys(all), ["clients", "deals", "projects", "tasks"]);
  assert.deepEqual(all.tasks, { total: 0, items: [] });
});
