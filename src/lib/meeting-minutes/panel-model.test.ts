import { test } from "node:test";
import assert from "node:assert/strict";
import { canRecordMeeting, formatElapsed, mandatoryView, MEETING_LEAD_MS } from "./panel-model";

const startAt = new Date("2026-12-21T02:00:00Z");
const endAt = new Date("2026-12-21T03:00:00Z");
const at = (iso: string) => new Date(iso);

test("không bắt buộc → không tự mở, không nhãn nhắc", () => {
  assert.deepEqual(mandatoryView({ required: false, startAt, endAt, hasRecording: false }, at("2026-12-21T02:30:00Z")), {
    autoOpen: false,
    missing: false,
  });
});

test("bắt buộc: trong giờ họp (kể cả 10 phút trước) tự mở", () => {
  const input = { required: true, startAt, endAt, hasRecording: false };
  assert.equal(mandatoryView(input, at("2026-12-21T02:30:00Z")).autoOpen, true);
  assert.equal(mandatoryView(input, new Date(startAt.getTime() - MEETING_LEAD_MS)).autoOpen, true);
  assert.equal(mandatoryView(input, at("2026-12-21T01:00:00Z")).autoOpen, false);
  assert.equal(mandatoryView(input, endAt).autoOpen, false);
});

test("bắt buộc: hết giờ mà chưa ghi → nhãn Chưa có biên bản; đã ghi thì không", () => {
  assert.equal(mandatoryView({ required: true, startAt, endAt, hasRecording: false }, at("2026-12-21T03:00:00Z")).missing, true);
  assert.equal(mandatoryView({ required: true, startAt, endAt, hasRecording: true }, at("2026-12-21T04:00:00Z")).missing, false);
  assert.equal(mandatoryView({ required: true, startAt, endAt, hasRecording: false }, at("2026-12-21T02:59:00Z")).missing, false);
});

test("đồng hồ ghi", () => {
  assert.equal(formatElapsed(0), "00:00");
  assert.equal(formatElapsed(65), "01:05");
  assert.equal(formatElapsed(3725), "1:02:05");
  assert.equal(formatElapsed(-3), "00:00");
});

test("AC7: chỉ người tạo, chủ lịch hoặc người tham gia được ghi", () => {
  const block = { userId: "owner", createdById: "creator", attendees: [{ userId: "a1" }, { userId: "a2" }] };
  assert.equal(canRecordMeeting(block, "owner"), true);
  assert.equal(canRecordMeeting(block, "creator"), true);
  assert.equal(canRecordMeeting(block, "a2"), true);
  assert.equal(canRecordMeeting(block, "stranger"), false);
  assert.equal(canRecordMeeting({ userId: "owner", createdById: "owner", attendees: [] }, ""), false);
});
