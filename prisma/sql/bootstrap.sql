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
-- OGS-140: ngành không bắt buộc — "industryId" null = phụ trách CẢ KÊNH. Index trên bỏ qua NULL nên cần thêm:
-- (a) mỗi kênh tối đa 1 OWNER cả kênh; (b) 1 người không có 2 dòng cả kênh trên cùng 1 kênh. Server đã kiểm (hr-model.ts);
-- 2 index này chặn 2 lượt lưu cùng lúc. Tên index (a) có "channel_owner" để server đổi lỗi trùng ra câu dễ hiểu.
CREATE UNIQUE INDEX IF NOT EXISTS "hr_channel_assignment_channel_owner_uq"
  ON "hr_channel_assignment" ("channelId") WHERE "role" = 'OWNER' AND "industryId" IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "hr_channel_assignment_all_industries_uq"
  ON "hr_channel_assignment" ("employeeId", "channelId") WHERE "industryId" IS NULL;

-- ── Mã việc TASK-#### (OGS-35): 1 dãy toàn hệ thống, chỉ tăng ─────────────────
-- Cột "task_code" (unique) do db push tạo. Mọi đường tạo việc (form, Tạo nhanh, CRM, dự án, API agent, nhập file) đều nhận mã qua
-- trigger BEFORE INSERT → 2 người tạo cùng lúc không trùng. Khoá KEY-n theo space (taskNumber) giữ nguyên làm "Mã cũ".
-- Định dạng: "TASK-" + số đệm 4 chữ số; ≥ 10000 thì dài thêm (giống formatTaskCode ở src/lib/work-item-task-code.ts).
CREATE SEQUENCE IF NOT EXISTS "work_item_task_code_seq" AS bigint START WITH 1 MINVALUE 1;

CREATE OR REPLACE FUNCTION "work_item_task_code_format"(n bigint) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT 'TASK-' || CASE WHEN n < 10000 THEN lpad(n::text, 4, '0') ELSE n::text END $$;

CREATE OR REPLACE FUNCTION "work_item_task_code_assign"() RETURNS trigger AS $$
BEGIN
  IF NEW."task_code" IS NULL THEN
    NEW."task_code" := "work_item_task_code_format"(nextval('"work_item_task_code_seq"'));
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- Unique: DB thật có từ OGS-35 (tạo ở đây). OGS-230: schema.prisma cũng khai đúng tên này (@unique(map: "work_item_task_code_uq")) nên
-- db push không còn xoá nó; dòng dưới giữ lại cho DB nào chưa có (IF NOT EXISTS — có rồi thì bỏ qua).
CREATE UNIQUE INDEX IF NOT EXISTS "work_item_task_code_uq" ON "work_item" ("task_code");

DROP TRIGGER IF EXISTS "work_item_task_code_assign" ON "work_item";
CREATE TRIGGER "work_item_task_code_assign"
  BEFORE INSERT ON "work_item"
  FOR EACH ROW EXECUTE FUNCTION "work_item_task_code_assign"();

-- Dãy không bao giờ lùi: đưa lên ≥ số TASK lớn nhất đang có (vd dữ liệu chép từ nơi khác) trước khi đánh bù.
DO $$
DECLARE mx bigint; cur bigint; called boolean;
BEGIN
  SELECT COALESCE(MAX(substring("task_code" FROM 6)::bigint), 0) INTO mx FROM "work_item" WHERE "task_code" ~ '^TASK-[0-9]+$';
  SELECT last_value, is_called INTO cur, called FROM "work_item_task_code_seq";
  IF mx > 0 AND (NOT called OR cur < mx) THEN PERFORM setval('"work_item_task_code_seq"', mx, true); END IF;
END $$;

-- Đánh bù việc chưa có mã theo createdAt tăng dần (lần đầu = mọi việc cũ; lần sau = không còn gì). Chạy lại an toàn.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "id" FROM "work_item" WHERE "task_code" IS NULL ORDER BY "createdAt", "id" LOOP
    UPDATE "work_item" SET "task_code" = "work_item_task_code_format"(nextval('"work_item_task_code_seq"')) WHERE "id" = r."id";
  END LOOP;
