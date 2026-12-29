-- Ogs OS — OGS-371: Meeting trong Create Studio V3 — mở rộng sự kiện Lịch (time_block), không tạo bảng cuộc họp riêng.
-- 1 cuộc họp = 1 dòng time_block (is_meeting = true), Meeting ID = id. RSVP từng người ở time_block_attendee; khách mời bên ngoài ở bảng
-- mới time_block_guest. Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước
-- hay sau db push đều không lệch). Chỉ thêm: sự kiện cũ là "không phải cuộc họp" (is_meeting = false, các cột mới NULL); người tham gia cũ
-- nhận rsvp mặc định PENDING (chỉ đọc khi sự kiện là cuộc họp). Không sửa / xoá dữ liệu cũ. Chạy lại an toàn. Không BEGIN / COMMIT.

-- ── 1. Kiểu dữ liệu ───────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MeetingStatus') THEN
    CREATE TYPE "MeetingStatus" AS ENUM ('SCHEDULED', 'DONE', 'CANCELLED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MeetingMode') THEN
    CREATE TYPE "MeetingMode" AS ENUM ('ONLINE', 'OFFLINE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MeetingRsvp') THEN
    CREATE TYPE "MeetingRsvp" AS ENUM ('PENDING', 'ACCEPTED', 'TENTATIVE', 'DECLINED');
  END IF;
END $$;

-- ── 2. Cột cuộc họp trên time_block ───────────────────────────────────────────
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "is_meeting" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "meeting_status" "MeetingStatus";
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "meeting_area" "WorkArea";
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "customer_id" VARCHAR(30);
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "brand_id" VARCHAR(30);
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "project_id" VARCHAR(30);
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "meeting_mode" "MeetingMode";
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "location" VARCHAR(500);
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "working_link" VARCHAR(2000);
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "google_sync" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "google_sync_error" VARCHAR(300);

CREATE INDEX IF NOT EXISTS "time_block_customer_id_idx" ON "time_block"("customer_id");
CREATE INDEX IF NOT EXISTS "time_block_brand_id_idx" ON "time_block"("brand_id");
CREATE INDEX IF NOT EXISTS "time_block_project_id_idx" ON "time_block"("project_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'time_block_customer_id_fkey') THEN
    ALTER TABLE "time_block" ADD CONSTRAINT "time_block_customer_id_fkey"
      FOREIGN KEY ("customer_id") REFERENCES "crm_customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'time_block_brand_id_fkey') THEN
    ALTER TABLE "time_block" ADD CONSTRAINT "time_block_brand_id_fkey"
      FOREIGN KEY ("brand_id") REFERENCES "customer_brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'time_block_project_id_fkey') THEN
    ALTER TABLE "time_block" ADD CONSTRAINT "time_block_project_id_fkey"
      FOREIGN KEY ("project_id") REFERENCES "space_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. RSVP của người tham dự ─────────────────────────────────────────────────
ALTER TABLE "time_block_attendee" ADD COLUMN IF NOT EXISTS "rsvp" "MeetingRsvp" NOT NULL DEFAULT 'PENDING';
ALTER TABLE "time_block_attendee" ADD COLUMN IF NOT EXISTS "responded_at" TIMESTAMPTZ;

-- ── 4. Khách mời bên ngoài ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "time_block_guest" (
    "id" VARCHAR(30) NOT NULL,
    "blockId" VARCHAR(30) NOT NULL,
    "email" VARCHAR(200) NOT NULL,
    "rsvp" "MeetingRsvp" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "time_block_guest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "time_block_guest_blockId_email_key" ON "time_block_guest"("blockId", "email");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'time_block_guest_blockId_fkey') THEN
    ALTER TABLE "time_block_guest" ADD CONSTRAINT "time_block_guest_blockId_fkey"
      FOREIGN KEY ("blockId") REFERENCES "time_block"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
