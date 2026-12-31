-- Ogs OS — OGS-427: mẫu "E-commerce · Vận hành" bản 2 có việc "Kế hoạch tháng sau" hạn ngày 25 hằng tháng → thêm mã hạn M25 (ngày 25 của
-- tháng, trùng ngày nghỉ thì dời sang ngày làm việc kế tiếp — như M5; luật: src/lib/recurrence/work-calendar-model.ts).
-- CHỈ nới luật CHECK của bước mẫu cho nhận thêm 'M25' (cột due_code VARCHAR(4) đủ chỗ). Không đổi dữ liệu nào; phiên bản mẫu mới nạp bằng code
-- (src/lib/process-templates/seed-data.ts).
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn (bỏ rồi tạo lại đúng ràng buộc). Không BEGIN / COMMIT.

ALTER TABLE "process_template_step" DROP CONSTRAINT IF EXISTS "process_template_step_ops_chk";
ALTER TABLE "process_template_step" ADD CONSTRAINT "process_template_step_ops_chk" CHECK (
  ("cycle" IS NULL OR "cycle" IN ('once', 'daily', 'weekly', 'monthly', 'campaign', 'event'))
  AND ("due_code" IS NULL OR "due_code" IN ('D', 'FRI', 'M5', 'M25', 'D-n', 'D+n'))
  AND "due_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
  AND ("platform" IS NULL OR "platform" IN ('shopee', 'tiktok', 'all', 'none'))
  AND ("group" IS NULL OR "group" IN ('OPS', 'CAM', 'ADS', 'LIVE', 'AFF_VID', 'REP'))
);
