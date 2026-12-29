-- Ogs OS — OGS-355 (file 2/2): space General (mã GEN) thành mẫu "Đơn giản" + Không gian General cho việc trong đó.
-- Chạy SAU file 1 (2026-12-29-ogs355-1-enum-general.sql — thêm SIMPLE / GENERAL / general vào enum) ở transaction riêng.
-- Anna chốt 29/12: dùng lại space "General" mã GEN Anna đã tạo bằng mẫu CRM, đổi loại CRM → SIMPLE, giữ nguyên việc đang có.
--
-- File làm (theo thứ tự):
--   1. Luật CHECK work_item_area_workspace_chk (OGS-171) nhận thêm GENERAL ↔ general.
--   2. Trigger điền Không gian khi thiếu (ogs_work_item_area_fill — OGS-171): space SIMPLE → GENERAL / general (cùng luật areaOfSpace /
--      workspaceFor ở src/lib/tasks/task-area-model.ts).
--   3. Space GEN:
--        - chưa có (máy dev / DB mới) → tạo space "General" mã GEN loại SIMPLE + loại việc "Task";
--        - đang là CRM → kiểm dữ liệu CHỈ CRM dùng: khách hàng, Deal, đối tác giới thiệu, chiến dịch, hoạt động khách gắn space.
--          Không có (chỉ có cấu hình mặc định lúc tạo: giai đoạn phễu, nguồn lead, danh mục khách…) → đổi loại tại chỗ CRM → SIMPLE. Cấu hình
--          mặc định giữ nguyên trong DB (space SIMPLE không hiện / không dùng; quay lui về CRM dùng lại được).
--          CÓ dữ liệu thật → DỪNG (RAISE EXCEPTION): Postgres huỷ cả file, DB giữ nguyên, bản đang chạy giữ nguyên. Không tự chuyển việc sang
--          space mới trong lúc phát hành (đổi số việc / loại việc / nhãn / sprint của từng việc — cần người duyệt). Bước xem trước bắt buộc
--          (npm run data:v63 -- preview --only OGS-355) đã báo trước trường hợp này ở cột Ghi chú.
--        - đã là SIMPLE (chạy lại) → giữ nguyên. Loại khác (SCRUM / HR_FIN…) → DỪNG, báo rõ (mã GEN đang dùng cho space khác).
--   4. Mọi việc của space GEN (kể cả việc đã xoá mềm) → Không gian GENERAL, workspace general. Không gian cũ ghi vào audit_log
--      (action 'work_item.area.ogs355', cột before); đổi loại space ghi 'space.type.ogs355' — file quay lui đọc lại để trả đúng giá trị cũ.
--   5. Mọi người dùng có vai V6.3 (cột user.v63_role có giá trị, không phải tài khoản hệ thống) → thành viên GEN (vai Thành viên). Đã là
--      thành viên → giữ nguyên. Người được gán vai V6.3 về sau: tự thêm ở src/lib/rbac/v63-admin.ts (setV63Role).
-- File có UPDATE dòng cũ → luật phát hành "bản có file SQL sửa dòng cũ" (README): mục chỉ xem trước OGS-355 ở
-- src/lib/import/data-fix-conversions.ts, Anna duyệt bảng trước khi gộp.
-- Quay lui: prisma/sql/manual/2026-12-29-ogs355-rollback.sql (cần bên kỹ thuật chạy tay).
-- Phát hành tự chạy 1 lần (sau db push + file 1). Chạy lại an toàn. Không BEGIN / COMMIT.

-- ── 1. CHECK Không gian ↔ workspace: thêm GENERAL ↔ general ─────────────────────
ALTER TABLE "work_item" DROP CONSTRAINT IF EXISTS "work_item_area_workspace_chk";
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_area_workspace_chk"
  CHECK (
    "area" IS NOT NULL AND "workspace" IS NOT NULL AND (
      ("area"::text = 'CLIENTS' AND "workspace"::text IN ('client', 'finance_legal'))
      OR ("area"::text = 'FINANCE' AND "workspace"::text = 'finance_legal')
      OR ("area"::text = 'PEOPLE' AND "workspace"::text = 'people')
      OR ("area"::text = 'INTERNAL' AND "workspace"::text IN ('business', 'ai_os'))
      OR ("area"::text = 'GENERAL' AND "workspace"::text = 'general')
    )
  ) NOT VALID;

