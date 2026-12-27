-- Ogs OS — OGS-311: "Đang chờ" trên việc — đang chờ ai, chờ gì, ngày follow-up (+ cờ đã gửi thông báo follow-up).
-- 5 cột mới của work_item, đều cho phép trống (mặc định NULL) — đúng model WorkItem ở prisma/schema.prisma (`prisma db push` cũng tạo; ở
-- đây ADD COLUMN IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch). Người được chờ bị xoá khỏi OS → cột id về
-- NULL (ON DELETE SET NULL), tên đã lưu vẫn còn. Ngày follow-up là cột riêng "waiting_follow_up_date" — cột "followUpDate" có sẵn là của Deal.
-- Chỉ thêm, không sửa / xoá dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "waiting_for_user_id" VARCHAR(30);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "waiting_for_name" VARCHAR(100);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "waiting_what" VARCHAR(200);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "waiting_follow_up_date" DATE;
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "waiting_notified_at" TIMESTAMPTZ(3);

CREATE INDEX IF NOT EXISTS "work_item_waiting_follow_up_date_idx" ON "work_item"("waiting_follow_up_date");
CREATE INDEX IF NOT EXISTS "work_item_waiting_for_user_id_idx" ON "work_item"("waiting_for_user_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_waiting_for_user_id_fkey') THEN
    ALTER TABLE "work_item" ADD CONSTRAINT "work_item_waiting_for_user_id_fkey"
      FOREIGN KEY ("waiting_for_user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
