import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildForest,
  buildPeopleTree,
  countHeadcount,
  countTreePeople,
  departmentMembers,
  departmentNamesText,
  departmentPathOf,
  departmentsLeft,
  expandableKeys,
  headcountRows,
  headLabel,
  isHeadcountEmployee,
  membershipOf,
  normalizeSecondaryDepartments,
  resolveReportingLines,
  type OrgMemberInput,
  type OrgPersonInput,
  type OrgTreeNode,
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
  assert.equal(headLabel(null), "");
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

test("countHeadcount: chỉ phòng chính, kiêm nhiệm không cộng, bỏ Bot + nghỉ việc, không cộng phòng con (OGS-420 AC2/AC3/AC8)", () => {
  const counts = countHeadcount([
    m({ id: "X", departmentId: "A1" }),
    m({ id: "Y", departmentId: "A", secondaryDepartmentIds: ["B", "A1"] }), // kiêm nhiệm B, A1 → chỉ cộng A
    m({ id: "Z", departmentId: "A", secondaryDepartmentIds: ["A"] }), // dữ liệu lỗi trùng phòng chính → vẫn 1
    m({ id: "Q", departmentId: "A", status: "RESIGNED" }), // nghỉ việc
    m({ id: "BOT", departmentId: "A", isBot: true }), // hồ sơ gắn Bot
    m({ id: "P", departmentId: "B", status: "PROBATION" }), // thử việc vẫn tính
    m({ id: "N" }), // chưa có phòng
    m({ id: "NB", isBot: true }),
  ]);
  assert.equal(counts.byDepartment.get("A"), 2);
  assert.equal(counts.byDepartment.get("A1"), 1);
  assert.equal(counts.byDepartment.get("B"), 1);
  assert.equal(counts.byDepartment.get("C"), undefined);
  assert.equal(counts.noDepartment, 1);
  assert.equal(counts.total, 5);
  assert.equal([...counts.byDepartment.values()].reduce((a, b) => a + b, 0) + counts.noDepartment, counts.total);
});

test("isHeadcountEmployee: nghỉ việc / Bot không tính", () => {
  assert.equal(isHeadcountEmployee({ status: "ACTIVE" }), true);
  assert.equal(isHeadcountEmployee({ status: "PROBATION", isBot: false }), true);
  assert.equal(isHeadcountEmployee({ status: "RESIGNED" }), false);
  assert.equal(isHeadcountEmployee({ status: "ACTIVE", isBot: true }), false);
});

test("headcountRows: dòng theo cây phòng, phòng cha không cộng phòng con, Tổng = tổng các dòng (AC5)", () => {
  const departments = [
    { id: "A", parentId: null, name: "Khối KD", sortOrder: 0 },
    { id: "A1", parentId: "A", name: "Bán lẻ", sortOrder: 0 },
    { id: "B", parentId: null, name: "Kế toán", sortOrder: 1 },
  ];
  const { rows, noDepartment, total } = headcountRows(departments, [
    m({ id: "1", departmentId: "A" }),
    m({ id: "2", departmentId: "A1", secondaryDepartmentIds: ["B"] }),
    m({ id: "3", departmentId: "A1" }),
    m({ id: "4", isBot: true, departmentId: "B" }),
    m({ id: "5" }),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.department.id, r.department.depth, r.headcount]),
    [
      ["A", 0, 1],
      ["A1", 1, 2],
      ["B", 0, 0],
    ],
  );
  assert.equal(noDepartment, 1);
  assert.equal(total, 4);
  assert.equal(rows.reduce((sum, r) => sum + r.headcount, 0) + noDepartment, total);
});

