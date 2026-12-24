-- Ogs OS — OGS-246: Quy tắc tính công (Anna chốt 24/12/2026). Đúng model AttendanceSetting, Holiday ở prisma/schema.prisma
-- (`prisma db push` cũng tạo bảng / cột; ở đây dùng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua, WHERE chặn làm lại,
-- ON CONFLICT DO NOTHING). Quay lui: prisma/sql/manual/2026-12-24-ogs246-attendance-rules-rollback.sql.
--   1. Bảng attendance_settings: 1 dòng cả công ty (id = 'company'). KHÔNG chèn dòng: chưa lưu lần nào thì máy chủ dùng biến môi trường
--      giờ vào ca / phút trễ hiện tại + T2–T6 + phép năm 12 (src/lib/attendance/attendance-rules-model.ts settingsOf).
--   2. Bảng holiday: thêm trạng thái (Đã xác nhận / Chưa xác nhận) + ghi chú; ngày được trống khi Chưa xác nhận.
--   3. Sửa lịch lễ 2027 đã nạp (OGS-215) cho khớp luật Anna: Giỗ Tổ (16/04) và Nghỉ bù 1/5 (03/05) thành Chưa xác nhận, để trống ngày
--      (SỬA DÒNG CŨ — mục chỉ xem trước: src/lib/import/data-fix-ogs246.ts, `npm run data:v63 -- preview --only OGS-246`); thêm 04, 05/09
--      (Quốc khánh, Đã xác nhận) và 24/11 Ngày Văn hoá Việt Nam (Chưa xác nhận).

-- ── 1. Cài đặt chấm công ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "attendance_settings" (
    "id" VARCHAR(30) NOT NULL DEFAULT 'company',
    "work_weekdays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5]::INTEGER[],
    "shift_start_min" INTEGER NOT NULL DEFAULT 540,
    "late_grace_minutes" INTEGER NOT NULL DEFAULT 30,
    "annual_leave_days" INTEGER NOT NULL DEFAULT 12,
    "updated_by" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "attendance_settings_pkey" PRIMARY KEY ("id")
);

-- Cùng luật parseSettingsInput (attendance-rules-model.ts).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_settings_single_row_chk') THEN
    ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_single_row_chk" CHECK ("id" = 'company');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_settings_values_chk') THEN
    ALTER TABLE "attendance_settings" ADD CONSTRAINT "attendance_settings_values_chk" CHECK (
      cardinality("work_weekdays") BETWEEN 1 AND 7
      AND "work_weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::INTEGER[]
      AND "shift_start_min" BETWEEN 0 AND 1439
      AND "late_grace_minutes" BETWEEN 0 AND 1439
      AND "annual_leave_days" BETWEEN 0 AND 366
    );
  END IF;
END $$;

-- ── 2. Ngày nghỉ lễ: trạng thái + ghi chú, ngày được trống ────────────────────────────
ALTER TABLE "holiday" ADD COLUMN IF NOT EXISTS "status" VARCHAR(12) NOT NULL DEFAULT 'confirmed';
ALTER TABLE "holiday" ADD COLUMN IF NOT EXISTS "note" VARCHAR(500);
ALTER TABLE "holiday" ALTER COLUMN "date" DROP NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'holiday_status_chk') THEN
    ALTER TABLE "holiday" ADD CONSTRAINT "holiday_status_chk" CHECK ("status" IN ('confirmed', 'unconfirmed'));
  END IF;
  -- Đã xác nhận phải có ngày; Chưa xác nhận được trống ngày.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'holiday_confirmed_date_chk') THEN
    ALTER TABLE "holiday" ADD CONSTRAINT "holiday_confirmed_date_chk" CHECK ("status" = 'unconfirmed' OR "date" IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'holiday_name_chk') THEN
    ALTER TABLE "holiday" ADD CONSTRAINT "holiday_name_chk" CHECK ("name" ~ '[^[:space:]]');
  END IF;
END $$;

-- ── 3. Lịch lễ 2027 theo luật Anna ────────────────────────────────────────────────
-- Giỗ Tổ Hùng Vương, Nghỉ bù 1/5: chưa có thông báo chính thức → Chưa xác nhận, để trống ngày (Nhân sự nhập khi có thông báo).
UPDATE "holiday"
   SET "date" = NULL, "status" = 'unconfirmed', "note" = 'Chờ thông báo chính thức — Nhân sự nhập ngày rồi đổi sang Đã xác nhận'
 WHERE "id" IN ('hol-2027-04-16', 'hol-2027-05-03') AND "date" IS NOT NULL AND "status" = 'confirmed';

INSERT INTO "holiday" ("id", "date", "name", "year", "status", "note") VALUES
  ('hol-2027-09-04', DATE '2027-09-04', 'Quốc khánh', 2027, 'confirmed', NULL),
  ('hol-2027-09-05', DATE '2027-09-05', 'Quốc khánh', 2027, 'confirmed', NULL),
  ('hol-2027-11-24', DATE '2027-11-24', 'Ngày Văn hoá Việt Nam', 2027, 'unconfirmed', 'Kiểm lại còn là ngày nghỉ theo quy định không')
ON CONFLICT DO NOTHING;
