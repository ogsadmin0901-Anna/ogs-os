-- Ogs OS — OGS-217: đẩy Việc / Việc con có hạn và ca Live sang Google Calendar của PIC (chiều OS → Google).
-- Bảng google_event_link = liên kết "nguồn trên OS (việc / việc con / ca Live) ↔ sự kiện Google trên lịch của 1 người", kèm tóm tắt
-- nội dung đã đẩy. `prisma db push` tạo bảng từ prisma/schema.prisma (model GoogleEventLink); ở đây tạo lại bằng IF NOT EXISTS, đúng tên
-- Prisma đặt — chạy trước hay sau db push đều không lệch. File này thêm CHECK loại nguồn (db push không tạo CHECK).
-- Không sửa dữ liệu cũ: sự kiện chỉ được đẩy khi việc được lưu, hoặc khi PIC kết nối Google / mở trang Lịch (bước tự rà lại).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs217-google-event-link-rollback.sql (chạy tay).

CREATE TABLE IF NOT EXISTS "google_event_link" (
    "id" VARCHAR(30) NOT NULL,
    "source_kind" VARCHAR(20) NOT NULL,
    "source_id" VARCHAR(30) NOT NULL,
    "owner_id" VARCHAR(30) NOT NULL,
    "google_event_id" VARCHAR(1024) NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "google_event_link_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "google_event_link_source_kind_source_id_owner_id_key"
    ON "google_event_link"("source_kind", "source_id", "owner_id");
CREATE INDEX IF NOT EXISTS "google_event_link_owner_id_idx" ON "google_event_link"("owner_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'google_event_link_owner_id_fkey') THEN
    ALTER TABLE "google_event_link" ADD CONSTRAINT "google_event_link_owner_id_fkey"
      FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Loại nguồn: src/lib/google/os-push-model.ts PUSH_SOURCE_KINDS.
ALTER TABLE "google_event_link" DROP CONSTRAINT IF EXISTS "google_event_link_source_kind_chk";
ALTER TABLE "google_event_link" ADD CONSTRAINT "google_event_link_source_kind_chk"
  CHECK ("source_kind" IN ('work_item', 'subtask', 'live_shift'));
