import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canTransition,
  failureReason,
  isStaleRecording,
  MEETING_ERRORS,
  MeetingStepError,
  retryStep,
  STALE_PROCESSING_MS,
  STALE_RECORDING_MS,
} from "./status-model";

const now = new Date("2026-12-20T10:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);

test("chuyển trạng thái đúng sơ đồ mục 5", () => {
  assert.ok(canTransition("RECORDING", "UPLOADED"));
  assert.ok(canTransition("RECORDING", "CANCELED"));
  assert.ok(canTransition("UPLOADED", "TRANSCRIBING"));
  assert.ok(canTransition("TRANSCRIBING", "SUMMARIZING"));
  assert.ok(canTransition("SUMMARIZING", "DONE"));
  assert.ok(canTransition("TRANSCRIBING", "FAILED"));
  assert.ok(canTransition("SUMMARIZING", "FAILED"));
  assert.ok(canTransition("FAILED", "TRANSCRIBING"));
  assert.ok(canTransition("FAILED", "SUMMARIZING"));
  assert.ok(!canTransition("RECORDING", "DONE"));
  assert.ok(!canTransition("UPLOADED", "DONE"));
  assert.ok(!canTransition("DONE", "TRANSCRIBING"));
  assert.ok(!canTransition("CANCELED", "RECORDING"));
});

test("Xử lý lại chạy đúng bước bị lỗi", () => {
  const base = { audioKey: "meeting-recordings/x/1.webm", updatedAt: ago(1000) };
  assert.equal(retryStep({ ...base, status: "FAILED", transcript: null }, now), "TRANSCRIBING");
  assert.equal(retryStep({ ...base, status: "FAILED", transcript: "Người 1: xin chào" }, now), "SUMMARIZING");
  assert.equal(retryStep({ ...base, status: "FAILED", transcript: "   " }, now), "TRANSCRIBING");
  assert.equal(retryStep({ ...base, status: "FAILED", transcript: null, audioKey: null }, now), null);
  assert.equal(retryStep({ ...base, status: "DONE", transcript: "x" }, now), null);
  assert.equal(retryStep({ ...base, status: "RECORDING", transcript: null }, now), null);
  // Đang xử lý: chỉ cho chạy lại khi đứng yên quá lâu (máy chủ khởi động lại giữa chừng).
  assert.equal(retryStep({ ...base, status: "TRANSCRIBING", transcript: null }, now), null);
  assert.equal(retryStep({ ...base, status: "TRANSCRIBING", transcript: null, updatedAt: ago(STALE_PROCESSING_MS + 1) }, now), "TRANSCRIBING");
  assert.equal(retryStep({ ...base, status: "SUMMARIZING", transcript: "x", updatedAt: ago(STALE_PROCESSING_MS + 1) }, now), "SUMMARIZING");
});

test("lần ghi RECORDING bỏ dở quá 3,5 giờ coi như bỏ", () => {
  assert.ok(!isStaleRecording({ status: "RECORDING", createdAt: ago(60_000) }, now));
  assert.ok(isStaleRecording({ status: "RECORDING", createdAt: ago(STALE_RECORDING_MS + 1) }, now));
  assert.ok(!isStaleRecording({ status: "DONE", createdAt: ago(STALE_RECORDING_MS + 1) }, now));
});

test("lý do lỗi: lỗi có lý do giữ nguyên, lỗi lạ → câu chung (không lộ chi tiết)", () => {
  assert.equal(failureReason(new MeetingStepError(MEETING_ERRORS.notConfigured)), MEETING_ERRORS.notConfigured);
  assert.equal(failureReason(new Error("ECONNRESET sk-ant-xxx")), MEETING_ERRORS.unknown);
});
