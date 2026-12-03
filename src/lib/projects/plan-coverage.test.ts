// node:test — chạy: npx tsx --test src/lib/projects/plan-coverage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { movesToAgentDev, openTaskCount, openTaskCounts, PLAN_BOT_ASSIGNED_WHERE, planCoverage, showsCoverage } from "@/lib/projects/plan-coverage";

const targets = [
  { id: "t1", name: "Người đăng ký" },
  { id: "t2", name: "Doanh thu" },
  { id: "t3", name: "Đối tác" },
];

test("planCoverage ghép mỗi chỉ tiêu với các epic phục vụ, theo thứ tự nhóm", () => {
  const groups = [
    { id: "e1", targetIds: ["t1"] },
    { id: "e2", targetIds: ["t1", "t2"] },
    { id: "e3", targetIds: [] },
  ];
  const c = planCoverage(targets, groups);
  assert.deepEqual(
    c.items.map((i) => [i.target.id, i.epics.map((e) => e.id)]),
    [
      ["t1", ["e1", "e2"]],
      ["t2", ["e2"]],
      ["t3", []],
    ],
  );
  assert.equal(c.covered, 2);
  assert.equal(c.total, 3);
  assert.deepEqual(c.uncovered.map((t) => t.id), ["t3"]);
});

test("planCoverage bỏ qua id chỉ tiêu lạ, epic ghi trùng chỉ tiêu chỉ tính 1 lần", () => {
  const c = planCoverage(targets, [{ id: "e1", targetIds: ["t2", "t2", "deleted"] }]);
  assert.deepEqual(c.items[1].epics.map((e) => e.id), ["e1"]);
  assert.equal(c.covered, 1);
  assert.deepEqual(c.uncovered.map((t) => t.id), ["t1", "t3"]);
});

test("planCoverage không có chỉ tiêu / không có epic", () => {
  assert.deepEqual(planCoverage([], [{ id: "e1", targetIds: ["t1"] }]), { items: [], covered: 0, total: 0, uncovered: [] });
  const none = planCoverage(targets, []);
  assert.equal(none.covered, 0);
  assert.equal(none.uncovered.length, 3);
});

test("planCoverage không sửa mảng gốc", () => {
  const groups = [{ id: "e1", targetIds: ["t1"] }];
  const snapshot = JSON.stringify({ targets, groups });
  planCoverage(targets, groups);
  assert.equal(JSON.stringify({ targets, groups }), snapshot);
});

test("showsCoverage: có plan, hoặc đã có epic gắn chỉ tiêu", () => {
  assert.equal(showsCoverage(null, []), false);
  assert.equal(showsCoverage(null, [{ id: "e1", targetIds: [] }]), false);
  assert.equal(showsCoverage(null, [{ id: "e1", targetIds: ["t1"] }]), true);
  assert.equal(showsCoverage("dang-len-plan", []), true);
  assert.equal(showsCoverage("da-duyet", [{ id: "e1", targetIds: [] }]), true);
});

test("openTaskCount chỉ đếm việc chưa DONE giao cho bot — việc giao người / chưa giao giữ nguyên", () => {
  const bot = { isAgent: true };
  const person = { isAgent: false };
  const groups = [
    { tasks: [{ status: "TODO", assignee: bot }, { status: "DONE", assignee: bot }, { status: "IN_PROGRESS", assignee: person }] },
    { tasks: [] },
    { tasks: [{ status: "IN_REVIEW", assignee: bot }, { status: "TODO", assignee: null }, { status: "DONE", assignee: null }] },
    { tasks: [{ status: "TODO", assignee: {} }] }, // không rõ là bot → coi như người
  ];
  assert.equal(openTaskCount(groups), 2);
  assert.deepEqual(openTaskCounts(groups), { agent: 2, people: 3, human: 0 });
  assert.equal(openTaskCount([]), 0);
  assert.deepEqual(openTaskCounts([]), { agent: 0, people: 0, human: 0 });
});

test("movesToAgentDev / PLAN_BOT_ASSIGNED_WHERE: duyệt plan chỉ chuyển việc giao bot (người được giao có agent_token)", () => {
  assert.equal(movesToAgentDev({ status: "TODO", assignee: { isAgent: true } }), true);
  assert.equal(movesToAgentDev({ status: "DONE", assignee: { isAgent: true } }), false);
  assert.equal(movesToAgentDev({ status: "TODO", assignee: { isAgent: false } }), false);
  assert.equal(movesToAgentDev({ status: "TODO", assignee: null }), false);
  // markSpecReady lọc cùng phép thử (assignee có agent_token) — chưa giao (assignee null) không khớp `is`.
  assert.deepEqual(PLAN_BOT_ASSIGNED_WHERE, { assignee: { is: { agentTokens: { some: {} } } } });
});

test("openTaskCounts: việc Cần người (kể cả giao bot) tách riêng, không tính là chuyển cho Agent Dev", () => {
  const groups = [
    {
      tasks: [
        { status: "TODO", assignee: { isAgent: true }, needsHuman: true },
        { status: "DONE", assignee: null, needsHuman: true },
        { status: "TODO", assignee: { isAgent: true }, needsHuman: false },
        { status: "TODO", assignee: null },
      ],
    },
  ];
  assert.deepEqual(openTaskCounts(groups), { agent: 1, people: 1, human: 1 });
  assert.equal(movesToAgentDev({ status: "TODO", assignee: { isAgent: true }, needsHuman: true }), false);
});
