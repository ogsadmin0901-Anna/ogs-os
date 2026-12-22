-- Ogs OS — QUAY LUI OGS-195 (phiếu OT, duyệt 3 cấp, bản chốt kỳ). CHẠY TAY khi cần bỏ phần OT — phát hành KHÔNG tự chạy file trong
-- prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs195-ot-rollback.sql --schema prisma/schema.prisma
-- Xoá 3 bảng ot_approvals, ot_requests, attendance_periods và MỌI phiếu OT / lịch sử duyệt / bản chốt kỳ trong đó, gỡ 4 khoá quyền OT.
-- Cần giữ dữ liệu thì sao lưu trước:
--   pg_dump --data-only --table=ot_requests --table=ot_approvals --table=attendance_periods …
-- Sau đó triển khai bản code trước OGS-195 (còn 3 model trong schema.prisma thì db push lần sau sẽ tạo lại bảng rỗng; còn khoá trong
-- catalog thì app khởi động sẽ thêm lại khoá quyền). Không đụng bảng / quyền nào khác.

BEGIN;

DROP TABLE IF EXISTS "ot_approvals";
DROP TABLE IF EXISTS "ot_requests";
DROP TABLE IF EXISTS "attendance_periods";

DELETE FROM "role_permission"
WHERE "permissionId" IN (SELECT "id" FROM "permission" WHERE "key" IN ('ot.submit', 'ot.approve', 'ot.report', 'ot.period.lock'));
DELETE FROM "permission" WHERE "key" IN ('ot.submit', 'ot.approve', 'ot.report', 'ot.period.lock');

COMMIT;
