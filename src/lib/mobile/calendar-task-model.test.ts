import { test } from "node:test";
import assert from "node:assert/strict";
import { MobileApiError } from "./api-error";
import { parseCalendarTaskRef, toMobileCalendarTask } from "./calendar-task-model";
import type { CalendarTaskDetail } from "../time-block-types";

const person = { id: "u1", name: "An", avatarUrl: null };

function detail(over: Partial<CalendarTaskDetail> = {}): CalendarTaskDetail {
  return {
    ref: { kind: "item", id: "w1" },
    key: "QMS-1",
    title: "Việc",
    status: "TODO",
    type: null,
    assignee: person,
    estimate: null,
    progress: null,
    subtaskEstimate: null,
    deadline: "2026-11-20",
    workItemId: "w1",
    spaceId: "s1",
    parent: null,
    time: { estimate: 0 } as never,
    subtaskTime: null,
    checklist: [],
    events: [],
    eventCount: 0,
    canEdit: true,
    readOnlyReason: null,
    ...over,
  } as CalendarTaskDetail;
}

const extra = { space: { id: "s1", name: "QMS", type: "SCRUM" }, isDeal: false, stageName: null, missingRequiredFields: [] as string[] };

test("parseCalendarTaskRef nhận item / subtask, loại khác → 404", () => {
  assert.deepEqual(parseCalendarTaskRef("item", "a"), { kind: "item", id: "a" });
  assert.deepEqual(parseCalendarTaskRef("subtask", "b"), { kind: "subtask", id: "b" });
  assert.throws(
    () => parseCalendarTaskRef("block", "a"),
    (e) => e instanceof MobileApiError && e.status === 404 && e.message === "Việc này không còn tồn tại hoặc bạn không còn quyền xem",
  );
});

test("checklist 2 mục (1 Xong) → mode checklist 1/2; canEdit theo detail", () => {
  const checklist = [
    { id: "c1", key: "QMS-2", title: "a", status: "DONE", assignee: person, estimate: null, progress: null },
    { id: "c2", key: null, title: "b", status: "TODO", assignee: null, estimate: null, progress: 30 },
  ] as CalendarTaskDetail["checklist"];
  const out = toMobileCalendarTask(detail({ checklist, canEdit: false, readOnlyReason: "x" }), extra);
  assert.deepEqual(out.progress, { mode: "checklist", percent: 65, done: 1, total: 2 });
  assert.deepEqual(out.checklist.map((c) => [c.percent, c.canEdit]), [[100, false], [30, false]]);
  assert.equal(out.readOnlyReason, "x");
  assert.equal(out.canEdit, false);
});

test("không checklist + progress 40 → manual 40; truyền extra", () => {
  const out = toMobileCalendarTask(detail({ progress: 40 }), { ...extra, missingRequiredFields: ["Môi trường"] });
  assert.deepEqual(out.progress, { mode: "manual", percent: 40 });
  assert.deepEqual(out.missingRequiredFields, ["Môi trường"]);
  assert.equal(out.workItemId, "w1");
  assert.equal(out.checklist.length, 0);
});
