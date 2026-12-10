-- Ogs OS — OGS-37 (CHAT-01): kênh công ty / kênh dự án, mục đích, quy tắc lưu, link kênh ngoài của dự án.
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-09-ogs37-chat-channel-kind.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (cột / bảng / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma đặt).
-- Chạy lại nhiều lần vẫn an toàn.
-- Code đã tự coi kênh có projectId là kênh dự án Riêng tư (src/lib/chat-access.ts) — file này để dữ liệu khớp với luật đó.

-- ── 1. Cột mới của kênh ──────────────────────────────────────────────────────
ALTER TABLE "chat_channel" ADD COLUMN IF NOT EXISTS "kind" VARCHAR(20) NOT NULL DEFAULT 'company';
ALTER TABLE "chat_channel" ADD COLUMN IF NOT EXISTS "purpose" VARCHAR(500);
ALTER TABLE "chat_channel" ADD COLUMN IF NOT EXISTS "retentionNote" VARCHAR(200);
ALTER TABLE "chat_channel" ADD COLUMN IF NOT EXISTS "projectName" VARCHAR(160);

-- ── 2. Bảng link kênh ngoài của dự án ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS "project_external_channel" (
  "id"          VARCHAR(30)   NOT NULL,
  "projectId"   VARCHAR(30)   NOT NULL,
  "label"       VARCHAR(100)  NOT NULL,
  "url"         VARCHAR(2000) NOT NULL,
  "platform"    VARCHAR(20)   NOT NULL DEFAULT 'other',
  "createdById" VARCHAR(30),
  "createdAt"   TIMESTAMPTZ   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_external_channel_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "project_external_channel_projectId_idx" ON "project_external_channel"("projectId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_external_channel_projectId_fkey') THEN
    ALTER TABLE "project_external_channel" ADD CONSTRAINT "project_external_channel_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "space_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. Kênh đang gắn dự án → loại Dự án, Công khai → Riêng tư. Thành viên kênh giữ nguyên (không đụng channel_member). ──
-- Trigger chat_channel_notify (UPDATE OF type) báo các máy đang mở Chat tải lại danh sách kênh.
UPDATE "chat_channel"
SET "kind" = 'project'
WHERE "projectId" IS NOT NULL AND "type" <> 'DM' AND "kind" <> 'project';

UPDATE "chat_channel"
SET "type" = 'PRIVATE'
WHERE "projectId" IS NOT NULL AND "type" = 'PUBLIC';
