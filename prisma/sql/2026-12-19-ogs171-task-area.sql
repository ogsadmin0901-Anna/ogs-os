-- Ogs OS — OGS-171: Không gian (area) + workspace của việc — phần db push không làm.
-- Cột / bảng / enum mới (work_item.area / workspace / brand_id / service_id / start_at / source_of_growth / task_group / team_id,
-- customer_brand, idempotency_key, enum WorkArea / WorkWorkspace) do `prisma db push` tạo từ prisma/schema.prisma. File này:
--   1. Gán Không gian cho việc cũ (cùng luật src/lib/tasks/task-area-model.ts — areaOfSpace / workspaceFor):
--        - Space CRM (Clients)            → CLIENTS / client
--        - Space HR_FIN (HR & FIN)        → PEOPLE / people nếu là việc nhân sự, còn lại FINANCE / finance_legal.
--          "Việc nhân sự" = ops_group = 'HR'; ops_group trống thì xét loại việc tên "Việc HR" (loại nạp sẵn của OGS-148).
--          ops_group = 'FIN' / loại khác (Việc FIN, Việc định kỳ, Hồ sơ/Phê duyệt) → FINANCE.
--        - Space còn lại (SCRUM, DISCOVERY) và việc không thuộc space → INTERNAL; space mã OGS → ai_os, còn lại → business.
--   2. Trigger điền area / workspace khi đường ghi nào đó không gửi (nhập file, đề xuất Discovery…) và khi việc đổi space.
--   3. CHECK: mọi việc đều có area + workspace, và workspace khớp Không gian.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại vẫn an toàn: UPDATE chỉ sửa dòng còn trống, hàm / trigger tạo lại,
-- ràng buộc đã có thì bỏ qua.

-- ── 1. Gán Không gian cho việc cũ ──────────────────────────────────────────────
UPDATE "work_item" w SET
  "area" = (CASE
    WHEN s."type"::text = 'CRM' THEN 'CLIENTS'
    WHEN s."type"::text = 'HR_FIN' AND (w."ops_group"::text = 'HR' OR (w."ops_group" IS NULL AND t."name" = 'Việc HR')) THEN 'PEOPLE'
    WHEN s."type"::text = 'HR_FIN' THEN 'FINANCE'
    ELSE 'INTERNAL'
  END)::"WorkArea"
FROM "work_item" w2
LEFT JOIN "space" s ON s."id" = w2."spaceId"
LEFT JOIN "work_item_type" t ON t."id" = w2."typeId"
WHERE w2."id" = w."id" AND w."area" IS NULL;

UPDATE "work_item" w SET
  "workspace" = (CASE w."area"::text
    WHEN 'CLIENTS' THEN 'client'
    WHEN 'FINANCE' THEN 'finance_legal'
    WHEN 'PEOPLE' THEN 'people'
    ELSE (CASE WHEN upper(trim(coalesce(s."key", ''))) = 'OGS' THEN 'ai_os' ELSE 'business' END)
  END)::"WorkWorkspace"
FROM "work_item" w2
LEFT JOIN "space" s ON s."id" = w2."spaceId"
WHERE w2."id" = w."id" AND w."workspace" IS NULL;

-- ── 2. Trigger điền khi thiếu / khi đổi space ──────────────────────────────────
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
      ELSE 'INTERNAL'
    END)::"WorkArea";
  END IF;
  IF NEW."workspace" IS NULL THEN
    NEW."workspace" := (CASE NEW."area"::text
      WHEN 'CLIENTS' THEN 'client'
      WHEN 'FINANCE' THEN 'finance_legal'
      WHEN 'PEOPLE' THEN 'people'
      ELSE (CASE WHEN upper(trim(coalesce(s_key, ''))) = 'OGS' THEN 'ai_os' ELSE 'business' END)
    END)::"WorkWorkspace";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS work_item_area_fill ON "work_item";
CREATE TRIGGER work_item_area_fill BEFORE INSERT OR UPDATE OF "spaceId", "area", "workspace" ON "work_item"
  FOR EACH ROW EXECUTE FUNCTION ogs_work_item_area_fill();

-- ── 3. CHECK: luôn có Không gian, workspace khớp Không gian ────────────────────
DO $$ BEGIN
  ALTER TABLE "work_item" ADD CONSTRAINT "work_item_area_workspace_chk"
    CHECK (
      "area" IS NOT NULL AND "workspace" IS NOT NULL AND (
        ("area"::text = 'CLIENTS' AND "workspace"::text IN ('client', 'finance_legal'))
        OR ("area"::text = 'FINANCE' AND "workspace"::text = 'finance_legal')
        OR ("area"::text = 'PEOPLE' AND "workspace"::text = 'people')
        OR ("area"::text = 'INTERNAL' AND "workspace"::text IN ('business', 'ai_os'))
      )
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

