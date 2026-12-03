// node:test — chạy: npx tsx --test src/lib/sprint-history.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderSprintChoices, orderSprintHistory, sprintRangeLabel, sprintStatusLabel, sprintToDropOnChange, type SprintHistoryEntry } from "@/lib/sprint-history";

const entry = (sprintId: string, startDate: string | null, addedAt: string, over: Partial<SprintHistoryEntry> = {}): SprintHistoryEntry => ({
  sprintId,
  name: sprintId,
  status: "COMPLETED",
  startDate,
  endDate: null,
  addedAt,
  current: false,
  ...over,
});

test("sắp cũ → mới theo ngày bắt đầu sprint; sprint chưa có ngày → theo lúc việc vào sprint", () => {
  const rows = orderSprintHistory([
    entry("T.11-1", "2026-11-02", "2026-11-02T03:26:00.000Z", { current: true, status: "ACTIVE" }),
    entry("T.10-3", "2026-10-20", "2026-10-21T01:00:00.000Z"),
    entry("Không ngày", null, "2026-10-27T01:00:00.000Z"),
    entry("T.10-4", "2026-10-26", "2026-10-26T01:00:00.000Z"),
  ]);
  assert.deepEqual(rows.map((r) => r.sprintId), ["T.10-3", "T.10-4", "Không ngày", "T.11-1"]);
});

test("nhãn trạng thái + khoảng ngày", () => {
  assert.equal(sprintStatusLabel("ACTIVE"), "Đang chạy");
  assert.equal(sprintRangeLabel("2026-10-26", "2026-11-02"), "26/10 – 02/11");
  assert.equal(sprintRangeLabel("2026-10-26", null), "từ 26/10");
  assert.equal(sprintRangeLabel(null, null), "");
});

test("ô chọn sprint: bỏ sprint đã xong, đang chạy trước, sắp tới theo ngày bắt đầu, chưa có ngày xếp cuối", () => {
  const rows = orderSprintChoices([
    { id: "p-none", name: "P không ngày", status: "PLANNING", startDate: null },
    { id: "done", name: "Đã xong", status: "COMPLETED", startDate: "2026-11-01" },
    { id: "p-late", name: "P muộn", status: "PLANNING", startDate: "2026-12-08" },
    { id: "p-early", name: "P sớm", status: "PLANNING", startDate: "2026-12-01" },
    { id: "a", name: "Đang chạy", status: "ACTIVE", startDate: "2026-11-24" },
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["a", "p-early", "p-late", "p-none"]);
});

test("ô chọn sprint: danh sách rỗng / toàn sprint đã xong → không có lựa chọn sprint", () => {
  assert.deepEqual(orderSprintChoices([]), []);
  assert.deepEqual(orderSprintChoices([{ id: "x", name: "x", status: "COMPLETED", startDate: null }]), []);
});

test("đổi sprint: sprint cũ chưa xong bị bỏ khỏi danh sách (chọn nhầm), kể cả khi về Backlog", () => {
  assert.equal(sprintToDropOnChange({ sprintId: "X", status: "ACTIVE" }, "Y"), "X");
  assert.equal(sprintToDropOnChange({ sprintId: "X", status: "PLANNING" }, "Y"), "X");
  assert.equal(sprintToDropOnChange({ sprintId: "X", status: "ACTIVE" }, null), "X");
});

test("đổi sprint: sprint cũ đã xong giữ lại; chưa có sprint hoặc chọn lại đúng sprint cũ → không bỏ gì", () => {
  assert.equal(sprintToDropOnChange({ sprintId: "X", status: "COMPLETED" }, "Y"), null);
  assert.equal(sprintToDropOnChange(null, "Y"), null);
  assert.equal(sprintToDropOnChange({ sprintId: "X", status: "ACTIVE" }, "X"), null);
});
