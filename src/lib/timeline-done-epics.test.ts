// node:test — chạy: node --import tsx --test src/lib/timeline-done-epics.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { completedCutoff, showsDoneEpic } from "@/lib/timeline-done-epics";

const NOW = new Date(2026, 10, 18, 10, 0, 0); // 18/11/2026 giờ máy

test("completedCutoff: lùi đúng số tháng; 'Tất cả' → không giới hạn", () => {
  assert.equal(completedCutoff("3", NOW)?.getTime(), new Date(2026, 7, 18, 10, 0, 0).getTime());
  assert.equal(completedCutoff("12", NOW)?.getTime(), new Date(2025, 10, 18, 10, 0, 0).getTime());
  assert.equal(completedCutoff("all", NOW), null);
});

test("showsDoneEpic: tắt 'Hiện đã hoàn thành' → không hiện", () => {
  assert.equal(showsDoneEpic({ endDate: "2026-11-01", updatedAt: NOW }, { showCompleted: false, cutoff: null }), false);
});

test("showsDoneEpic: Epic xong CHƯA có ngày kết thúc vẫn hiện khi bật (lỗi cũ: bị ẩn ở mọi dải tháng)", () => {
  const cutoff = completedCutoff("12", NOW);
  assert.equal(showsDoneEpic({ endDate: null, updatedAt: null }, { showCompleted: true, cutoff }), true);
  assert.equal(showsDoneEpic({ endDate: null }, { showCompleted: true, cutoff }), true);
  // Không có ngày kết thúc → xét theo lần cập nhật cuối (lúc chuyển xong).
  assert.equal(showsDoneEpic({ endDate: null, updatedAt: "2026-10-01T03:00:00.000Z" }, { showCompleted: true, cutoff }), true);
  assert.equal(showsDoneEpic({ endDate: null, updatedAt: new Date(2024, 0, 5) }, { showCompleted: true, cutoff }), false);
});

test("showsDoneEpic: có ngày kết thúc → theo dải tháng; 'Tất cả' → luôn hiện", () => {
  const cutoff = completedCutoff("3", NOW);
  assert.equal(showsDoneEpic({ endDate: "2026-10-30", updatedAt: null }, { showCompleted: true, cutoff }), true);
  assert.equal(showsDoneEpic({ endDate: new Date(2026, 1, 1), updatedAt: NOW }, { showCompleted: true, cutoff }), false);
  assert.equal(showsDoneEpic({ endDate: new Date(2020, 1, 1) }, { showCompleted: true, cutoff: null }), true);
});

test("showsDoneEpic: ngày hỏng (không đọc được) coi như chưa có ngày", () => {
  assert.equal(showsDoneEpic({ endDate: "not-a-date", updatedAt: null }, { showCompleted: true, cutoff: completedCutoff("6", NOW) }), true);
});
