import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CORRECTION_MSG,
  appliedNote,
  correctionActLevel,
  correctionLevelOf,
  correctionStatusAfterApprove,
  isEvidenceFileName,
  isEvidenceKeyOf,
  parseCorrectionDecision,
  parseEvidenceKeys,
  toEvidenceApi,
  validateCorrectionInput,
  vnClockOf,
  vnInstantOf,
} from "@/lib/attendance/attendance-correction-model";
import { OT_MSG } from "@/lib/attendance/ot-model";

// OGS-423 đợt 2 — đề nghị chỉnh công: luật thuần + vài chốt chặn ở máy chủ.

const read = (p: string) => readFileSync(p, "utf8");
const key = (n = 1) => `attendance-evidence/u1/1798761600000-${"a".repeat(31)}${n}-giay-xac-nhan.pdf`;
const body = (over: Record<string, unknown> = {}) => ({
  work_date: "2027-01-04",
  check_in: "08:00",
  check_out: "17:30",
  reason: "Quên bấm ra ca, có xác nhận của bảo vệ",
  evidence: [key()],
  ...over,
});

test("AC8: form đề nghị — chỉ ngày đã qua, giờ ra sau giờ vào, lý do bắt buộc, 1–5 bằng chứng", () => {
  const ok = validateCorrectionInput(body(), "2027-01-06");
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual([ok.value.ymd, ok.value.checkInMin, ok.value.checkOutMin, ok.value.evidenceKeys.length], ["2027-01-04", 480, 1050, 1]);
  const err = (b: unknown, today = "2027-01-06") => {
    const r = validateCorrectionInput(b, today);
    return r.ok ? null : r.message;
  };
  assert.equal(err(body(), "2027-01-04"), CORRECTION_MSG.dateNotPast, "hôm nay chưa đề nghị được");
  assert.equal(err(body({ work_date: "2027-01-07" })), CORRECTION_MSG.dateNotPast);
  assert.equal(err(body({ work_date: "04/01/2027" })), CORRECTION_MSG.dateInvalid);
  assert.equal(err(body({ check_in: "8h" })), CORRECTION_MSG.checkInInvalid);
  assert.equal(err(body({ check_out: "" })), CORRECTION_MSG.checkOutInvalid);
  assert.equal(err(body({ check_out: "08:00" })), CORRECTION_MSG.outNotAfterIn);
  assert.equal(err(body({ reason: "   " })), CORRECTION_MSG.reasonRequired);
  assert.match(err(body({ reason: "x".repeat(1001) }))!, /1000/);
  assert.equal(err(body({ evidence: [] })), CORRECTION_MSG.evidenceRequired);
  assert.equal(err(body({ evidence: undefined })), CORRECTION_MSG.evidenceRequired);
  assert.match(err(body({ evidence: [1, 2, 3, 4, 5, 6].map(key) }))!, /5/);
  assert.equal(err(body({ evidence: "k" })), CORRECTION_MSG.evidenceInvalid);
  assert.equal(err(null), CORRECTION_MSG.bodyInvalid);
  assert.equal(err([]), CORRECTION_MSG.bodyInvalid);
});

test("AC8 / D9: bằng chứng OT không bắt buộc (0–5), bỏ trùng; chỉ jpg / png / pdf; key phải của chính người gửi", () => {
  assert.deepEqual(parseEvidenceKeys(undefined, 0), { ok: true, value: [] });
  assert.deepEqual(parseEvidenceKeys([key(), key()], 0), { ok: true, value: [key()] });
  assert.equal(parseEvidenceKeys([1, 2, 3, 4, 5, 6].map(key), 0).ok, false);
  for (const n of ["a.jpg", "A.JPEG", "scan.png", "giay.pdf"]) assert.equal(isEvidenceFileName(n), true, n);
  for (const n of ["a.gif", "a.heic", "pdf", ".pdf", "a.exe", "a.pdf.exe", "toString", "a.constructor"]) assert.equal(isEvidenceFileName(n), false, n);
  assert.equal(isEvidenceKeyOf("u1", key()), true);
  assert.equal(isEvidenceKeyOf("u2", key()), false, "không dùng file của người khác");
  assert.equal(isEvidenceKeyOf("u1", "attendance-evidence/u1/../u2/x.pdf"), false);
  assert.equal(isEvidenceKeyOf("u1", "avatars/u1/1798761600000-aaaa.pdf"), false);
  const api = toEvidenceApi({ id: "ev1", fileName: "a.pdf", fileSize: 10, mimeType: "application/pdf" });
  assert.equal(api.url, "/api/v1/attendance/evidence/ev1", "xem qua API kiểm quyền, không lộ key R2");
});