-- ── 2. Trigger điền Không gian khi thiếu / khi đổi space: thêm SIMPLE → GENERAL ──
CREATE OR REPLACE FUNCTION ogs_work_item_area_fill() RETURNS trigger AS $$
DECLARE
  s_type text;
  s_key text;
  t_name text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Không đổi space và đã đủ → giữ nguyên. Đổi space mà nơi ghi gửi kèm Không gian mới → tin nơi ghi.
    IF NEW."spaceId" IS NOT DISTINCT FROM OLD."spaceId" AND NEW."area" IS NOT NULL AND NEW."workspace" IS NOT NULL THEN
      RETURN NEW;
    END IF;
    IF NEW."spaceId" IS DISTINCT FROM OLD."spaceId" AND NEW."area" IS DISTINCT FROM OLD."area"
       AND NEW."area" IS NOT NULL AND NEW."workspace" IS NOT NULL THEN
      RETURN NEW;
    END IF;
    IF NEW."spaceId" IS DISTINCT FROM OLD."spaceId" THEN
      NEW."area" := NULL;
      NEW."workspace" := NULL;
    END IF;
  ELSIF NEW."area" IS NOT NULL AND NEW."workspace" IS NOT NULL THEN
    RETURN NEW;
  END IF;

  SELECT s."type"::text, s."key" INTO s_type, s_key FROM "space" s WHERE s."id" = NEW."spaceId";
  IF NEW."area" IS NULL THEN
    SELECT t."name" INTO t_name FROM "work_item_type" t WHERE t."id" = NEW."typeId";
    NEW."area" := (CASE
      WHEN s_type = 'CRM' THEN 'CLIENTS'
      WHEN s_type = 'HR_FIN' AND (NEW."ops_group"::text = 'HR' OR (NEW."ops_group" IS NULL AND t_name = 'Việc HR')) THEN 'PEOPLE'
      WHEN s_type = 'HR_FIN' THEN 'FINANCE'
      WHEN s_type = 'SIMPLE' THEN 'GENERAL'
      ELSE 'INTERNAL'
    END)::"WorkArea";
  END IF;
  IF NEW."workspace" IS NULL THEN
    NEW."workspace" := (CASE NEW."area"::text
      WHEN 'CLIENTS' THEN 'client'
      WHEN 'FINANCE' THEN 'finance_legal'
      WHEN 'PEOPLE' THEN 'people'
      WHEN 'GENERAL' THEN 'general'
      ELSE (CASE WHEN upper(trim(coalesce(s_key, ''))) = 'OGS' THEN 'ai_os' ELSE 'business' END)
    END)::"WorkWorkspace";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── 3–5. Space GEN → SIMPLE, việc → GENERAL, thành viên V6.3 ─────────────────────
DO $$
DECLARE
  v_space_id text;
  v_type text;
  v_crm_rows bigint;
  v_member_role text;
