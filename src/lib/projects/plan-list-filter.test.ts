import { test } from "node:test";
import assert from "node:assert/strict";
import {
  droppedEpicCounts,
  filterPlanGroups,
  NO_PERSON,
  parsePlanListFilter,
  planListQuery,
  planReviewCounts,
  type PlanListFilter,
  type PlanListGroup,
  type PlanListTask,
} from "./plan-list-filter";
import type { PlanItemState } from "./plan-item";

const person = (id: string) => ({ id });
const task = (id: string, planState: PlanItemState | null, over: Partial<PlanListTask> = {}): PlanListTask => ({
  id,
  planState,
  assignee: null,
  manager: null,
  ...over,
});
const group = (id: string, planState: PlanItemState | null, tasks: PlanListTask[]): PlanListGroup<PlanListTask> => ({ id, planState, tasks });
const ALL: PlanListFilter = { origin: "all", pic: [], manager: [] };

const groups = [
  group("e-nguoi", null, [task("t1", null, { assignee: person("an") }), task("t2", "de-xuat", { manager: person("binh") }), task("t3", "da-bo")]),
  group("e-po", "de-xuat", [task("t4", "can-sua"), task("t5", "da-duyet", { assignee: person("an"), manager: person("binh") })]),
  group("e-bo", "da-bo", [task("t6", "de-xuat")]),
];

const ids = (r: ReturnType<typeof filterPlanGroups<PlanListGroup<PlanListTask>>>) => r.groups.map((g) => `${g.id}:${g.tasks.map((t) => t.id).join(",")}`);

test("parsePlanListFilter: đọc lọc trên URL; giá trị lạ → Tất cả; danh sách cách nhau dấu phẩy", () => {
  assert.deepEqual(parsePlanListFilter({}), ALL);
  assert.deepEqual(parsePlanListFilter({ loc: "po", pic: "an,none", pt: ["binh"] }), { origin: "po", pic: ["an", "none"], manager: ["binh"] });
  assert.deepEqual(parsePlanListFilter({ loc: "xyz", pic: "" }), ALL);
});

test("planListQuery: chỉ ghi lọc đang bật; ngược lại parse ra đúng", () => {
  assert.deepEqual(planListQuery(ALL), {});
  const f: PlanListFilter = { origin: "cho-duyet", pic: ["an", NO_PERSON], manager: ["binh"] };
  const q = planListQuery(f);
  assert.deepEqual(q, { loc: "cho-duyet", pic: "an,none", pt: "binh" });
  assert.deepEqual(parsePlanListFilter(q), f);
});

test("Tất cả: mọi việc trừ việc đã bỏ; Epic đã bỏ + việc đã bỏ vào mục Đã bỏ", () => {
  const r = filterPlanGroups(groups, ALL);
  assert.deepEqual(ids(r), ["e-nguoi:t1,t2", "e-po:t4,t5"]);
  assert.deepEqual(r.dropped.epics.map((g) => g.id), ["e-bo"]);
  assert.deepEqual(r.dropped.tasks.map((t) => t.id), ["t3"]);
});

test("Người tạo: chỉ việc người tạo; Epic PO vẫn hiện nếu có việc người tạo bên trong; không có mục Đã bỏ", () => {
  const r = filterPlanGroups(groups, { ...ALL, origin: "nguoi" });
  assert.deepEqual(ids(r), ["e-nguoi:t1"]);
  assert.deepEqual(r.dropped, { epics: [], tasks: [] });
  const mixed = filterPlanGroups([group("e-po", "de-xuat", [task("x", null)])], { ...ALL, origin: "nguoi" });
  assert.deepEqual(ids(mixed), ["e-po:x"]);
});

test("PO đề xuất: việc có planState (trừ đã bỏ); Epic PO không còn việc khớp vẫn hiện (chính nó khớp)", () => {
  const r = filterPlanGroups(groups, { ...ALL, origin: "po" });
  assert.deepEqual(ids(r), ["e-nguoi:t2", "e-po:t4,t5"]);
  const empty = filterPlanGroups([group("e-po", "da-duyet", [task("x", null)])], { ...ALL, origin: "po" });
  assert.deepEqual(ids(empty), ["e-po:"]);
});

test("Chờ duyệt: chỉ việc / Epic de-xuat", () => {
  const r = filterPlanGroups(groups, { ...ALL, origin: "cho-duyet" });
  assert.deepEqual(ids(r), ["e-nguoi:t2", "e-po:"]);
});

