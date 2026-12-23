// node:test — chạy: node --import tsx --test src/lib/crm/customer-work-catalog-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCatalogTree,
  catalogFilterCodec,
  catalogPeople,
  EMPTY_CATALOG_FILTER,
  filterCatalogTasks,
  groupTaskCount,
  isCatalogFiltered,
  projectBrandId,
  UNBRANDED_GROUP,
  type CatalogBrand,
  type CatalogProject,
  type CatalogTask,
} from "@/lib/crm/customer-work-catalog-model";

const vn = (local: string) => new Date(`${local}+07:00`).toISOString();
const NOW = new Date(vn("2026-12-22T10:00:00"));

const brand = (id: string, name: string, archived = false): CatalogBrand => ({ id, name, archived });
const project = (id: string, brandId: string | null, linked = true): CatalogProject => ({
  id,
  code: `PRJ-${id}`,
  name: `Dự án ${id}`,
  spaceId: "s1",
  spaceName: "Clients",
  status: "ON_TRACK",
  owner: null,
  brandId,
  linked,
});
const task = (id: string, over: Partial<CatalogTask> = {}): CatalogTask => ({
  id,
  code: `TASK-${id}`,
  legacyCode: null,
  title: `Việc ${id}`,
  spaceId: "s1",
  spaceName: "Clients",
  status: "TODO",
  assigneeId: null,
  assignee: null,
  deadline: null,
  deadlineAt: null,
  due: null,
  projectId: null,
  brandId: null,
  linked: true,
  subtasks: [],
  ...over,
});

const shape = (groups: ReturnType<typeof buildCatalogTree>) =>
  groups.map((g) => ({ key: g.key, projects: g.projects.map((p) => [p.project.id, p.tasks.map((t) => t.id)]), loose: g.looseTasks.map((t) => t.id) }));

test("projectBrandId: chỉ phụ lục của chính khách này mới cho Nhãn (cả 2 chiều liên kết dự án ↔ phụ lục)", () => {
  assert.equal(projectBrandId({ annex: { brandId: "b1", clientId: "c1" } }, "c1"), "b1");
  assert.equal(projectBrandId({ annex: null, issuedAnnex: { brandId: "b2", clientId: "c1" } }, "c1"), "b2");
  assert.equal(projectBrandId({ annex: { brandId: "b1", clientId: "c9" } }, "c1"), null);
  assert.equal(projectBrandId({}, "c1"), null);
});

test("projectBrandId (OGS-218): Nhãn lưu ở dự án thắng phụ lục; Nhãn của khách khác → không nhãn", () => {
  assert.equal(projectBrandId({ brand: { id: "b3", customerId: "c1" } }, "c1"), "b3");
  assert.equal(projectBrandId({ brand: { id: "b3", customerId: "c1" }, annex: { brandId: "b1", clientId: "c1" } }, "c1"), "b3");
  assert.equal(projectBrandId({ brand: { id: "b3", customerId: "c9" }, annex: { brandId: "b1", clientId: "c1" } }, "c1"), null);
  assert.equal(projectBrandId({ brand: null, annex: { brandId: "b1", clientId: "c1" } }, "c1"), "b1");
});

test("cây: Nhãn → Dự án từ phụ lục → Việc; dự án không cấp từ phụ lục vào 'Chưa gắn nhãn' (AC6)", () => {
  const groups = buildCatalogTree({
    brands: [brand("b2", "Nhãn B"), brand("b1", "Nhãn A")],
    projects: [project("p1", "b1"), project("p2", null)],
    tasks: [
      task("t1", { projectId: "p1" }),
      task("t2", { projectId: "p2" }),
      // Có Nhãn, không dự án → dưới Nhãn, nhóm "Không thuộc dự án".
      task("t3", { brandId: "b2" }),
      // Không Nhãn, không dự án → "Chưa gắn nhãn".
      task("t4"),
      // Dự án không có trong danh sách (người xem không xem được) → xếp theo Nhãn của việc.
      task("t5", { projectId: "hidden", brandId: "b1" }),
    ],
  });
  assert.deepEqual(shape(groups), [
    { key: "b1", projects: [["p1", ["t1"]]], loose: ["t5"] },
    { key: "b2", projects: [], loose: ["t3"] },
    { key: UNBRANDED_GROUP, projects: [["p2", ["t2"]]], loose: ["t4"] },
  ]);
  assert.equal(groupTaskCount(groups[0]), 2);
});

test("cây: mỗi việc / dự án chỉ 1 chỗ dù dữ liệu vào bị trùng (AC1)", () => {
  const groups = buildCatalogTree({
    brands: [brand("b1", "A")],
    projects: [project("p1", "b1"), project("p1", "b1")],
    tasks: [task("t1", { projectId: "p1" }), task("t1", { projectId: "p1" }), task("t2", { brandId: "b1" }), task("t2")],
  });
  const ids = groups.flatMap((g) => [...g.looseTasks.map((t) => t.id), ...g.projects.flatMap((p) => p.tasks.map((t) => t.id))]);
  assert.deepEqual(ids.sort(), ["t1", "t2"]);
  assert.equal(groups.flatMap((g) => g.projects).length, 1);
});

