import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assigneeKindStorageKey,
  collapsedKindsStorageKey,
  countByWorkKind,
  defaultAssigneeKind,
  donePercent,
  filterByAssigneeKind,
  matchesAssigneeKind,
  needsStaffInDevSpaceWarning,
  parseAssigneeKind,
  resolveAssigneeKind,
  showAssigneeKindSwitch,
  splitByWorkKind,
  staffCanSeeWork,
  staffVisibleWorkWhere,
  workKindOf,
  workKindWhere,
} from "./work-kind-model";

const agents = new Set(["bot-dev", "bot-po"]);
const items = [
  { id: "1", assigneeId: "toan" },
  { id: "2", assigneeId: "bot-dev" },
  { id: "3", assigneeId: null },
  { id: "4", assigneeId: "bot-po" },
  { id: "5", assigneeId: "admin-an" },
];
const kindOf = (i: { assigneeId: string | null }) => workKindOf(i.assigneeId, agents);

test("phân loại theo người làm: agent → Agent AI; người thật / Admin / chưa có người làm → Người", () => {
  assert.equal(workKindOf("bot-dev", agents), "agent");
  assert.equal(workKindOf("toan", agents), "people");
  assert.equal(workKindOf("admin-an", agents), "people");
  assert.equal(workKindOf(null, agents), "people");
  assert.equal(workKindOf(undefined, agents), "people");
});

test("đếm, chia nhóm, lọc theo chế độ", () => {
  assert.deepEqual(countByWorkKind(items, kindOf), { people: 3, agent: 2, all: 5 });
  const groups = splitByWorkKind(items, kindOf);
  assert.deepEqual(groups.people.map((i) => i.id), ["1", "3", "5"]);
  assert.deepEqual(groups.agent.map((i) => i.id), ["2", "4"]);
  assert.deepEqual(filterByAssigneeKind(items, "agent", kindOf).map((i) => i.id), ["2", "4"]);
  assert.deepEqual(filterByAssigneeKind(items, "people", kindOf).map((i) => i.id), ["1", "3", "5"]);
  assert.equal(filterByAssigneeKind(items, "all", kindOf).length, 5);
  assert.equal(matchesAssigneeKind("all", "agent"), true);
  assert.equal(matchesAssigneeKind("people", "agent"), false);
});

test("khoá lưu lựa chọn theo người dùng + trang (+ space); thu gọn lưu cạnh đó", () => {
  assert.equal(assigneeKindStorageKey("u1", "backlog", "s1"), "ogs:assignee-kind:u1:backlog:s1");
  assert.equal(assigneeKindStorageKey("u1", "team-week"), "ogs:assignee-kind:u1:team-week");
  assert.notEqual(assigneeKindStorageKey("u1", "board", "s1"), assigneeKindStorageKey("u1", "backlog", "s1"));
  assert.equal(collapsedKindsStorageKey("u1", "board", "s1"), "ogs:assignee-kind:u1:board:s1:collapsed");
});

test("mặc định: Admin ở space phát triển → Tất cả, còn lại → Người", () => {
  assert.equal(defaultAssigneeKind({ isAdmin: true, isDevSpace: true }), "all");
  assert.equal(defaultAssigneeKind({ isAdmin: true, isDevSpace: false }), "people");
  assert.equal(defaultAssigneeKind({ isAdmin: false, isDevSpace: true }), "people");
});

test("bộ chuyển: Admin luôn thấy; nhân viên chỉ khi có việc agent liên quan; không thấy → luôn Người", () => {
  assert.equal(showAssigneeKindSwitch({ isAdmin: true, agentCount: 0 }), true);
  assert.equal(showAssigneeKindSwitch({ isAdmin: false, agentCount: 0 }), false);
  assert.equal(showAssigneeKindSwitch({ isAdmin: false, agentCount: 1 }), true);
  assert.equal(resolveAssigneeKind("agent", "all", true), "agent");
  assert.equal(resolveAssigneeKind("lung-tung", "all", true), "all");
  assert.equal(resolveAssigneeKind(null, "people", true), "people");
  assert.equal(resolveAssigneeKind("agent", "all", false), "people");
  assert.equal(parseAssigneeKind("all"), "all");
  assert.equal(parseAssigneeKind(3), null);
});

test("điều kiện truy vấn: Người gồm việc chưa có người làm; Agent AI theo id bot", () => {
  assert.deepEqual(workKindWhere("agent", ["b"]), { assigneeId: { in: ["b"] } });
  assert.deepEqual(workKindWhere("people", ["b"]), { OR: [{ assigneeId: null }, { assigneeId: { notIn: ["b"] } }] });
  assert.deepEqual(workKindWhere("people", []), {});
  assert.deepEqual(workKindWhere("agent", []), { assigneeId: { in: [] } });
});

