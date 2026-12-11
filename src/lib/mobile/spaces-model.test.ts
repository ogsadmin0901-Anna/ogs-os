import { test } from "node:test";
import assert from "node:assert/strict";
import { dateOnlyString, isBacklogSpaceType, matchesMobileSpaceType, toMobileBacklog, type BacklogItemRow } from "./spaces-model";

test("chỉ space Scrum có Backlog", () => {
  assert.equal(isBacklogSpaceType("SCRUM"), true);
  assert.equal(isBacklogSpaceType("CRM"), true);
  assert.equal(isBacklogSpaceType("DISCOVERY"), false);
});

test("ngày sprint giữ đúng ngày lịch", () => {
  assert.equal(dateOnlyString(new Date(Date.UTC(2026, 10, 19))), "2026-11-19");
  assert.equal(dateOnlyString(null), null);
});

const item = (id: string, sprintId: string | null, extra: Partial<BacklogItemRow> = {}): BacklogItemRow => ({
  id,
  title: `Việc ${id}`,
  status: "TODO",
  taskNumber: null,
  sprintId,
  workItemType: { name: "Task", color: "#4bade8" },
  assignee: null,
  ...extra,
});

test("backlog: sprint đang chạy / sắp tới rồi Backlog; mã việc theo mã space", () => {
  const backlog = toMobileBacklog(
    { id: "sp", key: "EXC", name: "Execution" },
    [
      { id: "old", name: "Sprint 1", status: "COMPLETED", startDate: null, endDate: null },
      { id: "run", name: "Sprint 2", status: "ACTIVE", startDate: new Date(Date.UTC(2026, 10, 17)), endDate: new Date(Date.UTC(2026, 10, 30)) },
      { id: "next", name: "Sprint 3", status: "PLANNING", startDate: null, endDate: null },
    ],
    [
      item("1", "run", { taskNumber: 12, status: "IN_PROGRESS", assignee: { id: "u1", name: "An", avatarUrl: undefined } }),
      item("2", null, { workItemType: { name: "Epic", color: "#904ee2" } }),
      item("3", null, { taskNumber: 15, status: "DONE", workItemType: null }),
      item("4", "old"),
    ],
  );
  assert.deepEqual(
    backlog.sections.map((s) => [s.id, s.kind, s.name, s.sprintStatus, s.items.map((i) => i.id)]),
    [
      ["run", "sprint", "Sprint 2", "ACTIVE", ["1"]],
      ["next", "sprint", "Sprint 3", "PLANNING", []],
      ["backlog", "backlog", "Backlog", null, ["3"]],
    ],
  );
  assert.equal(backlog.sections[0].startDate, "2026-11-17");
  assert.equal(backlog.sections[0].endDate, "2026-11-30");
  assert.deepEqual(backlog.sections[0].items[0], {
    id: "1",
    key: "EXC-12",
    title: "Việc 1",
    status: "IN_PROGRESS",
    statusDetail: "IN_PROGRESS",
    type: { name: "Task", color: "#4bade8" },
    assignee: { id: "u1", name: "An", avatarUrl: null },
    manager: null,
    stage: null,
  });
  assert.equal(backlog.sections[2].items[0].key, "EXC-15");
  assert.equal(backlog.sections[2].items[0].type, null);
});

test("space không có việc → chỉ mục Backlog rỗng", () => {
  const backlog = toMobileBacklog({ id: "sp", key: "NEW", name: "Mới" }, [], []);
  assert.deepEqual(backlog.sections.map((s) => [s.id, s.items.length]), [["backlog", 0]]);
});

test("backlog: giai đoạn việc agent làm (getWorkItems tính sẵn) → stage { key, label, tone }", async () => {
  const { toMobileBacklogItem } = await import("./spaces-model");
  const workStage = { key: "release", label: "Chờ phát hành", tone: "orange", hint: "Xong — đã gộp code" } as const;
  const item = toMobileBacklogItem({ id: "9", title: "Việc AI", status: "IN_PROGRESS", taskNumber: 9, sprintId: null, workItemType: null, assignee: null, workStage }, "EXC");
  assert.deepEqual(item.stage, { key: "release", label: "Chờ phát hành", tone: "orange" });
});

test("backlog: người phụ trách (managerId) đi kèm để app lọc \"Của tôi\"", async () => {
  const { toMobileBacklogItem } = await import("./spaces-model");
  const row = { id: "9", title: "V", status: "TODO", taskNumber: 9, sprintId: null, workItemType: null, assignee: null };
  assert.deepEqual(toMobileBacklogItem({ ...row, manager: { id: "u2", name: "Bình" } }, "EXC").manager, { id: "u2", name: "Bình", avatarUrl: null });
  assert.equal(toMobileBacklogItem(row, "EXC").manager, null);
});

test("backlog: Chờ duyệt / Bị chặn / Hủy → statusDetail đúng; status cũ của việc Hủy là DONE (OGS-84)", async () => {
  const { toMobileBacklogItem } = await import("./spaces-model");
  const row = (status: string) => toMobileBacklogItem({ id: status, title: "V", status, taskNumber: 1, sprintId: null, workItemType: null, assignee: null }, "EXC");
  assert.deepEqual(
    ["IN_REVIEW", "BLOCKED", "CANCELLED"].map((s) => [row(s).status, row(s).statusDetail]),
    [["TODO", "IN_REVIEW"], ["TODO", "BLOCKED"], ["DONE", "CANCELLED"]],
  );
});

test("OGS-149: ?type=SCRUM của tab Spaces trả cả space CRM (Clients); loại khác lọc đúng loại; không lọc → mọi space", () => {
  assert.equal(matchesMobileSpaceType("SCRUM", "SCRUM"), true);
  assert.equal(matchesMobileSpaceType("CRM", "SCRUM"), true);
  assert.equal(matchesMobileSpaceType("DISCOVERY", "SCRUM"), false);
  assert.equal(matchesMobileSpaceType("CRM", "CRM"), true);
  assert.equal(matchesMobileSpaceType("SCRUM", "CRM"), false);
  assert.equal(matchesMobileSpaceType("DISCOVERY", null), true);
});