BEGIN
  SELECT s."id", s."type"::text INTO v_space_id, v_type FROM "space" s WHERE upper(trim(s."key")) = 'GEN' LIMIT 1;

  IF v_space_id IS NULL THEN
    -- Chưa có space General (máy dev / DB mới) → tạo mới, mẫu Đơn giản (= createSpace loại SIMPLE: chỉ loại việc Task).
    v_space_id := 'ogs355' || substr(md5(random()::text || clock_timestamp()::text), 1, 20);
    INSERT INTO "space" ("id", "name", "key", "description", "type", "createdAt", "updatedAt")
    VALUES (v_space_id, 'General', 'GEN', 'Việc chung chưa thuộc Khách hàng, Tài chính, Nhân sự hay OS.', 'SIMPLE', now(), now());
    INSERT INTO "work_item_type" ("id", "name", "icon", "color", "sortOrder", "spaceId")
    VALUES ('ogs355t' || substr(md5(v_space_id), 1, 20), 'Task', '☑', '#3b82f6', 0, v_space_id);
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('ogs355s' || substr(md5(v_space_id || ':created'), 1, 20), NULL, 'space.type.ogs355', 'space', v_space_id,
            NULL, jsonb_build_object('type', 'SIMPLE', 'created', true, 'source', 'OGS-355'), now())
    ON CONFLICT ("id") DO NOTHING;
    RAISE NOTICE 'OGS-355: chưa có space GEN — đã tạo space General (GEN, SIMPLE) %', v_space_id;
  ELSIF v_type = 'CRM' THEN
    -- Dữ liệu chỉ CRM mới dùng (dữ liệu thật — không tính cấu hình mặc định lúc tạo space).
    SELECT
      (SELECT count(*) FROM "crm_customer" c WHERE c."spaceId" = v_space_id)
      + (SELECT count(*) FROM "crm_partner" p WHERE p."spaceId" = v_space_id)
      + (SELECT count(*) FROM "crm_campaign" g WHERE g."spaceId" = v_space_id)
      + (SELECT count(*) FROM "crm_customer_activity" a WHERE a."spaceId" = v_space_id)
      + (SELECT count(*) FROM "work_item" w JOIN "work_item_type" t ON t."id" = w."typeId"
           WHERE w."spaceId" = v_space_id AND t."name" = 'Deal')
    INTO v_crm_rows;
    IF v_crm_rows > 0 THEN
      RAISE EXCEPTION 'OGS-355: space GEN đang có % dòng dữ liệu CRM (khách / Deal / đối tác / chiến dịch / hoạt động khách) — không đổi loại tại chỗ. Cần làm cách dự phòng (chuyển việc sang space General mới) có người duyệt.', v_crm_rows;
    END IF;
    UPDATE "space" SET "type" = 'SIMPLE', "updatedAt" = now() WHERE "id" = v_space_id;
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('ogs355s' || substr(md5(v_space_id || ':type'), 1, 20), NULL, 'space.type.ogs355', 'space', v_space_id,
            jsonb_build_object('type', 'CRM'), jsonb_build_object('type', 'SIMPLE', 'source', 'OGS-355'), now())
    ON CONFLICT ("id") DO NOTHING;
    RAISE NOTICE 'OGS-355: đã đổi space GEN % từ CRM sang SIMPLE (tại chỗ, giữ nguyên việc)', v_space_id;
  ELSIF v_type <> 'SIMPLE' THEN
    RAISE EXCEPTION 'OGS-355: mã GEN đang dùng cho space loại % (không phải CRM / SIMPLE) — cần người quyết định trước khi phát hành', v_type;
  END IF;

  -- 4. Việc của space GEN → Không gian General (kể cả việc đã xoá mềm). Ghi Không gian cũ vào audit_log (quay lui trả đúng giá trị cũ).
  --    Trigger không đổi gì vì đã gửi đủ area + workspace.
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  SELECT 'ogs355w' || substr(md5(w."id"), 1, 20), NULL, 'work_item.area.ogs355', 'work_item', w."id",
         jsonb_build_object('area', w."area"::text, 'workspace', w."workspace"::text),
         jsonb_build_object('area', 'GENERAL', 'workspace', 'general', 'source', 'OGS-355'), now()
    FROM "work_item" w
   WHERE w."spaceId" = v_space_id
     AND (w."area" IS DISTINCT FROM 'GENERAL' OR w."workspace" IS DISTINCT FROM 'general')
  ON CONFLICT ("id") DO NOTHING;
  UPDATE "work_item"
     SET "area" = 'GENERAL', "workspace" = 'general'
   WHERE "spaceId" = v_space_id
     AND ("area" IS DISTINCT FROM 'GENERAL' OR "workspace" IS DISTINCT FROM 'general');

  -- 5. Thành viên: mọi người dùng V6.3 (không trùng người đã có).
  SELECT r."id" INTO v_member_role FROM "space_role" r WHERE r."spaceId" = v_space_id AND r."key" = 'member' LIMIT 1;
  INSERT INTO "space_member" ("id", "role", "createdAt", "spaceId", "userId", "spaceRoleId")
  SELECT 'ogs355' || substr(md5(v_space_id || ':' || u."id"), 1, 20), 'MEMBER', now(), v_space_id, u."id", v_member_role
    FROM "user" u
   WHERE u."v63_role" IS NOT NULL AND u."role"::text <> 'SYSTEM'
  ON CONFLICT ("spaceId", "userId") DO NOTHING;
END $$;

-- CHECK đã đúng cho mọi dòng (việc GEN vừa chuyển) → xác nhận luật cho dữ liệu cũ.
ALTER TABLE "work_item" VALIDATE CONSTRAINT "work_item_area_workspace_chk";
