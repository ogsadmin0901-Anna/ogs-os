-- Ogs OS — OGS-180: thông báo trong app V6.3 — phần db push không làm.
-- Cột mới của "notification" (category, context, read_at, work_item_id), enum "NotificationCategory" và bảng "notification_settings"
-- do `prisma db push` tạo từ prisma/schema.prisma. File này:
--   1. Đổi dữ liệu cũ sang nhóm (cùng bảng loại → nhóm với notificationGroupOf ở src/lib/notifications/notification-model.ts).
--   2. Thông báo cũ đã đọc: read_at = giờ tạo.
--   3. Gắn việc (work_item_id) cho thông báo cũ có link "/spaces/<space>/work-items/<id>" (để lọc dự án Riêng tư / HR & FIN lúc đọc)
--      và điền dòng ngữ cảnh "Tên space · mã việc".
--   4. Trigger giữ read ↔ read_at luôn khớp (mọi đường ghi, kể cả SQL tay); không có chiều Đã đọc → Chưa đọc; đã đọc giữ read_at cũ.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay:
--   npx prisma db execute --file prisma/sql/2026-12-19-ogs180-notifications.sql --schema prisma/schema.prisma
-- Chạy lại nhiều lần vẫn an toàn: chỉ đổi dòng còn ở giá trị mặc định / còn trống; hàm / trigger tạo lại.

-- ── 1. Nhóm theo loại chi tiết (dòng đã có nhóm khác "system" thì giữ) ──────────────
UPDATE "notification" SET "category" = 'chat'
WHERE "category" = 'system'
  AND "type" IN ('workitem_comment', 'subtask_comment', 'bug_comment', 'testcase_comment', 'goal_comment', 'calendar_comment', 'mention');

UPDATE "notification" SET "category" = 'assign'
WHERE "category" = 'system'
  AND "type" IN ('task_assigned', 'bug_assigned', 'goal_action_assigned');

UPDATE "notification" SET "category" = 'approve'
WHERE "category" = 'system'
  AND "type" IN ('task_review_request', 'task_review_approved', 'task_review_changes', 'agent_code_review', 'agent_plan_proposal',
                 'intake_accepted', 'intake_declined');

UPDATE "notification" SET "category" = 'due'
WHERE "category" = 'system'
  AND "type" IN ('deadline_reminder', 'task_reminder');

-- ── 2. Đã đọc → read_at = giờ tạo ──────────────────────────────────────────────────
UPDATE "notification" SET "read_at" = "createdAt" WHERE "read" = true AND "read_at" IS NULL;

-- ── 3. Gắn việc + ngữ cảnh cho thông báo cũ ─────────────────────────────────────────
UPDATE "notification" n
SET "work_item_id" = w."id"
FROM "work_item" w
WHERE n."work_item_id" IS NULL
  AND n."link" ~ '^/spaces/[^/?#]+/work-items/[A-Za-z0-9]{1,30}([/?#]|$)'
  AND w."id" = substring(n."link" from '^/spaces/[^/?#]+/work-items/([A-Za-z0-9]{1,30})');

UPDATE "notification" n
SET "context" = left(
  concat_ws(' · ',
    nullif(btrim(s."name"), ''),
    coalesce(nullif(w."task_code", ''), CASE WHEN w."taskNumber" IS NOT NULL THEN s."key" || '-' || w."taskNumber" END)
  ), 255)
FROM "work_item" w
LEFT JOIN "space" s ON s."id" = w."spaceId"
WHERE n."context" IS NULL
  AND n."work_item_id" = w."id";

-- ── 4. Trigger read ↔ read_at ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_notification_read_at() RETURNS trigger AS $$
BEGIN
  -- Đã đọc rồi: không quay về Chưa đọc, giữ nguyên giờ đọc cũ.
  IF TG_OP = 'UPDATE' AND OLD."read" THEN
    NEW."read" := true;
    NEW."read_at" := COALESCE(OLD."read_at", NEW."read_at", OLD."createdAt");
    RETURN NEW;
  END IF;
  IF NEW."read" AND NEW."read_at" IS NULL THEN
    NEW."read_at" := now();
  ELSIF NOT NEW."read" AND NEW."read_at" IS NOT NULL THEN
    NEW."read" := true;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ogs_notification_read_at ON "notification";
CREATE TRIGGER ogs_notification_read_at
  BEFORE INSERT OR UPDATE ON "notification"
  FOR EACH ROW EXECUTE FUNCTION ogs_notification_read_at();