test("cây: khách chưa có Nhãn → mọi dự án và việc vào 'Chưa gắn nhãn'; Nhãn của khách khác bị bỏ", () => {
  const groups = buildCatalogTree({ brands: [], projects: [project("p1", null)], tasks: [task("t1", { projectId: "p1" }), task("t2", { brandId: "other" })] });
  assert.deepEqual(shape(groups), [{ key: UNBRANDED_GROUP, projects: [["p1", ["t1"]]], loose: ["t2"] }]);
  assert.deepEqual(buildCatalogTree({ brands: [], projects: [], tasks: [] }), []);
});

test("cây: Nhãn còn dùng hiện cả khi trống; Nhãn đã lưu trữ chỉ hiện khi có nội dung; đang lọc thì ẩn nhánh trống", () => {
  const data = { brands: [brand("b1", "A"), brand("b2", "B", true), brand("b3", "C", true)], projects: [project("p1", "b1")], tasks: [task("t1", { brandId: "b3" })] };
  assert.deepEqual(shape(buildCatalogTree(data)).map((g) => g.key), ["b1", "b3"]);
  assert.deepEqual(shape(buildCatalogTree(data, true)), [{ key: "b3", projects: [], loose: ["t1"] }]);
});

test("lọc theo cột: Mã / Tiêu đề không dấu, PIC (kể cả Chưa giao), Trạng thái, Hạn", () => {
  const me = { id: "u1", name: "An", avatarUrl: null };
  const tasks = [
    task("1", { title: "Thiết kế bao bì Đà Nẵng", assigneeId: "u1", assignee: me, status: "IN_PROGRESS" }),
    task("2", { title: "Chạy quảng cáo", status: "DONE" }),
    task("3", { title: "Báo cáo", deadlineAt: vn("2026-12-20T09:00:00"), due: vn("2026-12-20T09:00:00") }),
  ];
  const ids = (f: Partial<typeof EMPTY_CATALOG_FILTER>) => filterCatalogTasks(tasks, { ...EMPTY_CATALOG_FILTER, ...f }, NOW).map((t) => t.id);
  assert.deepEqual(ids({}), ["1", "2", "3"]);
  assert.deepEqual(ids({ q: "da nang" }), ["1"]);
  assert.deepEqual(ids({ q: "task-2" }), ["2"]);
  assert.deepEqual(ids({ pic: "u1" }), ["1"]);
  assert.deepEqual(ids({ pic: "none" }), ["2", "3"]);
  assert.deepEqual(ids({ status: "DONE" }), ["2"]);
  assert.deepEqual(ids({ due: "overdue" }), ["3"]);
  assert.deepEqual(ids({ q: "bao", status: "DONE" }), []);
});

test("lọc: việc con khớp giữ việc cha (chỉ hiện việc con khớp); việc cha khớp giữ đủ việc con", () => {
  const sub = (id: string, title: string, status: CatalogTask["status"] = "TODO") => ({ id, title, status, assigneeId: null, assignee: null, deadline: null });
  const tasks = [task("1", { title: "Ra mắt", subtasks: [sub("s1", "Chụp ảnh"), sub("s2", "Viết bài", "DONE")] })];
  const out = filterCatalogTasks(tasks, { ...EMPTY_CATALOG_FILTER, q: "viet bai" }, NOW);
  assert.deepEqual(out.map((t) => [t.id, t.subtasks.map((s) => s.id)]), [["1", ["s2"]]]);
  const parent = filterCatalogTasks(tasks, { ...EMPTY_CATALOG_FILTER, q: "ra mat" }, NOW);
  assert.deepEqual(parent[0].subtasks.map((s) => s.id), ["s1", "s2"]);
  assert.deepEqual(filterCatalogTasks(tasks, { ...EMPTY_CATALOG_FILTER, status: "BLOCKED" }, NOW), []);
});

test("bộ lọc trên URL: đọc / ghi, bỏ giá trị lạ", () => {
  const parse = (qs: string) => catalogFilterCodec.parse(new URLSearchParams(qs));
  assert.deepEqual(parse(""), EMPTY_CATALOG_FILTER);
  assert.deepEqual(parse("q=%20abc%20&pic=none&status=DONE&due=soon"), { q: "abc", pic: "none", status: "DONE", due: "soon" });
  assert.deepEqual(parse("pic=a%2Fb&status=XYZ&due=later"), EMPTY_CATALOG_FILTER);
  assert.equal(catalogFilterCodec.write({ q: " x ", pic: "u1", status: "TODO", due: "overdue" }).toString(), "q=x&pic=u1&status=TODO&due=overdue");
  assert.equal(catalogFilterCodec.write(EMPTY_CATALOG_FILTER).toString(), "");
  assert.equal(isCatalogFiltered(EMPTY_CATALOG_FILTER), false);
  assert.equal(isCatalogFiltered({ ...EMPTY_CATALOG_FILTER, due: "today" }), true);
});

test("catalogPeople: người làm của việc + việc con, không trùng, xếp theo tên", () => {
  const a = { id: "a", name: "Bình", avatarUrl: null };
  const b = { id: "b", name: "An", avatarUrl: null };
  const tasks = [task("1", { assignee: a, assigneeId: "a", subtasks: [{ id: "s", title: "x", status: "TODO", assigneeId: "b", assignee: b, deadline: null }] }), task("2", { assignee: a, assigneeId: "a" })];
  assert.deepEqual(catalogPeople(tasks).map((p) => p.id), ["b", "a"]);
});
