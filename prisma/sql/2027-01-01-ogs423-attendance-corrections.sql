-- Ogs OS — OGS-423: People · tab 7 Chấm công & OT — giờ ra ca, đề nghị chỉnh công, lịch sử duyệt chỉnh công, bằng chứng.
-- Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều
-- không lệch). CHỈ THÊM, không sửa / xoá dòng nào đang có:
--   1. attendance_settings: 1 cột mới shift_end_min (giờ ra ca, mặc định 18:00 = 1080 phút) — dòng cài đặt đang có nhận số mặc định.
--   2. attendance_corrections: bảng mới (đề nghị chỉnh công) — rỗng.
--   3. attendance_correction_events: bảng mới (lịch sử duyệt chỉnh công) — rỗng. Phiếu OT vẫn dùng lịch sử sẵn có ot_approvals.
--   4. attendance_evidence: bảng mới (file bằng chứng của phiếu OT / đề nghị chỉnh công) — rỗng.
-- CHECK cho trạng thái / hành động / cấp (db push không quản CHECK). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "attendance_evidence", "attendance_correction_events", "attendance_corrections";
-- ALTER TABLE "attendance_settings" DROP COLUMN IF EXISTS "shift_end_min"; — và bỏ các model / trường tương ứng trong prisma/schema.prisma.

-- ── 1. Giờ ra ca ──────────────────────────────────────────────────────────────
ALTER TABLE "attendance_settings" ADD COLUMN IF NOT EXISTS "shift_end_min" INTEGER NOT NULL DEFAULT 1080;
ALTER TABLE "attendance_settings" DROP CONSTRAINT IF EXISTS "attendance_settings_shift_end_min_check";
ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_shift_end_min_check" CHECK ("shift_end_min" BETWEEN 1 AND 1439);

-- ── 2. Đề nghị chỉnh công ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "attendance_corrections" (
    "id" VARCHAR(30) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "work_date" DATE NOT NULL,
    "proposed_check_in" TIMESTAMPTZ(3) NOT NULL,
    "proposed_check_out" TIMESTAMPTZ(3) NOT NULL,
    "original_check_in" TIMESTAMPTZ(3),
    "original_check_out" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'pending_mgr',
    "mgr_approver_id" VARCHAR(30),
    "mgr_decided_at" TIMESTAMPTZ(3),
    "hr_approver_id" VARCHAR(30),
    "hr_decided_at" TIMESTAMPTZ(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "attendance_corrections_user_id_work_date_idx" ON "attendance_corrections"("user_id", "work_date");
CREATE INDEX IF NOT EXISTS "attendance_corrections_status_work_date_idx" ON "attendance_corrections"("status", "work_date");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_corrections_user_id_fkey') THEN
    ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "attendance_corrections" DROP CONSTRAINT IF EXISTS "attendance_corrections_status_check";
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_status_check"
  CHECK ("status" IN ('pending_mgr', 'pending_hr', 'approved', 'rejected'));
ALTER TABLE "attendance_corrections" DROP CONSTRAINT IF EXISTS "attendance_corrections_time_check";
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_time_check" CHECK ("proposed_check_out" > "proposed_check_in");

-- ── 3. Lịch sử duyệt chỉnh công ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "attendance_correction_events" (
    "id" VARCHAR(30) NOT NULL,
    "correction_id" VARCHAR(30) NOT NULL,
    "actor_id" VARCHAR(30) NOT NULL,
    "action" VARCHAR(12) NOT NULL,
    "level" VARCHAR(4),
    "from_status" VARCHAR(12),
    "to_status" VARCHAR(12) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_correction_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "attendance_correction_events_correction_id_created_at_idx"
  ON "attendance_correction_events"("correction_id", "created_at");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_correction_events_correction_id_fkey') THEN
    ALTER TABLE "attendance_correction_events" ADD CONSTRAINT "attendance_correction_events_correction_id_fkey"
      FOREIGN KEY ("correction_id") REFERENCES "attendance_corrections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "attendance_correction_events" DROP CONSTRAINT IF EXISTS "attendance_correction_events_action_check";
ALTER TABLE "attendance_correction_events" ADD CONSTRAINT "attendance_correction_events_action_check"
  CHECK ("action" IN ('submitted', 'approved', 'rejected'));
ALTER TABLE "attendance_correction_events" DROP CONSTRAINT IF EXISTS "attendance_correction_events_level_check";
ALTER TABLE "attendance_correction_events" ADD CONSTRAINT "attendance_correction_events_level_check"
  CHECK ("level" IS NULL OR "level" IN ('mgr', 'hr'));

-- ── 4. File bằng chứng ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "attendance_evidence" (
    "id" VARCHAR(30) NOT NULL,
    "uploader_id" VARCHAR(30) NOT NULL,
    "ot_id" VARCHAR(30),
    "correction_id" VARCHAR(30),
    "file_key" VARCHAR(400) NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "file_size" INTEGER NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_evidence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "attendance_evidence_file_key_key" ON "attendance_evidence"("file_key");
CREATE INDEX IF NOT EXISTS "attendance_evidence_uploader_id_idx" ON "attendance_evidence"("uploader_id");
CREATE INDEX IF NOT EXISTS "attendance_evidence_ot_id_idx" ON "attendance_evidence"("ot_id");
CREATE INDEX IF NOT EXISTS "attendance_evidence_correction_id_idx" ON "attendance_evidence"("correction_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_evidence_ot_id_fkey') THEN
    ALTER TABLE "attendance_evidence" ADD CONSTRAINT "attendance_evidence_ot_id_fkey"
      FOREIGN KEY ("ot_id") REFERENCES "ot_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_evidence_correction_id_fkey') THEN
    ALTER TABLE "attendance_evidence" ADD CONSTRAINT "attendance_evidence_correction_id_fkey"
      FOREIGN KEY ("correction_id") REFERENCES "attendance_corrections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 1 file chỉ gắn với tối đa 1 phiếu (OT hoặc chỉnh công).
ALTER TABLE "attendance_evidence" DROP CONSTRAINT IF EXISTS "attendance_evidence_owner_check";
ALTER TABLE "attendance_evidence" ADD CONSTRAINT "attendance_evidence_owner_check" CHECK ("ot_id" IS NULL OR "correction_id" IS NULL);
