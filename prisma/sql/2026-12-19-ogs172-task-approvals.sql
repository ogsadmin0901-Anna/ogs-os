-- Ogs OS — OGS-172: duyệt việc 2 cấp (cấp 1 Manager, cấp 2 CEO) — phần db push không làm.
-- Bảng "task_approvals" + enum "TaskApprovalDecision" do `prisma db push` tạo từ prisma/schema.prisma (model TaskApproval). File này
-- thêm ràng buộc dữ liệu (cùng luật src/lib/task-approval-model.ts):
--   1. level chỉ là 1 (Manager) hoặc 2 (CEO).
--   2. Trả sửa (CHANGES_REQUESTED) bắt buộc có lý do — bỏ khoảng trắng hai đầu vẫn còn chữ.
-- Dữ liệu cũ: không có dòng nào (bảng mới) — việc đang Chờ duyệt mà chưa có dòng duyệt được suy ra ở code (việc thường → chờ cấp 1,
-- HR & FIN / chưa có Người duyệt → chờ CEO).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại vẫn an toàn: ràng buộc đã có thì bỏ qua.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_approvals_level_chk') THEN
    ALTER TABLE "task_approvals" ADD CONSTRAINT "task_approvals_level_chk" CHECK ("level" IN (1, 2));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_approvals_reason_chk') THEN
    ALTER TABLE "task_approvals" ADD CONSTRAINT "task_approvals_reason_chk"
      CHECK ("decision"::text <> 'CHANGES_REQUESTED' OR coalesce("reason", '') ~ '[^[:space:]]');
  END IF;
END $$;