END $$;

-- ── Lương nhân viên (OGS-68): dòng lương chỉ THÊM, không sửa ──────────────────
-- App không có lệnh sửa dòng lương (src/actions/hr-salary.ts chỉ thêm dòng hiệu lực mới); trigger chặn nốt mọi lệnh UPDATE đổi
-- giá trị. Chỉ bắt các cột giá trị — "createdById" vẫn được SetNull khi xoá User. Xoá NV vẫn xoá dòng theo cascade.
CREATE OR REPLACE FUNCTION "hr_employee_salary_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'hr_employee_salary: dòng lương chỉ được thêm, không được sửa (OGS-68)';
END $$ LANGUAGE plpgsql;

-- OGS-422: thêm 2 cột thưởng "bonusAmount", "bonusNote" — như OGS-230 chỉ đưa vào trigger khi DB ĐÃ CÓ đủ 2 cột (db push dừng → script
-- phát hành chạy lại file này lúc DB còn schema cũ; viết cứng tên cột thì CREATE lỗi sau khi DROP đã chạy → mất trigger).
-- "approvedById" (người duyệt, chỉ ghi lại) KHÔNG khoá, như "createdById": xoá User phải SetNull được; app không có lệnh sửa cột này.
DROP TRIGGER IF EXISTS "hr_employee_salary_append_only" ON "hr_employee_salary";
DO $$
DECLARE
  cols text := '"employeeId", "effectiveFrom", "baseSalary", "phoneAllowance", "travelAllowance", "mealAllowance", "gross", "reason", "createdAt"';
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'hr_employee_salary'
        AND column_name IN ('bonusAmount', 'bonusNote')) = 2 THEN
    cols := cols || ', "bonusAmount", "bonusNote"';
  END IF;
  EXECUTE 'CREATE TRIGGER "hr_employee_salary_append_only" BEFORE UPDATE OF ' || cols
    || ' ON "hr_employee_salary" FOR EACH ROW EXECUTE FUNCTION "hr_employee_salary_append_only"()';
END $$;

-- ── Đầu mối khách CRM (OGS-59): mỗi khách tối đa 1 đầu mối chính ────────────────
-- Server đã giữ (src/actions/crm-customer-contacts.ts bỏ chính cũ trong cùng transaction); index này chặn nốt 2 lượt lưu cùng lúc.
CREATE UNIQUE INDEX IF NOT EXISTS "crm_customer_contact_primary_uq"
  ON "crm_customer_contact" ("customerId") WHERE "isPrimary";

-- ── Quyền riêng từng người (OGS-166): mỗi (người, quyền) tối đa 1 dòng còn hiệu lực ───
-- Thu hồi = revoked_at (không xoá dòng). Server đã kiểm (src/lib/rbac/v63-admin.ts grantPermission); index này chặn 2 lượt cấp cùng lúc.
CREATE UNIQUE INDEX IF NOT EXISTS "user_permissions_active_uq"
  ON "user_permissions" ("user_id", "permission") WHERE "revoked_at" IS NULL;

-- ── Mốc dự án & nhắc hạn (OGS-66) ──────────────────────────────────────────────
-- Mỗi mốc (Epic) tối đa 1 việc Finance: 2 người bấm "Tạo việc cho Finance" cùng lúc → lượt sau vướng index này, mở lại việc đã có
-- (src/actions/milestones.ts). db push không thêm được unique trên cột đã có (báo "có thể mất dữ liệu") nên tạo ở đây.
CREATE UNIQUE INDEX IF NOT EXISTS "work_item_finance_work_item_uq"
  ON "work_item" ("finance_work_item_id") WHERE "finance_work_item_id" IS NOT NULL;

-- Nhắc hạn không trùng: cùng việc + người nhận + giờ nhắc chỉ có 1 dòng Chờ gửi / Đã gửi (dòng Đã hủy không tính → tạo lại được).
CREATE UNIQUE INDEX IF NOT EXISTS "work_reminder_active_uq"
  ON "work_reminder" ("work_item_id", "recipient_id", "remind_at") WHERE "status" IN ('PENDING', 'SENT');

