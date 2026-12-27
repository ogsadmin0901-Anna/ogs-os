import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingHold, settledHold, tickShownStatus } from "./tick-hold-model";

// OGS-314 — ô tick: dữ liệu cũ tải về muộn không ghi đè trạng thái vừa tick (AC7).

test("không giữ → theo màn cha", () => {
  assert.equal(tickShownStatus(null, "TODO"), "TODO");
  assert.equal(tickShownStatus(null, "DONE"), "DONE");
});

test("vừa bấm, chờ máy chủ → ô đổi ngay, màn cha gửi gì cũng giữ", () => {
  const hold = pendingHold("TODO", "DONE");
  assert.equal(tickShownStatus(hold, "TODO"), "DONE");
  assert.equal(tickShownStatus(hold, "DONE"), "DONE");
  assert.equal(tickShownStatus(hold, "IN_PROGRESS"), "DONE");
});

test("máy chủ đã lưu: bản tải gửi trước lúc tick về muộn (trạng thái lúc bấm) → bỏ qua, ô không bật lại", () => {
  const hold = settledHold(["TODO", "TODO"], "DONE");
  // Màn cha đã nhận DONE.
  assert.equal(tickShownStatus(hold, "DONE"), "DONE");
  // Rồi bản cũ về muộn → vẫn DONE.
  assert.equal(tickShownStatus(hold, "TODO"), "DONE");
});

test("máy chủ đã lưu: màn cha gửi trạng thái khác (mới hơn) → theo màn cha", () => {
  const hold = settledHold(["TODO", "TODO"], "DONE");
  assert.equal(tickShownStatus(hold, "IN_PROGRESS"), "IN_PROGRESS");
});

test("bỏ tick / Hoàn tác: giữ trạng thái mở trước bản cũ còn Xong", () => {
  const hold = settledHold(["TODO", "DONE"], "TODO");
  assert.equal(tickShownStatus(hold, "DONE"), "TODO");
  assert.equal(tickShownStatus(hold, "TODO"), "TODO");
});

test("việc có Người duyệt: trình xong giữ Chờ duyệt, không nhảy Xong", () => {
  const hold = settledHold(["IN_PROGRESS", "IN_PROGRESS"], "IN_REVIEW");
  assert.equal(tickShownStatus(hold, "IN_PROGRESS"), "IN_REVIEW");
  assert.equal(tickShownStatus(hold, "IN_REVIEW"), "IN_REVIEW");
});

test("màn hiện trạng thái khác máy chủ lúc bấm (Cần làm, máy chủ Đang làm): bản cũ nào về muộn cũng không bật ô lại", () => {
  const hold = settledHold(["TODO", "IN_PROGRESS"], "DONE");
  assert.equal(tickShownStatus(hold, "TODO"), "DONE");
  assert.equal(tickShownStatus(hold, "IN_PROGRESS"), "DONE");
  assert.equal(tickShownStatus(hold, "DONE"), "DONE");
  // Trạng thái khác hẳn (mới hơn) → theo màn cha.
  assert.equal(tickShownStatus(hold, "IN_REVIEW"), "IN_REVIEW");
});

test("trạng thái đang giữ không bị coi là dữ liệu cũ", () => {
  assert.deepEqual(settledHold(["TODO", "DONE"], "TODO").stale, ["DONE"]);
  assert.deepEqual(pendingHold("DONE", "DONE").stale, []);
});
