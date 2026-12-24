-- Ogs OS — OGS-230: TẠO SẴN phần làm db push dừng, để lượt Phát hành chạy qua mà KHÔNG cần --accept-data-loss. CHẠY TAY (Anna duyệt) —
-- phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Chạy SAU file xem trước (2026-12-24-ogs230-xem-truoc.sql) khi mục 3 toàn 0.
--
-- Vì sao kẹt (lượt 40 → 50, từ OGS-203): db push dừng vì 3 unique mới trên bảng đã có dữ liệu (Prisma cảnh báo "có thể mất dữ liệu"
-- dù cột mới toàn NULL). Đường dự phòng của server/ogs-os-release.sh sinh SQL và chỉ tự áp khi mọi lệnh là "chỉ thêm" — nhưng SQL có
-- fin_invoice ALTER COLUMN "contractId" DROP NOT NULL (OGS-203: hoá đơn không cần hợp đồng) nên dừng hẳn.
-- File này tạo sẵn đúng 4 thứ đó, ĐÚNG tên / kiểu Prisma đặt (schema.prisma) → lượt sau db push không còn cảnh báo, tự chạy phần còn lại
-- (bảng mới, cột không unique, enum FinPaymentMethod, 2 giá trị FinRevenueType, khoá ngoại) như mọi lượt bình thường.
--
-- Chỉ thêm / nới ràng buộc: không sửa, không xoá dòng nào. Cột mới để trống (NULL) — unique không tính NULL nên không thể lỗi trùng.
-- Chạy lại an toàn (IF NOT EXISTS; DROP NOT NULL lần 2 không đổi gì). Lỗi giữa chừng → ROLLBACK cả file, DB giữ nguyên.
-- Index work_item_task_code_uq KHÔNG đụng tới.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs230-tao-san.sql
--
-- Sau đó: GitHub → Actions → "Phát hành" → Run workflow trên develop (hoặc gộp PR OGS-230 nếu chưa gộp).
-- Quay lui (chỉ khi bản mới CHƯA phát hành): prisma/sql/manual/2026-12-24-ogs230-tao-san-rollback.sql.

BEGIN;

-- OGS-203: hoá đơn không cần hợp đồng (FinInvoice.contractId String?).
ALTER TABLE "fin_invoice" ALTER COLUMN "contractId" DROP NOT NULL;

-- OGS-203: chống lưu 2 lần khi Nhập Thu / Nhập Chi (FinInvoice / FinExpense.clientRequestId @unique @db.VarChar(64)).
ALTER TABLE "fin_invoice" ADD COLUMN IF NOT EXISTS "client_request_id" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "fin_invoice_client_request_id_key" ON "fin_invoice"("client_request_id");

ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "client_request_id" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "fin_expense_client_request_id_key" ON "fin_expense"("client_request_id");

-- OGS-215: khoá chống trùng việc sinh từ mẫu (WorkItem.dedupeKey @unique @db.VarChar(200)). CHECK định dạng do file task
-- 2026-12-23-ogs215-recurrence.sql thêm khi phát hành.
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "dedupe_key" VARCHAR(200);
CREATE UNIQUE INDEX IF NOT EXISTS "work_item_dedupe_key_key" ON "work_item"("dedupe_key");

COMMIT;

-- Kiểm sau khi chạy: 3 index *_key có, work_item_task_code_uq vẫn có, contractId is_nullable = YES.
SELECT indexname FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN ('work_item_task_code_uq', 'work_item_dedupe_key_key', 'fin_invoice_client_request_id_key',
                    'fin_expense_client_request_id_key')
ORDER BY indexname;
SELECT is_nullable AS contract_id_nullable FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'fin_invoice' AND column_name = 'contractId';