test("việc nhân viên được thấy: Admin không lọc; nhân viên thấy việc agent mình phụ trách / duyệt", () => {
  assert.deepEqual(staffVisibleWorkWhere({ userId: "u", isAdmin: true }, ["b"]), {});
  assert.deepEqual(staffVisibleWorkWhere({ userId: "u", isAdmin: false }, []), {});
  assert.deepEqual(staffVisibleWorkWhere({ userId: "u", isAdmin: false }, ["b"]), {
    OR: [
      { assigneeId: null },
      { assigneeId: { notIn: ["b"] } },
      { managerId: "u" },
      { reviewerId: "u" },
      { planReviewedById: "u" },
    ],
  });
});

test("cảnh báo tạo việc trong space phát triển: chỉ khi người làm là nhân viên", () => {
  const base = { isDevSpace: true, agentIds: agents, adminIds: new Set(["admin-an"]) };
  assert.equal(needsStaffInDevSpaceWarning({ ...base, assigneeId: "toan" }), true);
  assert.equal(needsStaffInDevSpaceWarning({ ...base, assigneeId: "bot-dev" }), false);
  assert.equal(needsStaffInDevSpaceWarning({ ...base, assigneeId: "admin-an" }), false);
  assert.equal(needsStaffInDevSpaceWarning({ ...base, assigneeId: null }), false);
  assert.equal(needsStaffInDevSpaceWarning({ ...base, isDevSpace: false, assigneeId: "toan" }), false);
});

test("% hoàn thành", () => {
  assert.equal(donePercent(1, 3), 33);
  assert.equal(donePercent(0, 0), null);
});

test("lọc trong bộ nhớ (dữ liệu cache dùng chung): nhân viên chỉ thấy việc agent mình phụ trách / duyệt", () => {
  const staff = { userId: "toan", isAdmin: false };
  assert.equal(staffCanSeeWork(staff, agents, { assigneeId: "bot-dev" }), false);
  assert.equal(staffCanSeeWork(staff, agents, { assigneeId: "bot-dev", managerId: "toan" }), true);
  assert.equal(staffCanSeeWork(staff, agents, { assigneeId: "bot-dev", reviewerId: "toan" }), true);
  assert.equal(staffCanSeeWork(staff, agents, { assigneeId: "bot-dev", planReviewedById: "toan" }), true);
  assert.equal(staffCanSeeWork(staff, agents, { assigneeId: "toan" }), true);
  assert.equal(staffCanSeeWork(staff, agents, { assigneeId: null }), true);
  assert.equal(staffCanSeeWork({ userId: "an", isAdmin: true }, agents, { assigneeId: "bot-dev" }), true);
});

test("OGS-315: Việc Dev/Agent = space phát triển HOẶC người làm agent (kể cả việc space phát triển giao người thật)", async () => {
  const { devAgentKindOf, sameSpaceKey } = await import("./work-kind-model");
  assert.equal(devAgentKindOf({ assigneeId: "bot-dev", spaceKey: "EXC" }, agents, "OGS"), "agent");
  assert.equal(devAgentKindOf({ assigneeId: "toan", spaceKey: "OGS" }, agents, "OGS"), "agent");
  assert.equal(devAgentKindOf({ assigneeId: null, spaceKey: "ogs " }, agents, "OGS"), "agent");
  assert.equal(devAgentKindOf({ assigneeId: "toan", spaceKey: "EXC" }, agents, "OGS"), "people");
  assert.equal(devAgentKindOf({ assigneeId: "toan", spaceKey: "OGS" }, agents, null), "people");
  assert.equal(sameSpaceKey(null, "OGS"), false);
});

test("OGS-315: trang Việc của tôi mặc định Người cho mọi người, kể cả Admin ở space phát triển", () => {
  assert.equal(defaultAssigneeKind({ isAdmin: true, isDevSpace: true }, "my-tasks"), "people");
  assert.equal(defaultAssigneeKind({ isAdmin: false, isDevSpace: false }, "my-tasks"), "people");
  // Trang khác giữ luật cũ.
  assert.equal(defaultAssigneeKind({ isAdmin: true, isDevSpace: true }, "backlog"), "all");
  // Lựa chọn đã lưu thắng mặc định (người đã chọn "Tất cả" giữ nguyên).
  assert.equal(resolveAssigneeKind("all", defaultAssigneeKind({ isAdmin: true, isDevSpace: false }, "my-tasks"), true), "all");
});