test("departmentMembers: Trưởng phòng đứng đầu, nhãn Chính / Kiêm nhiệm (AC2)", () => {
  const members = [
    m({ id: "Y", fullName: "Yến", departmentId: "A", secondaryDepartmentIds: ["B"] }),
    m({ id: "An", fullName: "An", departmentId: "B" }),
    m({ id: "H", fullName: "Hùng", departmentId: "C", secondaryDepartmentIds: ["B"] }),
    m({ id: "R", fullName: "Ròm", departmentId: "B", status: "RESIGNED" }),
    m({ id: "Bot", fullName: "Bot", departmentId: "B", isBot: true }),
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
  // Headcount B chỉ cộng người phòng chính (An) — Hùng, Yến kiêm nhiệm không cộng (OGS-420 AC2).
  assert.equal(list.filter((x) => x.role === "PRIMARY").length, countHeadcount(members).byDepartment.get("B"));
});

const pp = (id: string, over: Partial<OrgPersonInput> = {}): OrgPersonInput => ({
  id,
  fullName: id,
  status: "ACTIVE",
  departmentId: null,
  managerId: null,
  ...over,
});

/** Cây rút gọn để so: người = id, nhóm bộ phận = "[dept]". */
function shape(nodes: readonly OrgTreeNode<OrgPersonInput>[]): unknown[] {
  return nodes.map((n) =>
    n.kind === "person"
      ? n.children.length
        ? { [n.person.id]: shape(n.children) }
        : n.person.id
      : { [`[${n.departmentId ?? "-"}]`]: shape(n.children) },
  );
}

const DEPTS = [
  { id: "BOD", parentId: null, name: "Ban giám đốc", sortOrder: 0 },
  { id: "KD", parentId: null, name: "Kinh doanh", sortOrder: 1 },
  { id: "KT", parentId: null, name: "Kế toán", sortOrder: 2 },
];

test("buildPeopleTree: CEO → bộ phận → Manager → nhân viên, chưa có quản lý vào nhóm riêng (AC1)", () => {
  const people = [
    pp("CEO", { departmentId: "BOD" }),
    pp("M1", { departmentId: "KD", managerId: "CEO" }),
    pp("M2", { departmentId: "KT", managerId: "CEO" }),
    pp("E1", { departmentId: "KD", managerId: "M1" }),
    pp("E2", { departmentId: "KD", managerId: "M1" }),
    pp("E3", { departmentId: "KT", managerId: "M1" }), // quản lý ở phòng khác → vẫn dưới M1, gom nhóm [KT]
    pp("E4", { departmentId: "KT", managerId: "M2" }),
    pp("S1", { departmentId: "BOD", managerId: "CEO" }), // cùng phòng với CEO → ngay dưới CEO
    pp("U1", { departmentId: "KD" }), // có phòng, chưa có quản lý
    pp("U2"),
  ];
  const tree = buildPeopleTree(people, DEPTS);
  assert.deepEqual(shape(tree.roots), [
    { CEO: ["S1", { "[KD]": [{ M1: ["E1", "E2", { "[KT]": ["E3"] }] }] }, { "[KT]": [{ M2: ["E4"] }] }] },
  ]);
  assert.deepEqual(shape(tree.unmanaged), [{ "[KD]": ["U1"] }, { "[-]": ["U2"] }]);
  const ceo = tree.roots[0];
  assert.equal(ceo.kind === "person" && ceo.reportCount, 3);
  assert.equal(tree.total, 10);
  assert.equal(countTreePeople(tree.roots) + countTreePeople(tree.unmanaged), tree.total);
  // Khoá nút không trùng (mở / gập từng nhánh).
  const keys = expandableKeys([...tree.roots, ...tree.unmanaged]);
  assert.equal(new Set(keys).size, keys.length);
});

test("buildPeopleTree: Bot, nghỉ việc không hiện; quản lý nghỉ việc / Bot coi như chưa có quản lý (AC3)", () => {
  const people = [
    pp("CEO"),
    pp("BOT", { isBot: true, managerId: "CEO" }),
    pp("OLD", { status: "RESIGNED", managerId: "CEO" }),
    pp("A", { managerId: "OLD", departmentId: "KD" }),
    pp("B", { managerId: "BOT", departmentId: "KD" }),
    pp("C", { managerId: "CEO", departmentId: "KD" }),
  ];
  const tree = buildPeopleTree(people, DEPTS);
  assert.deepEqual(shape(tree.roots), [{ CEO: [{ "[KD]": ["C"] }] }]);
  assert.deepEqual(shape(tree.unmanaged), [{ "[KD]": ["A", "B"] }]);
  assert.equal(tree.total, 4);
  assert.equal(tree.lines.managerOf.get("A"), null);
  assert.equal(tree.lines.managerOf.has("BOT"), false);
});

test("resolveReportingLines + buildPeopleTree: vòng lặp quản lý bị cắt, vào nhóm chưa có quản lý, không treo", () => {
  const people = [
    pp("A", { managerId: "B", departmentId: "KD" }),
    pp("B", { managerId: "A", departmentId: "KD" }),
    pp("C", { managerId: "B", departmentId: "KD" }), // dưới người trong vòng → vẫn dưới B
    pp("S", { managerId: "S" }), // tự quản lý mình
    pp("X", { managerId: "Y" }),
    pp("Y", { managerId: "Z" }),
    pp("Z", { managerId: "X" }),
  ];
  const lines = resolveReportingLines(people);
  assert.deepEqual([...lines.cycleIds].sort(), ["A", "B", "S", "X", "Y", "Z"]);
  assert.equal(lines.managerOf.get("C"), "B");
  const tree = buildPeopleTree(people, DEPTS);
  assert.deepEqual(tree.roots, []);
  assert.deepEqual(shape(tree.unmanaged), [{ "[KD]": ["A", { B: ["C"] }] }, { "[-]": ["S", "X", "Y", "Z"] }]);
  assert.equal(countTreePeople(tree.unmanaged), people.length);
});

test("buildPeopleTree: nhiều gốc — người có nhiều cấp dưới đứng trước; tổng sơ đồ = tổng Danh sách (AC5)", () => {
  const people = [
    pp("Nhỏ"),
    pp("n1", { managerId: "Nhỏ" }),
    pp("Lớn"),
    pp("l1", { managerId: "Lớn" }),
    pp("l2", { managerId: "l1" }),
  ];
  const tree = buildPeopleTree(people, DEPTS);
  assert.deepEqual(
    tree.roots.map((n) => n.kind === "person" && n.person.id),
    ["Lớn", "Nhỏ"],
  );
  const list = headcountRows(DEPTS, people);
  assert.equal(list.total, tree.total);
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
