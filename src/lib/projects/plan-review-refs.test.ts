// node:test — chạy: node --import tsx --test src/lib/projects/plan-review-refs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { planReviewRefs } from "@/lib/projects/plan-review-refs";
import type { ProjectEpicGroup, ProjectTask } from "@/lib/projects/types";

const task = (id: string, planState: ProjectTask["planState"], extra: Partial<ProjectTask> = {}) =>
  ({ id, key: `K-${id}`, title: `Việc ${id}`, planState, planNote: null, started: false, ...extra }) as ProjectTask;
const group = (id: string, planState: ProjectEpicGroup["planState"], tasks: ProjectTask[], extra: Partial<ProjectEpicGroup> = {}) =>
  ({ id, key: `K-${id}`, title: `Epic ${id}`, label: `Epic ${id}`, planState, planNote: null, tasks, ...extra }) as ProjectEpicGroup;

test("planReviewRefs: chỉ Epic / việc PO đề xuất (plan_state có giá trị); việc người tạo không có", () => {
  const refs = planReviewRefs([group("e1", null, [task("t1", null), task("t2", "de-xuat")]), group("e2", "can-sua", [])]);
  assert.deepEqual(Object.keys(refs).sort(), ["e2", "t2"]);
});

test("planReviewRefs: Epic → isEpic, nhãn = mã Epic, chưa vào làm; việc → trạng thái Epic cha + started từ server + góp ý", () => {
  const refs = planReviewRefs([
    group("e1", "de-xuat", [task("t1", "da-duyet", { started: true, planNote: "Tách nhỏ" })], { planNote: "Thêm ngày" }),
  ]);
  assert.deepEqual(refs.e1, { id: "e1", label: "K-e1", state: "de-xuat", started: false, isEpic: true, note: "Thêm ngày" });
  assert.deepEqual(refs.t1, { id: "t1", label: "K-t1", state: "da-duyet", started: true, isEpic: false, parentState: "de-xuat", note: "Tách nhỏ" });
});

test("planReviewRefs: việc chưa có mã → nhãn = tên việc", () => {
  const refs = planReviewRefs([group("e1", "de-xuat", [task("t1", "de-xuat", { key: "" })], { key: "" })]);
  assert.equal(refs.e1.label, "Epic e1");
  assert.equal(refs.t1.label, "Việc t1");
});
