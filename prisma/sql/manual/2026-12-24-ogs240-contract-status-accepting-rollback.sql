-- Ogs OS — QUAY LUI OGS-240 (CHECK Status HĐ của dự án có "Đang nghiệm thu"). CHẠY TAY khi cần bỏ phần này — phát hành KHÔNG tự chạy
-- file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs240-contract-status-accepting-rollback.sql --schema prisma/schema.prisma
-- Đưa CHECK về 9 chữ như OGS-212. Dự án đang "Đang nghiệm thu" sẽ làm CHECK cũ lỗi → file chuyển các dự án này về "Đang thực hiện"
-- (cùng nhóm luật). Muốn giữ danh sách để sửa tay lại thì xem trước:
--   SELECT id, "projectCode", name FROM space_project WHERE contract_status = 'Đang nghiệm thu';
-- Hợp đồng Finance (fin_contract.status) không có CHECK — HĐ "Đang nghiệm thu" giữ nguyên; triển khai bản code trước OGS-240 thì các HĐ đó
-- hiện nguyên chữ "Đang nghiệm thu" và phải chọn lại trạng thái khi sửa. Chạy lại nhiều lần vẫn an toàn.

BEGIN;

UPDATE "space_project" SET "contract_status" = 'Đang thực hiện' WHERE "contract_status" = 'Đang nghiệm thu';

ALTER TABLE "space_project" DROP CONSTRAINT IF EXISTS "space_project_contract_status_chk";
ALTER TABLE "space_project" ADD CONSTRAINT "space_project_contract_status_chk" CHECK (
  "contract_status" IS NULL OR "contract_status" IN (
    'Đang review HD', 'Chờ ký', 'Đã ký', 'Đang thực hiện', 'Tạm dừng', 'Hoàn thành', 'Đã thanh lý', 'Hủy', 'Đã kết thúc'
  )
);

COMMIT;
