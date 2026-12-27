-- Ogs OS — OGS-326: luồng trả lời góp ý (Hộp góp ý + Góp ý của tôi) — bảng "feedback_thread_entry".
-- Mỗi dòng: 1 trả lời (kind REPLY — người gửi hoặc CEO/Admin, chữ + ảnh) hoặc 1 dòng hệ thống (kind SYSTEM, authorId NULL) ghi khi góp ý
-- sang Không làm (event rejected, body = lý do) / Đã duyệt (approved, body = mã việc) / Đã xong (done) / việc mở lại (reopened).
-- `prisma db push` tạo bảng từ prisma/schema.prisma (model FeedbackThreadEntry); ở đây tạo lại bằng IF NOT EXISTS, đúng tên Prisma đặt —
-- chạy trước hay sau db push đều không lệch. Chỉ thêm, không sửa / xoá dữ liệu cũ, không bù dòng lịch sử cho góp ý cũ.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.

CREATE TABLE IF NOT EXISTS "feedback_thread_entry" (
    "id" VARCHAR(30) NOT NULL,
    "feedbackId" VARCHAR(30) NOT NULL,
    "authorId" VARCHAR(30),
    "kind" VARCHAR(10) NOT NULL,
    "event" VARCHAR(20),
    "body" TEXT,
    "images" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "feedback_thread_entry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "feedback_thread_entry_feedbackId_createdAt_idx" ON "feedback_thread_entry"("feedbackId", "createdAt");
CREATE INDEX IF NOT EXISTS "feedback_thread_entry_authorId_idx" ON "feedback_thread_entry"("authorId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_thread_entry_feedbackId_fkey') THEN
    ALTER TABLE "feedback_thread_entry" ADD CONSTRAINT "feedback_thread_entry_feedbackId_fkey"
      FOREIGN KEY ("feedbackId") REFERENCES "idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'feedback_thread_entry_authorId_fkey') THEN
    ALTER TABLE "feedback_thread_entry" ADD CONSTRAINT "feedback_thread_entry_authorId_fkey"
      FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
