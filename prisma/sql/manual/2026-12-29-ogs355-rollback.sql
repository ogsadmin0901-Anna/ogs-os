-- Ogs OS — QUAY LUI OGS-355 (mẫu "Đơn giản" + Không gian General). CHẠY TAY — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
-- Cần bên kỹ thuật chạy SQL tay trên server (lý do: quay lui chỉ làm khi có sự cố, không được tự chạy ở lần phát hành nào).
--
-- File làm:
--   1. Space GEN về lại CRM — chỉ khi file 2026-12-29-ogs355-2-space-general.sql đã đổi CRM → SIMPLE (audit_log 'space.type.ogs355' có
--      before.type = 'CRM'). Space General do file đó TẠO MỚI (máy dev / DB mới) → để SIMPLE, việc trong đó về OS (bước 3).
--   2. Việc Không gian GENERAL của space GEN → Không gian TRƯỚC migration (audit_log 'work_item.area.ogs355', cột before). Việc tạo SAU
--      migration (không có dòng audit) → CLIENTS / client (luật OGS-171: việc ở space CRM là Khách hàng).
--   3. Space SIMPLE khác (tạo bằng mẫu Đơn giản sau khi phát hành) → SCRUM; việc GENERAL còn lại → INTERNAL / business (OS).
--   4. Trigger điền Không gian khi thiếu (ogs_work_item_area_fill) giữ bản OGS-355 (có nhánh SIMPLE → GENERAL, vô hại khi không còn space
--      SIMPLE nào ngoài space mới tạo). Luật CHECK giữ (vẫn nhận GENERAL ↔ general). Giá trị enum SIMPLE / GENERAL / general vẫn nằm trong
--      DB (Postgres không xoá được), không dùng nữa — prisma/schema.prisma cũng phải GIỮ 3 giá trị này (bỏ đi thì db push dừng vì mất dữ liệu).
--   Thành viên đã thêm vào GEN giữ nguyên (người dùng V6.3 vẫn là thành viên space General).
--
-- Kèm theo (không phải SQL — đổi biến môi trường máy chủ bằng server/push-env.sh rồi khởi động lại):
--   CREATE_STUDIO_TASK_OTHERS=0   → ẩn chip General ở form Tạo việc (mọi form).
--   SPACE_TEMPLATE_SIMPLE=0       → ẩn mẫu "Đơn giản" ở /spaces/new, createSpace từ chối loại SIMPLE.
--
-- Xem trước:
--   SELECT entity_type, entity_id, "before", "after", created_at FROM audit_log WHERE action IN ('space.type.ogs355', 'work_item.area.ogs355');
--   SELECT id, key, name, type FROM space WHERE type::text = 'SIMPLE' OR upper(key) = 'GEN';
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-29-ogs355-rollback.sql
-- Chạy lại an toàn (lần 2 không đổi gì thêm).

BEGIN;

DO $$
DECLARE
  v_gen text;
  v_was_crm boolean;
  v_items int;
  v_spaces int;
BEGIN
  SELECT s."id" INTO v_gen FROM "space" s WHERE upper(trim(s."key")) = 'GEN' LIMIT 1;
  -- Chỉ khi GEN đang là SIMPLE (chạy lại sau khi đã quay lui → bỏ qua).
  v_was_crm := v_gen IS NOT NULL
    AND EXISTS (SELECT 1 FROM "space" s WHERE s."id" = v_gen AND s."type"::text = 'SIMPLE')
    AND EXISTS (
    SELECT 1 FROM "audit_log" a
     WHERE a."action" = 'space.type.ogs355' AND a."entity_id" = v_gen AND a."before"->>'type' = 'CRM'
  );

  IF v_was_crm THEN
    -- 2. Việc của GEN: trả Không gian cũ theo audit_log; việc mới (không có audit) → Khách hàng. Đổi trước khi đổi loại space.
    UPDATE "work_item" w
       SET "area" = (a."before"->>'area')::"WorkArea", "workspace" = (a."before"->>'workspace')::"WorkWorkspace"
      FROM "audit_log" a
     WHERE a."action" = 'work_item.area.ogs355' AND a."entity_id" = w."id"
       AND w."spaceId" = v_gen AND w."area"::text = 'GENERAL'
       AND a."before"->>'area' IS NOT NULL AND a."before"->>'workspace' IS NOT NULL;
    UPDATE "work_item" SET "area" = 'CLIENTS', "workspace" = 'client'
     WHERE "spaceId" = v_gen AND "area"::text = 'GENERAL';
    -- 1. GEN về CRM.
    UPDATE "space" SET "type" = 'CRM', "updatedAt" = now() WHERE "id" = v_gen AND "type"::text = 'SIMPLE';
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('ogs355r' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'space.type.ogs355.rollback', 'space', v_gen,
            jsonb_build_object('type', 'SIMPLE'), jsonb_build_object('type', 'CRM', 'source', 'OGS-355-rollback'), now());
    RAISE NOTICE 'OGS-355 quay lui: space GEN % về CRM', v_gen;
  END IF;

  -- 3. Space SIMPLE còn lại → SCRUM (trừ space General do migration tạo mới — giữ SIMPLE để việc trong đó không lạc); việc GENERAL → OS.
  UPDATE "space" SET "type" = 'SCRUM', "updatedAt" = now()
   WHERE "type"::text = 'SIMPLE' AND "id" IS DISTINCT FROM v_gen;
  GET DIAGNOSTICS v_spaces = ROW_COUNT;
  UPDATE "work_item" SET "area" = 'INTERNAL', "workspace" = 'business' WHERE "area"::text = 'GENERAL';
  GET DIAGNOSTICS v_items = ROW_COUNT;
  RAISE NOTICE 'OGS-355 quay lui: % space SIMPLE khác → SCRUM, % việc General còn lại → OS', v_spaces, v_items;
END $$;

COMMIT;
