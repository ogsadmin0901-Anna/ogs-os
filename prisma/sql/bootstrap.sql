-- Ogs OS — phần DB mà `prisma db push` KHÔNG tự tạo (hàm, trigger, cột sinh tự động, dữ liệu mẫu).
-- Chạy SAU `prisma db push`. Chạy lại nhiều lần vẫn an toàn.
--   npm run db:bootstrap
-- Nguồn: arena-qms prisma/manual-migrations 2026-11-03 (work-item-sprint), 2026-11-09a (agent-memory), 2026-11-18e (named-workflows).

-- ── 1. Tìm kiếm bộ nhớ agent (bỏ dấu tiếng Việt) ─────────────────────────────
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION public.agent_memory_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

CREATE OR REPLACE FUNCTION public.agent_memory_search_doc(p_title text, p_summary text, p_tags text[], p_content text)
  RETURNS tsvector
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT setweight(to_tsvector('simple'::regconfig, public.agent_memory_unaccent(coalesce(p_title, ''))), 'A')
      || setweight(to_tsvector('simple'::regconfig, public.agent_memory_unaccent(coalesce(array_to_string(p_tags, ' '), ''))), 'A')
      || setweight(to_tsvector('simple'::regconfig, public.agent_memory_unaccent(coalesce(p_summary, ''))), 'B')
      || setweight(to_tsvector('simple'::regconfig, public.agent_memory_unaccent(coalesce(p_content, ''))), 'C')
$$;

-- db push tạo "search" là cột tsvector thường → đổi thành cột GENERATED (chỉ khi chưa phải).
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'agent_memory' AND column_name = 'search' AND is_generated = 'NEVER'
  ) THEN
    ALTER TABLE "agent_memory" DROP COLUMN "search";
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_name = 'agent_memory' AND column_name = 'search'
  ) THEN
    ALTER TABLE "agent_memory" ADD COLUMN "search" tsvector GENERATED ALWAYS AS (
      public.agent_memory_search_doc("title", "summary", "tags"::text[], "content")
    ) STORED;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "agent_memory_tags_idx"   ON "agent_memory" USING GIN ("tags");
CREATE INDEX IF NOT EXISTS "agent_memory_roles_idx"  ON "agent_memory" USING GIN ("roles");
CREATE INDEX IF NOT EXISTS "agent_memory_search_idx" ON "agent_memory" USING GIN ("search");

-- ── 2. Lịch sử sprint của việc (work_item_sprint) ────────────────────────────
CREATE OR REPLACE FUNCTION "work_item_sprint_track"() RETURNS trigger AS $$
BEGIN
  IF NEW."sprintId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."sprintId" IS DISTINCT FROM OLD."sprintId") THEN
    INSERT INTO "work_item_sprint" ("workItemId", "sprintId") VALUES (NEW."id", NEW."sprintId")
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "work_item_sprint_track" ON "work_item";
CREATE TRIGGER "work_item_sprint_track"
  AFTER INSERT OR UPDATE OF "sprintId" ON "work_item"
  FOR EACH ROW EXECUTE FUNCTION "work_item_sprint_track"();

-- ── Nhân sự (OGS-13): mỗi ô (kênh, ngành hàng) tối đa 1 OWNER ──────────────────
-- Server đã kiểm (src/actions/hr-employees.ts); index này chặn nốt 2 lượt lưu cùng lúc. db push không tạo được index một phần.
CREATE UNIQUE INDEX IF NOT EXISTS "hr_channel_assignment_owner_uq"
  ON "hr_channel_assignment" ("channelId", "industryId") WHERE "role" = 'OWNER';

-- ── Lương nhân viên (OGS-68): dòng lương chỉ THÊM, không sửa ──────────────────
-- App không có lệnh sửa dòng lương (src/actions/hr-salary.ts chỉ thêm dòng hiệu lực mới); trigger chặn nốt mọi lệnh UPDATE đổi
-- giá trị. Chỉ bắt các cột giá trị — "createdById" vẫn được SetNull khi xoá User. Xoá NV vẫn xoá dòng theo cascade.
CREATE OR REPLACE FUNCTION "hr_employee_salary_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'hr_employee_salary: dòng lương chỉ được thêm, không được sửa (OGS-68)';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "hr_employee_salary_append_only" ON "hr_employee_salary";
CREATE TRIGGER "hr_employee_salary_append_only"
  BEFORE UPDATE OF "employeeId", "effectiveFrom", "baseSalary", "phoneAllowance", "travelAllowance", "mealAllowance", "gross", "reason", "createdAt"
  ON "hr_employee_salary"
  FOR EACH ROW EXECUTE FUNCTION "hr_employee_salary_append_only"();

-- ── Đầu mối khách CRM (OGS-59): mỗi khách tối đa 1 đầu mối chính ────────────────
-- Server đã giữ (src/actions/crm-customer-contacts.ts bỏ chính cũ trong cùng transaction); index này chặn nốt 2 lượt lưu cùng lúc.
CREATE UNIQUE INDEX IF NOT EXISTS "crm_customer_contact_primary_uq"
  ON "crm_customer_contact" ("customerId") WHERE "isPrimary";
