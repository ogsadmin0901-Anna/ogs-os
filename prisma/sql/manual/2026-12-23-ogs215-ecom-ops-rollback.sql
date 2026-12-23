-- Ogs OS — QUAY LUI OGS-215 phần 2 (mẫu E-com: trường mới của bước mẫu, brand_ops_toggle, holiday). CHẠY TAY khi cần bỏ phần này — phát
-- hành KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs215-ecom-ops-rollback.sql --schema prisma/schema.prisma
-- Mất: bảng bật tắt sàn × nhóm của mọi nhãn, lịch nghỉ lễ đã nạp, các trường chu kỳ / mã hạn / giờ hạn / sàn / nhóm / bước cha của bước
-- mẫu, lịch sử nạp phiên bản (ai nạp, ghi chú). Mẫu "E-commerce · Vận hành" đã nạp vẫn còn (thành mẫu thường, không còn checklist);
-- việc đã sinh giữ nguyên. Cần giữ thì sao lưu trước:
--   psql … -c "\copy brand_ops_toggle TO 'ogs215-brand-ops-toggle.csv' CSV HEADER"
--   psql … -c "\copy holiday TO 'ogs215-holiday.csv' CSV HEADER"
-- Triển khai bản code trước OGS-215 TRƯỚC (schema.prisma không còn các trường / bảng này) — nếu không, lần db push sau tạo lại rỗng.
-- KHÔNG đụng period_key / period_type / CHECK của HR & FIN (OGS-148). Chạy lại nhiều lần vẫn an toàn.

BEGIN;

DROP TABLE IF EXISTS "brand_ops_toggle";
DROP TABLE IF EXISTS "holiday";

-- Trigger chặn sửa bước mẫu (bootstrap.sql) có nhắc các cột mới → đưa về danh sách cột cũ trước khi xoá cột.
DROP TRIGGER IF EXISTS "process_template_step_immutable" ON "process_template_step";
CREATE TRIGGER "process_template_step_immutable"
  BEFORE UPDATE OF "versionId", "stepKey", "title", "groupName", "order", "offsetDays", "picRole", "description" ON "process_template_step"
  FOR EACH ROW EXECUTE FUNCTION "process_template_version_immutable"();

ALTER TABLE "process_template_step" DROP CONSTRAINT IF EXISTS "process_template_step_ops_chk";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "cycle";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "due_code";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "due_offset";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "due_time";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "platform";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "group";
ALTER TABLE "process_template_step" DROP COLUMN IF EXISTS "parent_step_key";
ALTER TABLE "process_template_version" DROP COLUMN IF EXISTS "loaded_by";
ALTER TABLE "process_template_version" DROP COLUMN IF EXISTS "note";

-- Vai trò PIC về như trước (chỉ PROJECT_LEAD). NOT VALID: bước mẫu E-com đã nạp (BRAND_OWNER) không sửa được (trigger chặn sửa phiên bản
-- mẫu) nên giữ nguyên, chỉ chặn bước mới. Nhớ đưa bootstrap.sql về bản trước OGS-215 cùng lúc với code.
ALTER TABLE "process_template_step" DROP CONSTRAINT IF EXISTS "process_template_step_pic_role_check";
ALTER TABLE "process_template_step" ADD CONSTRAINT "process_template_step_pic_role_check"
  CHECK ("picRole" IS NULL OR "picRole" IN ('PROJECT_LEAD')) NOT VALID;

COMMIT;