test("AC8: 2 cấp Quản lý trực tiếp → Nhân sự; người gửi không tự duyệt; từ chối bắt buộc lý do", () => {
  assert.equal(correctionLevelOf("pending_mgr"), "mgr");
  assert.equal(correctionLevelOf("pending_hr"), "hr");
  assert.equal(correctionLevelOf("approved"), null);
  assert.equal(correctionLevelOf("rejected"), null);
  assert.equal(correctionStatusAfterApprove("mgr"), "pending_hr");
  assert.equal(correctionStatusAfterApprove("hr"), "approved");
  const row = (status: string, userId = "u1") => ({ status, userId, managerUserId: "u-mgr" });
  assert.equal(correctionActLevel(row("pending_mgr"), { userId: "u-mgr", isHr: false }), "mgr");
  assert.equal(correctionActLevel(row("pending_mgr"), { userId: "u-hr", isHr: true }), null, "HR không duyệt thay cấp quản lý");
  assert.equal(correctionActLevel(row("pending_hr"), { userId: "u-hr", isHr: true }), "hr");
  assert.equal(correctionActLevel(row("pending_hr"), { userId: "u-mgr", isHr: false }), null);
  assert.equal(correctionActLevel(row("pending_hr", "u-hr"), { userId: "u-hr", isHr: true }), null, "HR không tự duyệt phiếu của mình");
  assert.equal(correctionActLevel(row("pending_mgr", "u-mgr"), { userId: "u-mgr", isHr: true }), null);
  assert.equal(correctionActLevel({ status: "pending_mgr", userId: "u1", managerUserId: null }, { userId: "u-mgr", isHr: false }), null);
  assert.equal(correctionActLevel(row("approved"), { userId: "u-hr", isHr: true }), null);

  assert.deepEqual(parseCorrectionDecision({ decision: "approve", reason: "ok" }), { ok: true, value: { decision: "approved", reason: null } });
  assert.deepEqual(parseCorrectionDecision({ decision: "reject", reason: "  Sai giờ " }), { ok: true, value: { decision: "rejected", reason: "Sai giờ" } });
  assert.deepEqual(parseCorrectionDecision({ decision: "reject", reason: " " }), { ok: false, message: CORRECTION_MSG.rejectReasonRequired });
  assert.deepEqual(parseCorrectionDecision({ decision: "yes" }), { ok: false, message: CORRECTION_MSG.decisionInvalid });
});

test("AC8: giờ VN ↔ thời điểm; ghi chú lịch sử giữ giờ gốc", () => {
  const inAt = vnInstantOf("2027-01-04", 8 * 60);
  assert.equal(inAt.toISOString(), "2027-01-04T01:00:00.000Z");
  assert.equal(vnClockOf(inAt), "08:00");
  assert.equal(vnClockOf(null), null);
  const outAt = vnInstantOf("2027-01-04", 17 * 60 + 30);
  assert.equal(appliedNote({ in: null, out: null }, { in: inAt, out: outAt }), "Cập nhật giờ chấm công: —–— → 08:00–17:30");
  assert.equal(appliedNote({ in: vnInstantOf("2027-01-04", 8 * 60 + 5), out: null }, { in: inAt, out: outAt }), "Cập nhật giờ chấm công: 08:05–— → 08:00–17:30");
});

test("máy chủ: chặn không có quản lý hợp lệ, phiếu trùng, kỳ đã khoá; HR duyệt mới ghi bảng chấm công; mọi bước có lịch sử", () => {
  const server = read("src/lib/attendance/attendance-correction-server.ts");
  assert.match(server, /OT_MSG\.noManager/);
  assert.match(OT_MSG.noManager, /Nhân sự cập nhật hồ sơ/);
  assert.match(server, /CORRECTION_MSG\.duplicatePending/);
  assert.match(server, /CORRECTION_MSG\.periodLocked/);
  assert.match(server, /pg_advisory_xact_lock/);
  assert.match(server, /attendanceCorrectionEvent\.create/);
  // Chỉ cấp Nhân sự ghi attendance_logs; giờ gốc giữ ở phiếu (original_check_in/out).
  const decide = server.slice(server.indexOf("export async function decideCorrection"));
  assert.match(decide, /attendanceLog\.upsert/);
  assert.match(decide, /if \(next === "approved"\) \{\n\s+await assertPeriodOpen\(tx, row\.workDate\);/, "chỉ khi Nhân sự duyệt (Đã duyệt) mới ghi");
  assert.match(server, /originalCheckIn/);
});