test("PIC: theo người làm, gồm Chưa gán; Epic chỉ hiện khi có việc con khớp", () => {
  assert.deepEqual(ids(filterPlanGroups(groups, { ...ALL, pic: ["an"] })), ["e-nguoi:t1", "e-po:t5"]);
  assert.deepEqual(ids(filterPlanGroups(groups, { ...ALL, pic: [NO_PERSON] })), ["e-nguoi:t2", "e-po:t4"]);
});

test("Người phụ trách: theo người phụ trách, gồm Chưa chọn; kết hợp với PIC và nguồn (AND)", () => {
  assert.deepEqual(ids(filterPlanGroups(groups, { ...ALL, manager: ["binh"] })), ["e-nguoi:t2", "e-po:t5"]);
  assert.deepEqual(ids(filterPlanGroups(groups, { ...ALL, manager: [NO_PERSON], pic: ["an"] })), ["e-nguoi:t1"]);
  assert.deepEqual(ids(filterPlanGroups(groups, { origin: "po", pic: ["an"], manager: ["binh"] })), ["e-po:t5"]);
});

test("Lọc người cũng áp cho việc đã bỏ; Epic đã bỏ luôn ở mục Đã bỏ (trừ lọc Người tạo)", () => {
  const r = filterPlanGroups(groups, { ...ALL, pic: ["an"] });
  assert.deepEqual(r.dropped.tasks, []);
  assert.deepEqual(r.dropped.epics.map((g) => g.id), ["e-bo"]);
});

test("planReviewCounts: đếm Epic + việc chờ duyệt / cần sửa / đã bỏ (cả việc trong Epic đã bỏ không đếm lại)", () => {
  assert.deepEqual(planReviewCounts(groups), { pending: 2, needsChanges: 1, dropped: 2 });
});

// Epic đã bỏ: việc PO đề xuất chưa làm không chạy; việc người tạo / việc đang làm vẫn tiếp tục → vẫn hiện ở danh sách thường.
const droppedEpic = group("e-bo2", "da-bo", [
  task("d1", "de-xuat"),
  task("d2", null, { assignee: person("an") }),
  task("d3", "da-duyet", { started: true }),
  task("d4", "da-duyet", { status: "IN_PROGRESS" }),
  task("d5", "da-duyet", { status: "TODO" }),
  task("d6", "da-bo", { status: "IN_PROGRESS" }),
  task("d7", "de-xuat", { status: "DONE" }),
]);

test("Epic đã bỏ: việc người tạo + việc đang làm / đã xong vẫn hiện ở danh sách thường (dưới Epic đó); việc PO chưa làm nằm dưới mục Đã bỏ", () => {
  const all = filterPlanGroups([droppedEpic], ALL);
  assert.deepEqual(ids(all), ["e-bo2:d2,d3,d4,d7"]);
  assert.deepEqual(all.dropped.epics.map((g) => g.id), ["e-bo2"]);
  assert.deepEqual(all.dropped.tasks, []);
  // Lọc "Người tạo": chỉ việc người tạo, không có mục Đã bỏ.
  const human = filterPlanGroups([droppedEpic], { ...ALL, origin: "nguoi" });
  assert.deepEqual(ids(human), ["e-bo2:d2"]);
  assert.deepEqual(human.dropped.epics, []);
  // Lọc người vẫn áp cho việc còn chạy trong Epic đã bỏ.
  assert.deepEqual(ids(filterPlanGroups([droppedEpic], { ...ALL, pic: ["an"] })), ["e-bo2:d2"]);
});

test("Epic đã bỏ không còn việc nào chạy → không hiện ở danh sách thường (kể cả lọc PO đề xuất)", () => {
  const idle = group("e-bo3", "da-bo", [task("x1", "de-xuat"), task("x2", "da-duyet")]);
  assert.deepEqual(ids(filterPlanGroups([idle], ALL)), []);
  assert.deepEqual(ids(filterPlanGroups([idle], { ...ALL, origin: "po" })), []);
  assert.deepEqual(filterPlanGroups([idle], ALL).dropped.epics.map((g) => g.id), ["e-bo3"]);
});

test("droppedEpicCounts: số việc không chạy / vẫn chạy trong Epic đã bỏ", () => {
  assert.deepEqual(droppedEpicCounts(droppedEpic), { stopped: 3, running: 4 });
  assert.deepEqual(droppedEpicCounts(group("e", "da-bo", [])), { stopped: 0, running: 0 });
});
