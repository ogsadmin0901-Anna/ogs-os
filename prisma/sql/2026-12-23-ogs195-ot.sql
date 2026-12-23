-- Ogs OS — OGS-195 (V6.3 Bổ sung · 02): phiếu OT, duyệt 3 cấp, bản chốt kỳ chấm công & OT (Anna duyệt 21/12).
-- 3 bảng mới ot_requests, ot_approvals, attendance_periods — đúng model OtRequest, OtApproval, AttendancePeriod ở prisma/schema.prisma
-- (`prisma db push` cũng tạo; ở đây tạo bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch).
-- KHÔNG có cột tiền OT. Không đụng dữ liệu cũ: chỉ tạo bảng / ràng buộc mới và chèn quyền mới.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua, ON CONFLICT DO NOTHING).
-- Quay lui: prisma/sql/manual/2026-12-23-ogs195-ot-rollback.sql.
--   1. Bảng + index + khoá ngoại.
--   2. CHECK: loại OT / trạng thái / cấp / quyết định hợp lệ; Đến giờ > Từ giờ; giờ > 0; Trả sửa phải có lý do; kỳ dạng YYYY-MM.
--   3. Khoá quyền ot.submit, ot.approve, ot.report, ot.period.lock + cấp cho vai V6.3 (= V63_OT_GRANTS ở src/lib/rbac/catalog.ts).

-- ── 1. Bảng ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "ot_requests" (
    "id" VARCHAR(30) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "department" VARCHAR(255),
    "ot_date" DATE NOT NULL,
    "from_time" TIME(0) NOT NULL,
    "to_time" TIME(0) NOT NULL,
    "hours" DECIMAL(5,2) NOT NULL,
    "ot_type" VARCHAR(10) NOT NULL,
    "description" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pending_mgr',
    "return_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ot_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ot_approvals" (
    "id" VARCHAR(30) NOT NULL,
    "ot_id" VARCHAR(30) NOT NULL,
    "level" VARCHAR(4) NOT NULL,
    "approver_id" VARCHAR(30) NOT NULL,
    "decision" VARCHAR(10) NOT NULL,
    "reason" TEXT,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ot_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "attendance_periods" (
    "id" VARCHAR(30) NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "emp_id" VARCHAR(30) NOT NULL,
    "std_days" DECIMAL(5,2),
    "worked_days" DECIMAL(5,2),
    "paid_leave" DECIMAL(5,2),
    "unpaid_leave" DECIMAL(5,2),
    "meal_days" DECIMAL(5,2),
    "ot_weekday_h" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "ot_weekend_h" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "ot_holiday_h" DECIMAL(7,2) NOT NULL DEFAULT 0,
    CONSTRAINT "attendance_periods_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ot_requests_code_key" ON "ot_requests"("code");
-- Chống trùng: 1 người không có 2 phiếu cùng ngày, cùng Từ giờ (khoảng giờ giao nhau máy chủ chặn thêm).
CREATE UNIQUE INDEX IF NOT EXISTS "ot_requests_user_id_ot_date_from_time_key" ON "ot_requests"("user_id", "ot_date", "from_time");
CREATE INDEX IF NOT EXISTS "ot_requests_status_ot_date_idx" ON "ot_requests"("status", "ot_date");
CREATE INDEX IF NOT EXISTS "ot_requests_ot_date_idx" ON "ot_requests"("ot_date");
CREATE INDEX IF NOT EXISTS "ot_approvals_ot_id_decided_at_idx" ON "ot_approvals"("ot_id", "decided_at");
CREATE INDEX IF NOT EXISTS "ot_approvals_approver_id_idx" ON "ot_approvals"("approver_id");
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_periods_period_emp_id_key" ON "attendance_periods"("period", "emp_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_requests_user_id_fkey') THEN
    ALTER TABLE "ot_requests" ADD CONSTRAINT "ot_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_approvals_ot_id_fkey') THEN
    ALTER TABLE "ot_approvals" ADD CONSTRAINT "ot_approvals_ot_id_fkey" FOREIGN KEY ("ot_id") REFERENCES "ot_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 2. Ràng buộc dữ liệu (cùng luật src/lib/attendance/ot-model.ts) ─────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_requests_ot_type_chk') THEN
    ALTER TABLE "ot_requests" ADD CONSTRAINT "ot_requests_ot_type_chk" CHECK ("ot_type" IN ('weekday', 'weekend', 'holiday'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_requests_status_chk') THEN
    ALTER TABLE "ot_requests" ADD CONSTRAINT "ot_requests_status_chk"
      CHECK ("status" IN ('pending_mgr', 'pending_hr', 'pending_ceo', 'approved', 'returned'));
  END IF;
  -- OT qua nửa đêm phải tách 2 phiếu → Đến giờ luôn sau Từ giờ trong cùng ngày.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_requests_time_chk') THEN
    ALTER TABLE "ot_requests" ADD CONSTRAINT "ot_requests_time_chk" CHECK ("to_time" > "from_time" AND "hours" > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_requests_description_chk') THEN
    ALTER TABLE "ot_requests" ADD CONSTRAINT "ot_requests_description_chk" CHECK ("description" ~ '[^[:space:]]');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_requests_return_reason_chk') THEN
    ALTER TABLE "ot_requests" ADD CONSTRAINT "ot_requests_return_reason_chk"
      CHECK ("status" <> 'returned' OR coalesce("return_reason", '') ~ '[^[:space:]]');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_approvals_level_chk') THEN
    ALTER TABLE "ot_approvals" ADD CONSTRAINT "ot_approvals_level_chk" CHECK ("level" IN ('mgr', 'hr', 'ceo'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ot_approvals_decision_chk') THEN
    ALTER TABLE "ot_approvals" ADD CONSTRAINT "ot_approvals_decision_chk"
      CHECK ("decision" IN ('approved', 'returned') AND ("decision" <> 'returned' OR coalesce("reason", '') ~ '[^[:space:]]'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_periods_period_chk') THEN
    ALTER TABLE "attendance_periods" ADD CONSTRAINT "attendance_periods_period_chk" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
  END IF;
END $$;

-- ── 3. Quyền Chấm công & OT ────────────────────────────────────────────────────
-- Seed chỉ cấp quyền mặc định cho vai trò CHƯA có quyền nào → DB đang chạy cấp ở đây. Chỉ vai trò hệ thống v63_* (không isAdmin).
INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs195' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('ot.submit', 'attendance', 'Gửi phiếu OT, sửa và gửi lại phiếu bị trả sửa (Commercial Staff)'),
  ('ot.approve', 'attendance', 'Duyệt / trả sửa phiếu OT ở cấp của mình (Manager, People, CEO)'),
  ('ot.report', 'attendance', 'Xem báo cáo Chấm công & OT, xuất Excel'),
  ('ot.period.lock', 'attendance', 'Khoá kỳ chấm công & OT')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs195' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_staff', 'ot.submit'),
  ('v63_mgr', 'ot.approve'),
  ('v63_ppl', 'ot.approve'),
  ('v63_ppl', 'ot.report'),
  ('v63_ppl', 'ot.period.lock'),
  ('v63_ceo', 'ot.approve'),
  ('v63_ceo', 'ot.report')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
