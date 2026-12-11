import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aiEntriesOf,
  availableSections,
  isMyDeal,
  isOpenDeal,
  isWaitingForReviewer,
  sectionOrDefault,
  type AiSourceRow,
} from "./my-work-sections-model";

const ME = "u-me";

test("AC3: không phải Admin chỉ có 2 tab; Admin có thêm tab AI; tab mặc định là Việc của tôi", () => {
  assert.deepEqual(availableSections(false), ["tasks", "deals"]);
  assert.deepEqual(availableSections(true), ["tasks", "deals", "ai"]);
  assert.equal(availableSections(false)[0], "tasks");
  assert.equal(sectionOrDefault("ai", availableSections(false)), "tasks");
  assert.equal(sectionOrDefault("ai", availableSections(true)), "ai");
  assert.equal(sectionOrDefault("deals", availableSections(false)), "deals");
});

test("AC5: Chờ tôi duyệt = Người duyệt là tôi VÀ đang Chờ duyệt", () => {
  assert.equal(isWaitingForReviewer({ status: "IN_REVIEW", reviewerId: ME }, ME), true);
  // IN_REVIEW nhưng Người duyệt là người khác / trống → không tính.
  assert.equal(isWaitingForReviewer({ status: "IN_REVIEW", reviewerId: "u-other" }, ME), false);
  assert.equal(isWaitingForReviewer({ status: "IN_REVIEW", reviewerId: null }, ME), false);
  // Người duyệt là tôi nhưng không ở Chờ duyệt → không tính.
  for (const status of ["TODO", "IN_PROGRESS", "DONE", "BLOCKED", "CANCELLED"]) {
    assert.equal(isWaitingForReviewer({ status, reviewerId: ME }, ME), false, status);
  }
});

test("Deal tôi phụ trách: theo Người phụ trách; chưa có thì theo Người được giao", () => {
  assert.equal(isMyDeal({ ownerId: ME, assigneeId: "u-other" }, ME), true);
  assert.equal(isMyDeal({ ownerId: "u-other", assigneeId: ME }, ME), false);
  assert.equal(isMyDeal({ ownerId: null, assigneeId: ME }, ME), true);
  assert.equal(isMyDeal({ ownerId: null, assigneeId: "u-other" }, ME), false);
  assert.equal(isMyDeal({ ownerId: null, assigneeId: null }, ME), false);
});

test("AC2: chỉ Deal còn mở — Thắng / Thua bị bỏ (cùng luật Deal Status của CRM)", () => {
  assert.equal(isOpenDeal({ status: "TODO", stage: { name: "Pitching", phase: "LEAD" } }), true);
  assert.equal(isOpenDeal({ status: "TODO", stage: { name: "Pending", phase: "QUALIFIED" } }), true);
  assert.equal(isOpenDeal({ status: "TODO", stage: null }), true);
  assert.equal(isOpenDeal({ status: "DONE", stage: { name: "Sign off", phase: "WON" } }), false);
  assert.equal(isOpenDeal({ status: "TODO", stage: { name: "Active", phase: "WON" } }), false);
  assert.equal(isOpenDeal({ status: "TODO", stage: { name: "Cancel", phase: "LOST" } }), false);
  // Stage tự thêm: theo phase.
  assert.equal(isOpenDeal({ status: "TODO", stage: { name: "Chốt xong", phase: "WON" } }), false);
  assert.equal(isOpenDeal({ status: "TODO", stage: { name: "Đang chào", phase: "LEAD" } }), true);
});

function row(key: string, since: string, patch: Partial<AiSourceRow> = {}): AiSourceRow {
  return { key, code: `OGS-${key}`, title: `Việc ${key}`, spaceName: "OGS", href: `/spaces/s/work-items/${key}`, since: new Date(since), isSubtask: false, ...patch };
}

test("AC4: tab AI lấy đúng 4 nhóm của trang Chờ tôi; PO đề xuất chỉ dự án tôi phụ trách; chờ lâu nhất trước", () => {
  const entries = aiEntriesOf({
    codeReview: [row("1", "2026-12-10T03:00:00Z")],
    humanSteps: [row("2", "2026-12-09T03:00:00Z", { stepTitle: "Kiểm hợp đồng" })],
    needsHuman: [row("3", "2026-12-11T03:00:00Z", { isSubtask: true })],
    proposals: [
      { projectId: "p1", projectName: "Dự án A", spaceName: "OGS", count: 2, since: new Date("2026-12-08T03:00:00Z"), mine: true, href: "/p1" },
      // Admin xem dự án người khác phụ trách → không phải việc cần tôi.
      { projectId: "p2", projectName: "Dự án B", spaceName: "OGS", count: 5, since: new Date("2026-12-01T03:00:00Z"), mine: false, href: "/p2" },
    ],
  });
  assert.deepEqual(
    entries.map((e) => [e.group, e.title]),
    [
      ["planProposal", "Dự án A"],
      ["humanStep", "Việc 2"],
      ["codeReview", "Việc 1"],
      ["needsHuman", "Việc 3"],
    ],
  );
  const proposal = entries[0];
  assert.equal(proposal.count, 2);
  assert.equal(proposal.code, null);
  assert.equal(proposal.href, "/p1");
  assert.equal(entries[1].stepTitle, "Kiểm hợp đồng");
  assert.equal(entries[3].isSubtask, true);
  assert.equal(entries[2].since, "2026-12-10T03:00:00.000Z");
  assert.equal(new Set(entries.map((e) => e.key)).size, entries.length);
});

test("Tab AI trống khi trang Chờ tôi không có việc của tôi", () => {
  assert.deepEqual(aiEntriesOf({ codeReview: [], humanSteps: [], needsHuman: [], proposals: [] }), []);
});
