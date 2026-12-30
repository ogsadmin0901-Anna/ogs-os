-- Ogs OS — OGS-372: đồng bộ Google Calendar hai chiều cho Meeting. Chỉ THÊM: 1 kiểu dữ liệu, 2 bảng mới + ghép event cũ vào bảng mới.
--   - google_meeting_link: Meeting (time_block is_meeting) ↔ event Google (lịch, event, iCalUID, chuỗi lặp / buổi, etag, bản đã khớp, trạng thái).
--   - google_calendar_sync: lịch phụ "OGS Meeting" của từng người + syncToken.
-- Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều
-- không lệch). Bước 4 chỉ INSERT dòng ghép cho event cũ đã đẩy lên lịch chính (OGS-371) — không sửa / xoá dòng nào đang có.
-- Chạy lại an toàn (ON CONFLICT DO NOTHING, id cố định theo Meeting ID). Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-29-ogs372-meeting-google-sync-rollback.sql (chạy tay).

-- ── 1. Kiểu dữ liệu ───────────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GoogleSyncState') THEN
    CREATE TYPE "GoogleSyncState" AS ENUM ('NOT_CONNECTED', 'PENDING', 'SYNCED', 'ERROR', 'CONFLICT');
  END IF;
END $$;

-- ── 2. Bảng ghép Meeting ↔ event Google ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS "google_meeting_link" (
    "id" VARCHAR(30) NOT NULL,
    "meeting_id" VARCHAR(30) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "calendar_id" VARCHAR(1024) NOT NULL,
    "event_id" VARCHAR(1024) NOT NULL,
    "ical_uid" VARCHAR(1024),
    "recurring_event_id" VARCHAR(1024),
    "original_start_time" VARCHAR(40),
    "etag" VARCHAR(200),
    "google_updated_at" TIMESTAMPTZ(3),
    "last_synced_snapshot" JSONB,
    "sync_state" "GoogleSyncState" NOT NULL DEFAULT 'PENDING',
    "last_error" VARCHAR(300),
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "next_retry_at" TIMESTAMPTZ(3),
    "conflict" JSONB,
    "external_organizer" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "google_meeting_link_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "google_meeting_link_calendar_id_event_id_key" ON "google_meeting_link"("calendar_id", "event_id");
CREATE UNIQUE INDEX IF NOT EXISTS "google_meeting_link_meeting_id_user_id_key" ON "google_meeting_link"("meeting_id", "user_id");
CREATE INDEX IF NOT EXISTS "google_meeting_link_user_id_sync_state_idx" ON "google_meeting_link"("user_id", "sync_state");
CREATE INDEX IF NOT EXISTS "google_meeting_link_ical_uid_idx" ON "google_meeting_link"("ical_uid");
CREATE INDEX IF NOT EXISTS "google_meeting_link_recurring_event_id_idx" ON "google_meeting_link"("recurring_event_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'google_meeting_link_meeting_id_fkey') THEN
    ALTER TABLE "google_meeting_link" ADD CONSTRAINT "google_meeting_link_meeting_id_fkey"
      FOREIGN KEY ("meeting_id") REFERENCES "time_block"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'google_meeting_link_user_id_fkey') THEN
    ALTER TABLE "google_meeting_link" ADD CONSTRAINT "google_meeting_link_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. Lịch "OGS Meeting" của từng người ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS "google_calendar_sync" (
    "user_id" VARCHAR(30) NOT NULL,
    "google_email" VARCHAR(255) NOT NULL,
    "app_scope" BOOLEAN NOT NULL DEFAULT false,
    "calendar_id" VARCHAR(1024),
    "sync_token" TEXT,
    "last_full_sync_at" TIMESTAMPTZ(3),
    "last_incremental_at" TIMESTAMPTZ(3),
    "last_error" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "google_calendar_sync_pkey" PRIMARY KEY ("user_id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "google_calendar_sync_calendar_id_key" ON "google_calendar_sync"("calendar_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'google_calendar_sync_user_id_fkey') THEN
    ALTER TABLE "google_calendar_sync" ADD CONSTRAINT "google_calendar_sync_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 4. Ghép event cũ trên lịch chính (OGS-371) vào bảng mới ──────────────────
-- Event để nguyên chỗ (Anna chốt), calendar_id = 'primary:<chủ lịch>' → OS vẫn sửa / hủy đúng event đó, không đọc lịch chính.
-- Không có bản đã khớp (last_synced_snapshot NULL) → lần sửa sau đẩy toàn bộ nội dung OS (như trước). Lỗi đồng bộ cũ → trạng thái Lỗi.
INSERT INTO "google_meeting_link" ("id", "meeting_id", "user_id", "calendar_id", "event_id", "sync_state", "last_error", "updated_at")
SELECT
  'gml' || substr(md5(tb."id" || ':ogs372'), 1, 25),
  tb."id",
  tb."googleOwnerId",
  'primary:' || tb."googleOwnerId",
  tb."googleEventId",
  (CASE WHEN tb."google_sync_error" IS NULL THEN 'SYNCED' ELSE 'ERROR' END)::"GoogleSyncState",
  tb."google_sync_error",
  CURRENT_TIMESTAMP
FROM "time_block" tb
JOIN "user" u ON u."id" = tb."googleOwnerId"
WHERE tb."is_meeting" = true
  AND tb."googleEventId" IS NOT NULL
  AND tb."googleOwnerId" IS NOT NULL
ON CONFLICT DO NOTHING;
