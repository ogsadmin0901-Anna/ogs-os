// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/components/spaces/intake/intake-filter.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_BACKLOG_FILTERS, type BacklogFilters } from "@/lib/backlog-filter";
import { sendBackBlocker, type SendBackCheck } from "@/lib/intake";
import { DISCOVERY_FILTER_NONE } from "@/lib/validations/intake";
import { countIntakeFilters, matchIntake, sumPoints } from "./intake-filter";
import { applyIntakeOp, draftIntakeItem } from "./intake-optimistic";
import type { IntakeItem, IntakeLists } from "./types";

const STORY = { id: "t-story", name: "Story", icon: "📖", color: "#22c55e" };
const EPIC = { id: "e1", title: "Thanh toán online", status: "TODO", goal: null };
const LAN = { id: "u-lan", name: "Lan" };
const MINH = { id: "u-minh", name: "Minh", avatarUrl: null };

function item(id: string, title: string, extra: Partial<IntakeItem> = {}): IntakeItem {
  const base = draftIntakeItem({ id, title, spaceId: "s1", type: STORY, epic: null, product: null, reporter: LAN, taskNumber: 12 });
  return { ...base, ...extra };
}
const f = (patch: Partial<BacklogFilters>): BacklogFilters => ({ ...EMPTY_BACKLOG_FILTERS, ...patch });

test("tìm theo mã: 'app-1' khớp APP-12 dù tiêu đề không chứa; từ khoá không có '-' chỉ tìm tiêu đề", () => {
  const row = item("a", "Ví điện tử MoMo");
  assert.equal(matchIntake(row, f({ query: "app-1" }), "APP-12"), true);
  assert.equal(matchIntake(row, f({ query: "APP-13" }), "APP-12"), false);
  assert.equal(matchIntake(row, f({ query: "app" }), "APP-12"), false);
  assert.equal(matchIntake(row, f({ query: "momo" }), "APP-12"), true);
});

test("lọc người = chỉ người phụ trách (PIC), người đề xuất / người tạo không tính", () => {
  const mine = item("a", "Đề xuất của Lan");
  const lanCreatedForMinh = item("b", "Lan tạo, giao Minh", { assignee: MINH });
  const assignedToMinh = item("c", "Việc giao Minh", { reporter: MINH, assignee: MINH });
  assert.equal(matchIntake(mine, f({ assignees: [LAN.id] }), null), false);
  assert.equal(matchIntake(lanCreatedForMinh, f({ assignees: [LAN.id] }), null), false);
  assert.equal(matchIntake(lanCreatedForMinh, f({ assignees: [MINH.id] }), null), true);
  assert.equal(matchIntake(assignedToMinh, f({ assignees: [MINH.id] }), null), true);
  assert.equal(matchIntake(assignedToMinh, f({ assignees: [MINH.id], epicId: EPIC.id }), null), false);
});

test("Epic 'none' = chưa gắn Epic", () => {
  const loose = item("a", "Không epic");
  const withEpic = item("b", "Có epic", { parent: { id: EPIC.id, title: EPIC.title, taskNumber: 1, taskCode: null, product: null, goal: null, projectGroup: null } });
  assert.equal(matchIntake(loose, f({ epicId: DISCOVERY_FILTER_NONE }), null), true);
  assert.equal(matchIntake(withEpic, f({ epicId: DISCOVERY_FILTER_NONE }), null), false);
  assert.equal(matchIntake(withEpic, f({ epicId: EPIC.id }), null), true);
});

test("?version= bị bỏ qua ở Discovery: không tính là đang lọc, không loại dòng nào", () => {
  const filters = f({ releaseId: "r-1" });
  assert.equal(countIntakeFilters(filters), 0);
  assert.equal(matchIntake(item("a", "X"), filters, null), true);
  assert.equal(countIntakeFilters(f({ releaseId: "r-1", query: "x" })), 1);
});

test("sumPoints cộng điểm, bỏ qua 0", () => {
  assert.equal(sumPoints([{ points: 5 }, { points: 0 }, { points: 3 }]), 8);
});

test("Đưa về Discovery bị chặn khi có subtask đã bắt đầu", () => {
  const row: SendBackCheck = {
    intake: "ACCEPTED", status: "TODO", sprintId: null, releaseId: null, typeName: "Story", spaceType: "SCRUM",
    timeBlockCount: 0, hasLinkedBug: false, startedSubtaskCount: 0,
  };
  assert.equal(sendBackBlocker(row), null);
  assert.match(sendBackBlocker({ ...row, startedSubtaskCount: 2 }) ?? "", /subtask đã bắt đầu/);
  // Chưa biết (phía client không có dữ liệu) → không chặn, server kiểm lại.
  assert.equal(sendBackBlocker({ ...row, startedSubtaskCount: undefined }), null);
});

test("đề xuất mới (lạc quan) lên ĐẦU 'Cần quyết định' — khớp thứ tự server", () => {
  const lists: IntakeLists = {
    proposed: [item("old-1", "Cũ 1"), item("old-2", "Cũ 2")],
    next: [],
    later: [],
    acceptedRecent: [],
    declined: [],
    counts: { proposed: 2, next: 0, later: 0, acceptedRecent: 0, declined: 0 },
  };
  const next = applyIntakeOp(lists, { key: 1, done: false, kind: "propose", item: item("draft-1", "Mới") });
  assert.deepEqual(next.proposed.map((row) => row.id), ["draft-1", "old-1", "old-2"]);
  assert.equal(next.counts.proposed, 3);
  // Idempotent: áp lại không nhân đôi.
  assert.equal(applyIntakeOp(next, { key: 1, done: true, kind: "propose", item: item("draft-1", "Mới") }).proposed.length, 3);
});
