-- Ogs OS — OGS-314: tick Done đồng bộ giữa các máy (PC / iPhone) — phần db push không làm.
-- Trigger trên "work_item" và "subtask": CHỈ khi cột "status" đổi thì phát 1 sự kiện qua kênh pubsub của chat (pg_notify 'chat_event' — tiến
-- trình web đang LISTEN sẵn kênh này, src/lib/chat-pubsub.ts). Sự kiện chỉ mang mã: loại (item / subtask), id, id việc chứa (subtask → việc
-- cha), id space, trạng thái mới — KHÔNG mang tên / nội dung việc. Máy nhận tự tải lại theo quyền người đang đăng nhập
-- (src/hooks/use-task-status-sync.ts). pg_notify chỉ gửi khi giao dịch COMMIT → máy nhận luôn đọc được trạng thái đã lưu.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS rồi tạo lại.
-- Không BEGIN / COMMIT. Lưu ý: tạo trigger khoá bảng "work_item" / "subtask" một lúc rất ngắn — nên phát hành lúc ít người dùng.

-- ── 1. Việc (work_item) ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_work_item_status_notify() RETURNS trigger AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    PERFORM pg_notify('chat_event', json_build_object(
      'type', 'work_item_status',
      'kind', 'item',
      'id', NEW."id",
      'workItemId', NEW."id",
      'spaceId', NEW."spaceId",
      'status', NEW."status"
    )::text);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "work_item_status_notify" ON "work_item";
CREATE TRIGGER "work_item_status_notify" AFTER UPDATE OF "status" ON "work_item"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status") EXECUTE FUNCTION ogs_work_item_status_notify();

-- ── 2. Việc con (subtask — cũng có ô tick) ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_subtask_status_notify() RETURNS trigger AS $$
DECLARE
  space_id text;
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    SELECT w."spaceId" INTO space_id FROM "work_item" w WHERE w."id" = NEW."workItemId";
    PERFORM pg_notify('chat_event', json_build_object(
      'type', 'work_item_status',
      'kind', 'subtask',
      'id', NEW."id",
      'workItemId', NEW."workItemId",
      'spaceId', space_id,
      'status', NEW."status"
    )::text);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "subtask_status_notify" ON "subtask";
CREATE TRIGGER "subtask_status_notify" AFTER UPDATE OF "status" ON "subtask"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status") EXECUTE FUNCTION ogs_subtask_status_notify();
