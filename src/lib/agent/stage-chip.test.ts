import { test } from "node:test";
import assert from "node:assert/strict";
import { stageChip } from "./stage-chip";

test("chữ chip = giai đoạn, tooltip = bước AI chi tiết, không lộ ai:*", () => {
  const chip = stageChip({ state: "ai:cho-review", status: "IN_PROGRESS" });
  assert.equal(chip?.text, "Chờ kiểm");
  assert.equal(chip?.tone, "purple");
  assert.ok(chip?.hint.startsWith("Chờ Review — "));
  assert.ok(!chip?.hint.includes("ai:"));
});

test("ai:xong còn chờ phát hành → Chờ phát hành (cam); đã phát hành → Đã phát hành", () => {
  assert.equal(stageChip({ state: "ai:xong", status: "IN_PROGRESS", releasePending: true })?.text, "Chờ phát hành");
  assert.equal(stageChip({ state: "ai:xong", status: "IN_PROGRESS", releasePending: true })?.tone, "orange");
  assert.equal(stageChip({ state: "ai:xong", status: "DONE", released: true })?.text, "Đã phát hành");
  assert.equal(stageChip({ state: "ai:xong", status: "DONE" })?.text, "Xong");
});

test("bước tự thêm hiện kèm tên bước; tooltip có người làm", () => {
  const chip = stageChip({ state: "ai:cho-nguoi", status: "IN_PROGRESS", step: { title: "Người test tay", doerName: "Bình" } });
  assert.equal(chip?.text, "Chờ duyệt · Người test tay");
  assert.ok(chip?.hint.includes("Chờ Bình — Người test tay"));
  assert.equal(stageChip({ state: "ai:cho-buoc-agent", status: "IN_PROGRESS", step: { title: "Marketing duyệt", role: "uiux" } })?.text, "Chờ kiểm · Marketing duyệt");
});

test("gộp hỏng → giai đoạn Đang làm + cờ warn; không trạng thái / việc người tự Done giữa chừng → null", () => {
  const conflict = stageChip({ state: "ai:dang-code", status: "IN_PROGRESS", lastDevComment: "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · EXC-1\n\nxung đột" });
  assert.equal(conflict?.text, "Đang làm");
  assert.equal(conflict?.warn, true);
  assert.ok(conflict?.hint.startsWith("Đang giải xung đột khi gộp"));
  assert.equal(stageChip({ state: null, status: "TODO" }), null);
  assert.equal(stageChip({ state: "ai:dang-code", status: "DONE" }), null);
  // Thiếu status (subtask đang tải) → coi như đang làm.
  assert.equal(stageChip({ state: "ai:dang-code" })?.text, "Đang làm");
});

test("tooltip does not repeat 'Xong' and speaks in release terms", () => {
  const released = stageChip({ state: "ai:xong", status: "DONE", released: true });
  assert.equal(released?.text, "Đã phát hành");
  assert.equal(released?.hint, "Đã lên production cho khách dùng");
  const pending = stageChip({ state: "ai:xong", status: "IN_PROGRESS", releasePending: true });
  assert.equal(pending?.text, "Chờ phát hành");
  assert.equal(pending?.hint, "Đã gộp code — chờ lên production");
  for (const c of [released, pending]) assert.ok(!/Xong — Xong/.test(c?.hint ?? ""));
});