-- ── Import một lần dữ liệu cũ (OGS-70): 1 dòng nguồn chỉ có 1 bản ghi còn hiệu lực ─────────
-- Chạy lại cùng file → dòng đã có liên kết ở lô chưa hoàn tác bị bỏ qua (src/lib/import/engine.ts); index này chặn nốt 2 lệnh
-- chạy cùng lúc. Hoàn tác lô → rolledBackAt có giá trị → nhập lại được.
CREATE UNIQUE INDEX IF NOT EXISTS "import_record_active_uq"
  ON "import_record" ("source", "sheet", "sourceKey", "entityType") WHERE "rolledBackAt" IS NULL;

-- ── Mẫu quy trình (OGS-67): phiên bản / bước mẫu tạo xong KHÔNG sửa; hạn tương đối ≥ 0 ──────────────────
-- Đổi mẫu = THÊM phiên bản mới: seed src/lib/process-templates/seed.ts (bản code) hoặc màn sửa mẫu /ceo/process-templates (OGS-429 —
-- src/lib/process-templates/template-version-server.ts). Trigger chặn mọi UPDATE đổi nội dung. Xoá mẫu vẫn xoá phiên bản / bước theo cascade.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_template_step_offset_days_check') THEN
    ALTER TABLE "process_template_step" ADD CONSTRAINT "process_template_step_offset_days_check" CHECK ("offsetDays" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_template_step_pic_role_check') THEN
    ALTER TABLE "process_template_step" ADD CONSTRAINT "process_template_step_pic_role_check"
      CHECK ("picRole" IS NULL OR "picRole" IN ('PROJECT_LEAD', 'BRAND_OWNER'));
  END IF;
END $$;

-- OGS-429: file SQL của task ghi bù cột mới cho phiên bản ĐÃ CÓ (nguồn, mã bản code) bằng `SET LOCAL ogs.process_template_backfill = 'on'`
-- — chỉ trong giao dịch của file đó. App không bao giờ bật cờ này.
CREATE OR REPLACE FUNCTION "process_template_version_immutable"() RETURNS trigger AS $$
BEGIN
  IF current_setting('ogs.process_template_backfill', true) = 'on' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '%: phiên bản mẫu quy trình tạo xong không được sửa — lên phiên bản mới (OGS-67)', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;

-- OGS-429: thêm cột của màn sửa mẫu (nguồn, mã bản code, chờ áp, bản đã lấy nội dung, ghi chú, người nạp). KHÔNG khoá edited_by_id: xoá người
-- dùng → Postgres SET NULL cột này (FK), khoá thì xoá người dùng sẽ lỗi. Như OGS-230: chỉ thêm cột khi DB ĐÃ CÓ cột (phát hành lỗi giữa
-- chừng chạy lại file này lúc DB còn schema cũ — viết cứng tên cột thì dừng giữa file).
DROP TRIGGER IF EXISTS "process_template_version_immutable" ON "process_template_version";
DO $$
DECLARE
  cols text := '"templateId", "version"';
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'process_template_version'
        AND column_name IN ('source', 'code_key', 'pending', 'applied_from_id')) = 4 THEN
    cols := cols || ', "source", "code_key", "pending", "applied_from_id", "note", "loaded_by"';
  END IF;
  EXECUTE 'CREATE TRIGGER "process_template_version_immutable" BEFORE UPDATE OF ' || cols
    || ' ON "process_template_version" FOR EACH ROW EXECUTE FUNCTION "process_template_version_immutable"()';
END $$;

