-- Ogs OS — OGS-413: Meeting PR2 (Create Studio V3 · US5) — họp lặp, nhắc trước, tài liệu chuẩn bị, biên bản + việc cần làm → Task.
-- Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều
-- không lệch). CHỈ THÊM: 3 cột rỗng được trên time_block (cuộc họp / sự kiện cũ: không lặp, không nhắc, chưa có biên bản), 4 bảng mới.
-- Không bỏ default / NOT NULL của cột đang có, không sửa / xoá dữ liệu cũ. Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "meeting_reminder", "meeting_action_item", "meeting_prep_doc"; ALTER TABLE "time_block"
-- DROP COLUMN IF EXISTS "series_id", DROP COLUMN IF EXISTS "reminder_minutes", DROP COLUMN IF EXISTS "meeting_minutes";
-- DROP TABLE IF EXISTS "meeting_series"; DROP TYPE IF EXISTS "MeetingFrequency"; — và bỏ các model tương ứng trong prisma/schema.prisma.

-- ── 1. Kiểu dữ liệu ───────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'MeetingFrequency') THEN
    CREATE TYPE "MeetingFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');
  END IF;
END $$;

-- ── 2. Chuỗi họp lặp ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "meeting_series" (
    "id" VARCHAR(30) NOT NULL,
    "frequency" "MeetingFrequency" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "created_by_id" VARCHAR(30) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_series_pkey" PRIMARY KEY ("id")
);

-- ── 3. Cột mới trên time_block (rỗng được) ────────────────────────────────────
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "series_id" VARCHAR(30);
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "reminder_minutes" INTEGER;
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "meeting_minutes" TEXT;

CREATE INDEX IF NOT EXISTS "time_block_series_id_idx" ON "time_block"("series_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'time_block_series_id_fkey') THEN
    ALTER TABLE "time_block" ADD CONSTRAINT "time_block_series_id_fkey"
      FOREIGN KEY ("series_id") REFERENCES "meeting_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 4. Tài liệu chuẩn bị ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "meeting_prep_doc" (
    "id" VARCHAR(30) NOT NULL,
    "meeting_id" VARCHAR(30) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "url" VARCHAR(2000) NOT NULL,
    "created_by_id" VARCHAR(30) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_prep_doc_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "meeting_prep_doc_meeting_id_idx" ON "meeting_prep_doc"("meeting_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meeting_prep_doc_meeting_id_fkey') THEN
    ALTER TABLE "meeting_prep_doc" ADD CONSTRAINT "meeting_prep_doc_meeting_id_fkey"
      FOREIGN KEY ("meeting_id") REFERENCES "time_block"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 5. Việc cần làm của biên bản (task_id UNIQUE — bấm Tạo Task 2 lần không ra 2 Task) ──
CREATE TABLE IF NOT EXISTS "meeting_action_item" (
    "id" VARCHAR(30) NOT NULL,
    "meeting_id" VARCHAR(30) NOT NULL,
    "content" VARCHAR(500) NOT NULL,
    "assignee_id" VARCHAR(30) NOT NULL,
    "due_date" DATE,
    "task_id" VARCHAR(30),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_action_item_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "meeting_action_item_task_id_key" ON "meeting_action_item"("task_id");
CREATE INDEX IF NOT EXISTS "meeting_action_item_meeting_id_idx" ON "meeting_action_item"("meeting_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meeting_action_item_meeting_id_fkey') THEN
    ALTER TABLE "meeting_action_item" ADD CONSTRAINT "meeting_action_item_meeting_id_fkey"
      FOREIGN KEY ("meeting_id") REFERENCES "time_block"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meeting_action_item_assignee_id_fkey') THEN
    ALTER TABLE "meeting_action_item" ADD CONSTRAINT "meeting_action_item_assignee_id_fkey"
      FOREIGN KEY ("assignee_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meeting_action_item_task_id_fkey') THEN
    ALTER TABLE "meeting_action_item" ADD CONSTRAINT "meeting_action_item_task_id_fkey"
      FOREIGN KEY ("task_id") REFERENCES "work_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 6. Đã nhắc trước cuộc họp (khoá cuộc họp + người: không gửi trùng) ─────────
CREATE TABLE IF NOT EXISTS "meeting_reminder" (
    "meeting_id" VARCHAR(30) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meeting_reminder_pkey" PRIMARY KEY ("meeting_id", "user_id")
);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meeting_reminder_meeting_id_fkey') THEN
    ALTER TABLE "meeting_reminder" ADD CONSTRAINT "meeting_reminder_meeting_id_fkey"
      FOREIGN KEY ("meeting_id") REFERENCES "time_block"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Mốc nhắc chỉ nhận 5 / 15 / 30 / 60 phút (NULL = không nhắc). Cột mới, chưa có dòng nào vi phạm.
ALTER TABLE "time_block" DROP CONSTRAINT IF EXISTS "time_block_reminder_minutes_check";
ALTER TABLE "time_block" ADD CONSTRAINT "time_block_reminder_minutes_check"
  CHECK ("reminder_minutes" IS NULL OR "reminder_minutes" IN (5, 15, 30, 60));
