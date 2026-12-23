-- Ogs OS — QUAY LUI OGS-206 (Agent Control: trần chi phí + tỷ giá; Nhập dữ liệu lần đầu). CHẠY TAY khi cần bỏ phần này — phát hành
-- KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs206-agent-cost-first-import-rollback.sql --schema prisma/schema.prisma
-- Xoá: quyền datahub.ceo.manage (và mọi dòng cấp quyền đó), bảng system_config (tỷ giá CEO đã đặt), index 1 lô Đã nhập, 3 cột trần /
-- lý do dừng của agent_control_profile (mức trần CEO đã đặt). Cần giữ thì sao lưu trước:
--   pg_dump --data-only --table=system_config --table=agent_control_profile …
-- KHÔNG xoá khách đã nhập: muốn bỏ khách của lô Nhập dữ liệu lần đầu thì CEO bấm "Hoàn tác lô" TRƯỚC khi chạy file này.
-- Lô kind = 'CUSTOMER' đang Chờ xác nhận / Đã huỷ → chuyển về FAILED (giá trị enum PENDING / CANCELLED Postgres không xoá được —
-- để nguyên trong kiểu, code cũ không dùng). Cờ Dừng (stopped) giữ nguyên: agent đang dừng vì trần tháng vẫn dừng — bật lại bằng tay.
-- Sau đó triển khai bản code trước OGS-206 (còn cột / model trong schema.prisma thì db push lần sau sẽ tạo lại cột / bảng rỗng).

BEGIN;

DELETE FROM "role_permission" rp USING "permission" p WHERE rp."permissionId" = p."id" AND p."key" = 'datahub.ceo.manage';
DELETE FROM "user_permissions" WHERE "permission" = 'datahub.ceo.manage';
DELETE FROM "permission" WHERE "key" = 'datahub.ceo.manage';

UPDATE "import_batch" SET "status" = 'FAILED' WHERE "kind" = 'CUSTOMER' AND "status" IN ('PENDING', 'CANCELLED');
DROP INDEX IF EXISTS "import_batch_first_import_done_uq";

DROP TABLE IF EXISTS "system_config";

ALTER TABLE "agent_control_profile" DROP CONSTRAINT IF EXISTS "agent_control_profile_cost_cap_chk";
ALTER TABLE "agent_control_profile" DROP CONSTRAINT IF EXISTS "agent_control_profile_pause_reason_chk";
ALTER TABLE "agent_control_profile" DROP COLUMN IF EXISTS "costCapPerTaskVnd";
ALTER TABLE "agent_control_profile" DROP COLUMN IF EXISTS "costCapMonthlyVnd";
ALTER TABLE "agent_control_profile" DROP COLUMN IF EXISTS "pauseReason";

COMMIT;