-- OGS-215: thêm các trường checklist E-com (chu kỳ, mã hạn, giờ hạn, sàn, nhóm, bước cha).
-- OGS-230: chỉ đưa các cột OGS-215 vào trigger khi DB ĐÃ CÓ đủ 7 cột. Khi db push dừng, script phát hành chạy lại file này lúc DB còn
-- schema cũ (để dựng lại cột tìm kiếm bộ nhớ agent) — viết cứng tên cột thì Postgres báo `column "cycle" ... does not exist` và dừng
-- giữa file (lượt 50). Lượt phát hành bình thường chạy file này SAU db push → đủ cột → trigger chặn đủ.
-- OGS-429: cột "enabled" (bật tắt trên màn sửa mẫu) — cùng cách, chỉ thêm khi đã có cột.
DROP TRIGGER IF EXISTS "process_template_step_immutable" ON "process_template_step";
DO $$
DECLARE
  cols text := '"versionId", "stepKey", "title", "groupName", "order", "offsetDays", "picRole", "description"';
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'process_template_step'
        AND column_name IN ('cycle', 'due_code', 'due_offset', 'due_time', 'platform', 'group', 'parent_step_key')) = 7 THEN
    cols := cols || ', "cycle", "due_code", "due_offset", "due_time", "platform", "group", "parent_step_key"';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'process_template_step' AND column_name = 'enabled') THEN
    cols := cols || ', "enabled"';
  END IF;
  EXECUTE 'CREATE TRIGGER "process_template_step_immutable" BEFORE UPDATE OF ' || cols
    || ' ON "process_template_step" FOR EACH ROW EXECUTE FUNCTION "process_template_version_immutable"()';
END $$;

-- ── Data Hub · Từ điển KPI (OGS-83): phiên bản KPI và số đã chốt tạo xong KHÔNG sửa ─────────────────────────────────────
-- Đổi định nghĩa / công thức = tạo phiên bản mới; số đã chốt giữ phiên bản lúc chốt (src/lib/data-hub/kpi-model.ts). Chỉ chặn cột nội dung:
-- xoá KPI (cascade) và SET NULL người tạo / người chốt khi xoá user vẫn chạy. Cùng nội dung với prisma/sql/2026-12-10-ogs83-data-hub.sql.
CREATE OR REPLACE FUNCTION ogs_kpi_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bản ghi % đã tạo không sửa được (OGS-83: đổi định nghĩa = tạo phiên bản KPI mới; số đã chốt giữ nguyên)', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS kpi_version_no_update ON "kpi_version";
CREATE TRIGGER kpi_version_no_update BEFORE UPDATE OF "kpiId", "versionNo", "definition", "formula", "effectiveFrom" ON "kpi_version"
  FOR EACH ROW EXECUTE FUNCTION ogs_kpi_immutable();

DROP TRIGGER IF EXISTS kpi_snapshot_no_update ON "kpi_snapshot";
CREATE TRIGGER kpi_snapshot_no_update BEFORE UPDATE OF "kpiId", "period", "value", "versionId" ON "kpi_snapshot"
  FOR EACH ROW EXECUTE FUNCTION ogs_kpi_immutable();

-- ── Finance · Nhật ký chốt / mở kỳ (OGS-85): CHỈ THÊM dòng, không sửa / xoá; mở kỳ (UNLOCK) bắt buộc lý do ─────────────────
-- Chỉ chặn cột nội dung: SET NULL người làm khi xoá user vẫn chạy. Cùng nội dung với prisma/sql/2026-12-10-ogs85-fin-pnl.sql.
CREATE OR REPLACE FUNCTION ogs_fin_period_lock_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nhật ký chốt / mở kỳ Finance chỉ được thêm dòng, không sửa / xoá (OGS-85)';
END;
$$ LANGUAGE plpgsql;

-- OGS-406: + cột openItems (số mục checklist còn tồn lúc khóa).
DROP TRIGGER IF EXISTS fin_period_lock_log_no_update ON "fin_period_lock_log";
CREATE TRIGGER fin_period_lock_log_no_update BEFORE UPDATE OF "month", "action", "reason", "openItems", "actorName", "createdAt" ON "fin_period_lock_log"
  FOR EACH ROW EXECUTE FUNCTION ogs_fin_period_lock_log_append_only();

