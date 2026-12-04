import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildForest,
  countDepartmentMembers,
  departmentMembers,
  departmentNamesText,
  departmentPathOf,
  departmentsLeft,
  headLabel,
  membershipOf,
  normalizeSecondaryDepartments,
  type OrgMemberInput,
} from "./org-model";

test("normalizeSecondaryDepartments: bỏ trùng + bỏ phòng chính", () => {
  assert.deepEqual(normalizeSecondaryDepartments("A", ["B", "A", "B", "C", ""]), ["B", "C"]);
  assert.deepEqual(normalizeSecondaryDepartments(null, ["B"]), ["B"]);
  // Đổi phòng chính sang 1 phòng đang kiêm nhiệm → dòng kiêm nhiệm đó bị bỏ.
  assert.deepEqual(normalizeSecondaryDepartments("B", ["B", "C"]), ["C"]);
});

test("departmentsLeft: phòng NV vừa rời (bỏ kiêm nhiệm / đổi phòng chính)", () => {
  const before = membershipOf("A", ["B", "C"]);
  assert.deepEqual(departmentsLeft(before, membershipOf("A", ["C"])), ["B"]);
  assert.deepEqual(departmentsLeft(before, membershipOf("D", ["B", "C"])), ["A"]);
  // Phòng kiêm nhiệm chuyển thành phòng chính: vẫn thuộc phòng, không rời.
  assert.deepEqual(departmentsLeft(before, membershipOf("B", ["C"])), ["A"]);
  assert.deepEqual(departmentsLeft(before, membershipOf("B", ["A", "C"])), []);
});

test("departmentNamesText + headLabel", () => {
  const names = new Map([
    ["a", "Kế toán"],
    ["b", "Bán hàng"],
  ]);
  assert.equal(departmentNamesText(["a", "b"], (id) => names.get(id)), "Bán hàng, Kế toán");
  assert.equal(departmentNamesText([], (id) => names.get(id)), null);
  assert.equal(headLabel(null), "Chưa có trưởng phòng");
  assert.equal(headLabel({ fullName: "X", status: "ACTIVE" }), "X");
  assert.equal(headLabel({ fullName: "X", status: "RESIGNED" }), "X (đã nghỉ)");
});

const m = (over: Partial<OrgMemberInput> & { id: string }): OrgMemberInput => ({
  fullName: over.id,
  status: "ACTIVE",
  departmentId: null,
  secondaryDepartmentIds: [],
  ...over,
});

test("countDepartmentMembers: chính + kiêm nhiệm, mỗi người 1 lần, bỏ nghỉ việc, không cộng phòng con (AC1)", () => {
  const counts = countDepartmentMembers([
    m({ id: "X", departmentId: "A1" }),
    m({ id: "Y", departmentId: "A", secondaryDepartmentIds: ["B", "A1"] }),
    m({ id: "Z", departmentId: "A", secondaryDepartmentIds: ["A"] }), // dữ liệu lỗi trùng phòng chính → vẫn 1
    m({ id: "Q", departmentId: "A", status: "RESIGNED" }),
    m({ id: "P", departmentId: "B", status: "PROBATION" }),
  ]);
  assert.equal(counts.get("A"), 2);
  assert.equal(counts.get("A1"), 2);
  assert.equal(counts.get("B"), 2);
  assert.equal(counts.get("C"), undefined);
});

test("departmentMembers: Trưởng phòng đứng đầu, nhãn Chính / Kiêm nhiệm (AC2)", () => {
  const members = [
    m({ id: "Y", fullName: "Yến", departmentId: "A", secondaryDepartmentIds: ["B"] }),
    m({ id: "An", fullName: "An", departmentId: "B" }),
    m({ id: "H", fullName: "Hùng", departmentId: "C", secondaryDepartmentIds: ["B"] }),
    m({ id: "R", fullName: "Ròm", departmentId: "B", status: "RESIGNED" }),
  ];
  const list = departmentMembers("B", "H", members);
  assert.deepEqual(
    list.map((x) => [x.id, x.role, x.isHead]),
    [
      ["H", "SECONDARY", true],
      ["An", "PRIMARY", false],
      ["Y", "SECONDARY", false],
    ],
  );
  assert.equal(departmentMembers("B", "H", members).length, countDepartmentMembers(members).get("B"));
});

test("buildForest: lồng nhiều cấp, vòng lặp cũ không treo", () => {
  const nodes = [
    { id: "A", parentId: null, name: "A", sortOrder: 0 },
    { id: "A1", parentId: "A", name: "A1", sortOrder: 0 },
    { id: "A1a", parentId: "A1", name: "A1a", sortOrder: 0 },
    { id: "A2", parentId: "A", name: "A2", sortOrder: 1 },
    { id: "B", parentId: null, name: "B", sortOrder: 1 },
    { id: "L1", parentId: "L2", name: "L1", sortOrder: 0 },
    { id: "L2", parentId: "L1", name: "L2", sortOrder: 0 },
  ];
  const forest = buildForest(nodes);
  assert.deepEqual(
    forest.map((n) => n.id),
    ["A", "B", "L1", "L2"],
  );
  const a = forest[0];
  assert.deepEqual(a.children.map((n) => n.id), ["A1", "A2"]);
  assert.deepEqual(a.children[0].children.map((n) => [n.id, n.depth]), [["A1a", 2]]);
  assert.equal(forest.reduce((sum, n) => sum + n.children.length, 0), 2);
});

test("departmentPathOf: Cha / Con, dừng khi vòng lặp", () => {
  const nodes = new Map([
    ["A", { name: "Khối KD", parentId: null }],
    ["A1", { name: "Bán lẻ", parentId: "A" }],
    ["L1", { name: "L1", parentId: "L2" }],
    ["L2", { name: "L2", parentId: "L1" }],
  ]);
  assert.equal(departmentPathOf("A1", nodes), "Khối KD / Bán lẻ");
  assert.equal(departmentPathOf("L1", nodes), "L2 / L1");
});
