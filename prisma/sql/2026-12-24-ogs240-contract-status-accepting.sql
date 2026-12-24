-- Ogs OS — OGS-240: Trạng thái HĐ theo Mockup V6.3 — thêm "Đang nghiệm thu" vào CHECK Status HĐ của dự án.
-- Danh mục hợp đồng giữ chữ đang lưu trong DB (chỉ đổi chữ hiển thị — messages common.finContractStatus); "Đang nghiệm thu" là chữ MỚI
-- lưu đúng như vậy. "Tạm dừng" bỏ khỏi danh sách chọn nhưng dữ liệu cũ còn → vẫn hợp lệ trong CHECK. Không đổi dữ liệu nào.
-- CHECK mới = 10 chữ (src/lib/projects/client-project-model.ts PROJECT_CONTRACT_STATUSES): 8 chữ chọn được của hợp đồng
-- (src/lib/finance/finance-catalog.ts CONTRACT_STATUSES) + "Tạm dừng" (chữ cũ) + "Đã kết thúc" (Đóng dự án — OGS-212).
-- Phát hành tự chạy file này 1 lần (sau db push), PHẢI chạy trước khi người dùng chọn "Đang nghiệm thu" cho dự án (chưa chạy → lưu lỗi).
-- Chạy tay trước cũng được — chạy lại an toàn (bỏ CHECK cũ rồi tạo lại cùng tên):
--   npx prisma db execute --file prisma/sql/2026-12-24-ogs240-contract-status-accepting.sql --schema prisma/schema.prisma
-- Quay lui: prisma/sql/manual/2026-12-24-ogs240-contract-status-accepting-rollback.sql (chạy tay). Không BEGIN / COMMIT.

ALTER TABLE "space_project" DROP CONSTRAINT IF EXISTS "space_project_contract_status_chk";
ALTER TABLE "space_project" ADD CONSTRAINT "space_project_contract_status_chk" CHECK (
  "contract_status" IS NULL OR "contract_status" IN (
    'Đang review HD', 'Chờ ký', 'Đã ký', 'Đang thực hiện', 'Đang nghiệm thu', 'Hoàn thành', 'Đã thanh lý', 'Hủy', 'Tạm dừng', 'Đã kết thúc'
  )
);