DROP TRIGGER IF EXISTS fin_period_lock_log_no_delete ON "fin_period_lock_log";
CREATE TRIGGER fin_period_lock_log_no_delete BEFORE DELETE ON "fin_period_lock_log"
  FOR EACH ROW EXECUTE FUNCTION ogs_fin_period_lock_log_append_only();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_period_lock_log_reason_check') THEN
    -- OGS-406: + REQUEST / APPROVE / REJECT (DB cũ đổi luật này ở prisma/sql/2026-12-30-ogs406-fin-period-reopen.sql).
    ALTER TABLE "fin_period_lock_log" ADD CONSTRAINT "fin_period_lock_log_reason_check"
      CHECK ("action" IN ('LOCK', 'UNLOCK', 'REQUEST', 'APPROVE', 'REJECT')
        AND ("action" NOT IN ('UNLOCK', 'REQUEST') OR length(btrim(coalesce("reason", ''))) > 0));
  END IF;
END $$;

-- ── Finance · Yêu cầu mở lại kỳ (OGS-406): mỗi kỳ tối đa 1 yêu cầu Chờ duyệt ──────────────────────────────
-- Unique riêng phần Prisma không biết → db push xoá mỗi lần, dựng lại ở đây. Cùng nội dung với prisma/sql/2026-12-30-ogs406-fin-period-reopen.sql.
CREATE UNIQUE INDEX IF NOT EXISTS "fin_period_reopen_request_pending_uq" ON "fin_period_reopen_request"("month") WHERE "status" = 'CHO_DUYET';

-- ── Tài khoản & hàng chờ phân công lại (OGS-168) ───────────────────────────────────────────────────────────
-- Cùng nội dung với prisma/sql/2026-12-19-ogs168-account-status.sql (file đó chạy 1 lần; ở đây chạy lại mỗi lần phát hành).
-- 1) Cột "locked" là bản sao của account_status = 'LOCKED': code ghi cột nào thì trigger chỉnh cột kia cho khớp (code cũ bật / tắt bot
--    bằng "locked" vẫn đúng). Tài khoản hệ thống (bot, role SYSTEM) không đăng nhập bằng mật khẩu → không có bước Chờ kích hoạt.
CREATE OR REPLACE FUNCTION ogs_user_account_status_sync() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."locked" THEN
      NEW."account_status" := 'LOCKED';
    ELSIF NEW."account_status" = 'LOCKED' THEN
      NEW."locked" := true;
    END IF;
  ELSIF NEW."account_status" IS DISTINCT FROM OLD."account_status" THEN
    NEW."locked" := (NEW."account_status" = 'LOCKED');
  ELSIF NEW."locked" IS DISTINCT FROM OLD."locked" THEN
    NEW."account_status" := CASE
      WHEN NEW."locked" THEN 'LOCKED'::"AccountStatus"
      WHEN OLD."account_status" = 'LOCKED' THEN 'ACTIVE'::"AccountStatus"
      ELSE OLD."account_status"
    END;
  END IF;
  IF NEW."role" = 'SYSTEM' AND NEW."account_status" = 'PENDING' THEN
    NEW."account_status" := 'ACTIVE';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "user_account_status_sync" ON "user";
CREATE TRIGGER "user_account_status_sync" BEFORE INSERT OR UPDATE OF "locked", "account_status", "role" ON "user"
  FOR EACH ROW EXECUTE FUNCTION ogs_user_account_status_sync();

-- 2) Mỗi mục hàng chờ trỏ đúng 1 việc HOẶC 1 việc con; không trùng (người bị khóa, việc) khi đang Chờ — khóa lại không tạo trùng.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reassign_queue_one_task_check') THEN
    ALTER TABLE "reassign_queue" ADD CONSTRAINT "reassign_queue_one_task_check" CHECK (num_nonnulls("work_item_id", "subtask_id") = 1);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "reassign_queue_pending_work_item_uq"
  ON "reassign_queue" ("user_id", "work_item_id") WHERE "status" = 'PENDING' AND "work_item_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "reassign_queue_pending_subtask_uq"
  ON "reassign_queue" ("user_id", "subtask_id") WHERE "status" = 'PENDING' AND "subtask_id" IS NOT NULL;
