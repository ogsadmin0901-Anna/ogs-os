import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FIN_CREATOR_UI_PERMISSIONS,
  finCreatorAllows,
  finCreatorItemWhere,
  isFinCreatorScope,
  isOwnFinCreatorItem,
  isSelf,
  withoutSelf,
  workItemIdOfSpacePath,
  type FinCreatorItemFacts,
} from "./fin-creator-model";
import { defaultRolePermissions } from "@/lib/space-permissions";
import { allowedAreas, isFinanceCreator } from "./task-area-model";
import { canViewWorkItem, workViewScopeOf, type ViewItemFacts, type ViewerFacts } from "./work-view-model";

// OGS-235 — tài khoản GIẢ vai Tài chính & Nhân sự (v63_finppl), không là thành viên space HR & FIN "FIN".
const viewer = (roleKeys: string[], extra: Partial<ViewerFacts> = {}): ViewerFacts => ({
  userId: "sang",
  isAdmin: false,
  isBot: false,
  roleKeys,
  teamId: null,
  managedTeamIds: [],
  ...extra,
});
const FINPPL = viewer(["v63_finppl"]);
const FIN = viewer(["v63_fin"]);
const PPL = viewer(["v63_ppl"]);
const STAFF = viewer(["v63_staff"]);
const MGR = viewer(["v63_mgr"]);
const CEO = viewer(["v63_ceo"]);
const ADMIN = viewer([], { isAdmin: true });

test("AC1 / AC2: chỉ nhóm Tài chính (Finance, Tài chính & Nhân sự — không CEO / Admin) được ngoại lệ tạo việc Finance không cần vào space", () => {
  assert.equal(isFinCreatorScope(workViewScopeOf(FINPPL)), true);
  assert.equal(isFinCreatorScope(workViewScopeOf(FIN)), true);
  for (const other of [PPL, STAFF, MGR, CEO, ADMIN]) assert.equal(isFinCreatorScope(workViewScopeOf(other)), false);
  assert.equal(isFinCreatorScope(undefined), false);
  // Cùng nhóm với ô "Không gian" của form (giao diện đã cho vai này chọn Finance) và với workspace của việc Clients (isFinanceCreator).
  const actor = { isAdmin: false, roleKeys: ["v63_finppl"] };
  assert.ok(allowedAreas(actor).includes("FINANCE"));
  assert.equal(isFinanceCreator(actor), true);
  // Người không có vai Tài chính: không chọn được Finance → máy chủ báo "Vai trò của bạn không được tạo việc ở Không gian này" như cũ.
  assert.ok(!allowedAreas({ isAdmin: false, roleKeys: ["v63_staff"] }).includes("FINANCE"));
  assert.ok(!allowedAreas({ isAdmin: false, roleKeys: ["v63_ppl"] }).includes("FINANCE"));
});

const facts = (over: Partial<FinCreatorItemFacts> = {}): FinCreatorItemFacts => ({
  viewerId: "sang",
  finCreator: true,
  spaceType: "HR_FIN",
  reporterId: "sang",
  area: "FINANCE",
  ...over,
});

test("AC1 / AC4: người tạo mở + sửa được việc Finance mình tạo ở space HR & FIN; không xoá / không quản trị space", () => {
  assert.equal(isOwnFinCreatorItem(facts()), true);
  assert.equal(finCreatorAllows(facts(), "space.view"), true);
  assert.equal(finCreatorAllows(facts(), "issue.edit"), true);
  assert.equal(finCreatorAllows(facts(), "issue.edit_own"), true);
  for (const key of ["issue.delete", "issue.delete_own", "space.manage", "issue.create", "sprint.manage"]) {
    assert.equal(finCreatorAllows(facts(), key), false, key);
  }
  assert.deepEqual([...FIN_CREATOR_UI_PERMISSIONS], ["space.view", "issue.edit_own"]);
});

test("AC5: KHÔNG mở việc của người khác, việc People (HR), việc ở space khác, hay khi không có nhóm Tài chính", () => {
  assert.equal(isOwnFinCreatorItem(facts({ reporterId: "an.thien" })), false);
  assert.equal(isOwnFinCreatorItem(facts({ reporterId: null })), false);
  assert.equal(isOwnFinCreatorItem(facts({ area: "PEOPLE" })), false);
  assert.equal(isOwnFinCreatorItem(facts({ area: "INTERNAL" })), false);
  assert.equal(isOwnFinCreatorItem(facts({ spaceType: "SCRUM" })), false);
  assert.equal(isOwnFinCreatorItem(facts({ finCreator: false })), false);
  // Điều kiện Prisma chỉ gồm việc do chính người xem tạo, Không gian Finance, space HR & FIN.
  assert.deepEqual(finCreatorItemWhere("sang"), {
    reporterId: "sang",
    area: "FINANCE",
    space: { OR: [{ type: "HR_FIN" }, { key: { equals: "FIN", mode: "insensitive" } }] },
  });
});

