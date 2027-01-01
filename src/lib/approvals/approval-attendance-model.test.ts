import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPROVAL_KINDS } from "@/lib/approvals/approval-model";
import { ATTENDANCE_APPROVAL_HREF, attendanceApprovalItems } from "@/lib/approvals/approval-attendance-model";
import type { OtPendingItemApi } from "@/lib/attendance/ot-model";
import type { CorrectionApi } from "@/lib/attendance/attendance-correction-model";

// OGS-423 AC3 — phiếu OT / đề nghị chỉnh công hiện trong «Chờ tôi duyệt» của đúng người duyệt.

const ot: OtPendingItemApi = {
  id: "ot1",
  code: "OT-0001",
  ot_date: "2027-01-04",
  from_time: "18:00",
  to_time: "20:30",
  hours: 2.5,
  ot_type: "weekday",
  description: "Chạy số cuối tháng",
  status: "pending_mgr",
  return_reason: null,
  department: null,
  user_name: "Nhân viên A",
  created_at: "2027-01-04T14:00:00.000Z",
  updated_at: "2027-01-04T14:00:00.000Z",
  level: "mgr",
  evidence: [],
  history: [],
};

const correction = (status: CorrectionApi["status"]): CorrectionApi => ({
  id: `c-${status}`,
  work_date: "2027-01-05",
  user_name: "Nhân viên B",
  proposed_check_in: "08:00",
  proposed_check_out: "17:30",
  original_check_in: "08:00",
  original_check_out: null,
  reason: "Quên bấm ra ca",
  status,
  reject_reason: null,
  created_at: "2027-01-06T01:00:00.000Z",
  evidence: [],
  history: [],
});

test("AC3: dòng Chờ tôi duyệt cho OT + chỉnh công — mở chi tiết ở tab Duyệt OT, có cấp đang chờ", () => {
  assert.ok(APPROVAL_KINDS.includes("ot") && APPROVAL_KINDS.includes("correction"));
  const items = attendanceApprovalItems([ot], [correction("pending_mgr"), correction("pending_hr"), correction("approved")]);
  assert.equal(items.length, 3, "phiếu đã xong không hiện");
  const [o, c1, c2] = items;
  assert.equal(o.id, "ot:ot1");
  assert.equal(o.kind, "ot");
  assert.equal(o.code, "OT-0001");
  assert.equal(o.title, "Nhân viên A · 04/01/2027 18:00–20:30");
  assert.equal(o.context, "Cấp Quản lý trực tiếp · 2,5 giờ");
  assert.equal(o.href, ATTENDANCE_APPROVAL_HREF);
  assert.equal(o.canRequestChanges, true);
  assert.equal(c1.id, "correction:c-pending_mgr");
  assert.equal(c1.context, "Cấp Quản lý trực tiếp · 08:00–— → 08:00–17:30");
  assert.match(c2.context ?? "", /^Cấp Nhân sự/);
  assert.equal(ATTENDANCE_APPROVAL_HREF, "/attendance?tab=ot-approve", "link cũ giữ nguyên");
});

test("AC3: Chờ tôi duyệt lấy đúng danh sách của màn Duyệt OT; duyệt / trả sửa / từ chối đi qua luật OT / chỉnh công", () => {
  const server = readFileSync("src/lib/approvals/approval-server.ts", "utf8");
  assert.match(server, /readAttendance\(session\)/);
  assert.match(server, /decideOt\(/);
  assert.match(server, /decideCorrection\(/);
});
