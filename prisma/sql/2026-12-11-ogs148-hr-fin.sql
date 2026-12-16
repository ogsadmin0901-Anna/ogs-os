-- Ogs OS — OGS-148 (SPACE-03): mẫu space "HR & FIN" — phần db push không làm.
-- Bảng / cột / enum mới (SpaceType.HR_FIN, work_item.period_type / period_key / ops_group / doc_url, work_item_employee,
-- hr_fin_template) do `prisma db push` tạo từ prisma/schema.prisma. File này chỉ thêm:
--   1. CHECK định dạng cho cột mới (cùng luật src/lib/hr-fin/hr-fin-model.ts): link tài liệu http/https, mã kỳ đúng dạng loại kỳ,
--      quy tắc hạn của mẫu định kỳ trong khoảng hợp lệ.
--   2. Trigger chặn đổi loại space sang / khỏi HR_FIN (spec mục 9) — mọi đường ghi (kể cả SQL tay) đều bị chặn.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay:
--   npx prisma db execute --file prisma/sql/2026-12-11-ogs148-hr-fin.sql --schema prisma/schema.prisma
-- Chạy lại nhiều lần vẫn an toàn: ràng buộc đã có thì bỏ qua (duplicate_object); hàm / trigger tạo lại.

-- ── 1. CHECK định dạng ──────────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "work_item" ADD CONSTRAINT "work_item_doc_url_http_chk"
    CHECK ("doc_url" IS NULL OR "doc_url" ~* '^https?://[^[:space:]]+$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "work_item" ADD CONSTRAINT "work_item_period_key_chk"
    CHECK (
      "period_key" IS NULL
      OR ("period_type"::text = 'MONTH' AND "period_key" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
      OR ("period_type"::text = 'QUARTER' AND "period_key" ~ '^[0-9]{4}-Q[1-4]$')
      OR ("period_type"::text = 'YEAR' AND "period_key" ~ '^[0-9]{4}$')
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "hr_fin_template" ADD CONSTRAINT "hr_fin_template_due_chk"
    CHECK (
      ("due_day" IS NULL OR "due_day" BETWEEN 1 AND 31)
      AND ("due_month_offset" IS NULL OR "due_month_offset" BETWEEN 0 AND 12)
      AND ("cycle"::text <> 'ON_DEMAND' OR ("due_day" IS NULL AND "due_month_offset" IS NULL))
      AND ("cycle"::text = 'ON_DEMAND' OR "due_month_offset" IS NOT NULL)
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Không đổi loại space sang / khỏi HR_FIN ──────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_space_hr_fin_type_lock() RETURNS trigger AS $$
BEGIN
  IF NEW."type"::text IS DISTINCT FROM OLD."type"::text AND (OLD."type"::text = 'HR_FIN' OR NEW."type"::text = 'HR_FIN') THEN
    RAISE EXCEPTION 'Không đổi được loại space sang / khỏi HR & FIN (OGS-148)';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS space_hr_fin_type_lock ON "space";
CREATE TRIGGER space_hr_fin_type_lock BEFORE UPDATE OF "type" ON "space" FOR EACH ROW EXECUTE FUNCTION ogs_space_hr_fin_type_lock();