test("AC5: bảng quyền V6.3 giữ nguyên — người tạo luôn thấy việc mình tạo; vai Staff không thấy việc Finance của người khác", () => {
  const item = (over: Partial<ViewItemFacts> = {}): ViewItemFacts => ({
    area: "FINANCE",
    workspace: "finance_legal",
    assigneeId: "an.thien",
    reporterId: "sang",
    isPrivate: false,
    assigneeTeamId: null,
    reporterTeamId: null,
    customerTeamIds: [],
    customerOwnerIds: [],
    ...over,
  });
  const staff = workViewScopeOf(viewer(["v63_staff"], { userId: "staff1" }));
  assert.equal(canViewWorkItem(workViewScopeOf(FINPPL), item()), true);
  assert.equal(canViewWorkItem(staff, item()), false);
  assert.equal(canViewWorkItem(staff, item({ reporterId: "staff1" })), true);
});

test("Người làm / người được nhắc là chính người tạo — không cần là thành viên; người khác vẫn phải là thành viên", () => {
  assert.equal(isSelf("sang", "sang"), true);
  assert.equal(isSelf("sang", "an.thien"), false);
  assert.equal(isSelf("sang", null), false);
  assert.equal(isSelf("sang", ""), false);
  assert.deepEqual(withoutSelf("sang", ["sang", "an.thien"]), { others: ["an.thien"], hadSelf: true });
  assert.deepEqual(withoutSelf("sang", ["an.thien"]), { others: ["an.thien"], hadSelf: false });
  assert.deepEqual(withoutSelf("sang", undefined), { others: undefined, hadSelf: false });
});

test("Layout space chỉ mở đúng trang chi tiết việc cho người tạo không là thành viên", () => {
  assert.equal(workItemIdOfSpacePath("/spaces/s1/work-items/w1", "s1"), "w1");
  assert.equal(workItemIdOfSpacePath("/spaces/s1/work-items/w1/", "s1"), "w1");
  assert.equal(workItemIdOfSpacePath("/spaces/s1/work-items/w1/spec", "s1"), null);
  assert.equal(workItemIdOfSpacePath("/spaces/s1/board", "s1"), null);
  assert.equal(workItemIdOfSpacePath("/spaces/s1", "s1"), null);
  assert.equal(workItemIdOfSpacePath("/spaces/s2/work-items/w1", "s1"), null);
  assert.equal(workItemIdOfSpacePath(null, "s1"), null);
});

// Rework OGS-235 (Anna 24/12): vai "Thành viên" ở space HR & FIN đủ quyền tạo việc + sửa việc của mình (kể cả Người làm); Không gian
// theo vai V6.3 — chỉ Tài chính (fin, chưa chạy SQL OGS-226 file 1 + 2) thì không có People, Tài chính & Nhân sự (finppl) thì có.
test("OGS-235: Thành viên space HR & FIN mặc định tạo được việc và sửa việc của mình", () => {
  const perms = defaultRolePermissions("member", "HR_FIN");
  for (const key of ["space.view", "issue.create", "issue.edit_own", "comment.create"] as const) assert.ok(perms.includes(key), key);
  assert.ok(!perms.includes("issue.edit"), "không sửa việc người khác");
});

test("OGS-235: vai Tài chính (fin) không có Không gian People; Tài chính & Nhân sự (finppl) có", () => {
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_fin"] }), ["CLIENTS", "FINANCE", "INTERNAL"]);
  assert.deepEqual(allowedAreas({ isAdmin: false, roleKeys: ["v63_finppl"] }), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
});

test("OGS-235 lỗi 1: space Finance (mã FIN) loại CRM vẫn là nơi lưu việc Finance — ngoại lệ người tạo áp như space HR & FIN", () => {
  // Space FIN thật đang loại CRM (list_spaces 24/12) — người tạo vẫn mở / sửa được việc Finance mình tạo ở đó.
  assert.equal(isOwnFinCreatorItem(facts({ spaceType: "CRM", spaceKey: "FIN" })), true);
  assert.equal(finCreatorAllows(facts({ spaceType: "CRM", spaceKey: "fin" }), "issue.edit"), true);
  assert.equal(finCreatorAllows(facts({ spaceType: "CRM", spaceKey: "FIN" }), "issue.delete"), false);
  // Space Clients (CRM, mã khác) hay việc của người khác ở FIN: không mở.
  assert.equal(isOwnFinCreatorItem(facts({ spaceType: "CRM", spaceKey: "CRM" })), false);
  assert.equal(isOwnFinCreatorItem(facts({ spaceType: "CRM", spaceKey: "FIN", reporterId: "an.thien" })), false);
  assert.equal(isOwnFinCreatorItem(facts({ spaceType: "CRM", spaceKey: "FIN", area: "CLIENTS" })), false);
});

test("OGS-235 lỗi 1: CEO / Admin tạo được việc ở mọi Không gian (kể cả Finance)", () => {
  for (const actor of [{ isAdmin: false, roleKeys: ["v63_ceo"] }, { isAdmin: true, roleKeys: [] }]) {
    assert.deepEqual(allowedAreas(actor), ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL"]);
  }
});
