-- Ogs OS — OGS-446: P&L Tài chính khớp sheet 08 của file FO (Anna chốt 02/01/2027 "Số cần đúng trước"). Chỉ đổi cách xếp loại, KHÔNG xoá
-- giao dịch NH, lần thu, dòng khớp nào. Cột fin_invoice.source_project_code do `prisma db push` tạo (chạy TRƯỚC file này).
-- Xem trước (Anna duyệt trước khi gộp): npm run data:v63 -- preview --only OGS-446 — mục src/lib/import/data-fix-ogs446.ts (cùng điều kiện).
--
--   1. Thêm Sub-category "Tiền gửi / Đầu tư" (G&A, TK 1281, Ghi P&L = Không) — tiền gửi không phải chi phí (G2).
--   2. Payroll (Salary & Allowance 334, BHXH Employee 3383, Freelancer 334…) → Ghi P&L = Có, để Chi phí nhân sự lấy từ khoản chi Payroll.
--      Thuế nộp thay (PIT 3335, GTGT 3331) giữ Không ghi P&L (không đếm 2 lần); 242 / 1281 cũng giữ nguyên.
--   3. 2 dòng "Chứng chỉ tiền gửi Bảo Lộc" (16/12/2026 50.527.500; 29/12/2026 101.649.000 — sheet 04 ghi G&A / Others) → Sub-category mới.
--   4. INV-2026-041 (Adiva): Loại thu Đặt cọc / Thu hộ → Dịch vụ (FO sheet 03 ghi "Dịch vụ"). Lần thu 82.404.000 giữ nguyên (G3).
--   5. Dự án "Adiva – Commerce Strategy & Consulting" (id xcvptvb0jwnlbrkrzz3p3y6g) PRJ021 → PRJ016 (khớp SALES / FO, INV-2026-050). Ngoại lệ
--      1 lần của luật "mã dự án không ai sửa được". Đã có dự án KHÁC mang PRJ016 → không đổi, ghi NOTICE + audit "skipped". Bộ đếm PRJ của
--      space chỉ tăng (GREATEST) — không bao giờ cấp lại PRJ016 (nextProjectCode còn bỏ qua số đã có dự án giữ).
-- Mọi bước ghi audit_log (trước / sau). Chạy lại an toàn: mỗi câu có điều kiện chặn làm lại (đã đổi → 0 dòng). Không BEGIN / COMMIT.

-- ── 1. Sub-category Tiền gửi / Đầu tư ───────────────────────────────────────────
INSERT INTO "fin_expense_sub_category" ("id", "category_id", "name", "account_code", "in_pnl", "active", "sort_order")
SELECT 'finsub_ga_10', 'fincat_ga', 'Tiền gửi / Đầu tư', '1281', false, true, 10
 WHERE EXISTS (SELECT 1 FROM "fin_expense_category" c WHERE c."id" = 'fincat_ga')
ON CONFLICT DO NOTHING;

-- ── 2. Payroll → Ghi P&L = Có ───────────────────────────────────────────────────
WITH changed AS (
  UPDATE "fin_expense_sub_category" s
     SET "in_pnl" = true, "updated_at" = CURRENT_TIMESTAMP
   WHERE s."category_id" = 'fincat_payroll' AND s."in_pnl" = false AND btrim(s."account_code") NOT IN ('3335', '3331', '242', '1281')
  RETURNING s."id", s."name", s."account_code"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs446' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.expense_sub_category.in_pnl', 'fin_expense_sub_category', c."id",
       jsonb_build_object('ticket', 'OGS-446', 'name', c."name", 'account_code', c."account_code", 'in_pnl', false),
       jsonb_build_object('ticket', 'OGS-446', 'in_pnl', true, 'reason', 'Anna chốt 02/01/2027: Chi phí nhân sự lấy từ khoản chi Payroll (sheet 04)')
  FROM changed c;

-- ── 3. 2 dòng Chứng chỉ tiền gửi → Sub-category Tiền gửi / Đầu tư ──────────────────
WITH target AS (
  SELECT t."id", t."category_id" FROM "fin_expense_sub_category" t
   WHERE t."category_id" = 'fincat_ga' AND t."name" = 'Tiền gửi / Đầu tư' AND btrim(t."account_code") = '1281'
   ORDER BY (t."id" = 'finsub_ga_10') DESC, t."id" LIMIT 1
), old AS (
  SELECT e."id", e."code", e."category_id", e."sub_category_id", e."amountExVat", e."date"
    FROM "fin_expense" e CROSS JOIN target
   WHERE e."date" IN (DATE '2026-12-16', DATE '2026-12-29') AND lower(e."description") LIKE '%tiền gửi%'
     AND e."sub_category_id" IS DISTINCT FROM target."id"
), changed AS (
  UPDATE "fin_expense" e
     SET "category_id" = target."category_id", "sub_category_id" = target."id", "updatedAt" = CURRENT_TIMESTAMP
    FROM old, target
   WHERE e."id" = old."id"
  RETURNING e."id", old."code", old."category_id" AS "old_category", old."sub_category_id" AS "old_sub", target."id" AS "new_sub", old."amountExVat", old."date"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs446' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.expense.sub_category.change', 'fin_expense', c."id",
       jsonb_build_object('ticket', 'OGS-446', 'code', c."code", 'date', c."date", 'amountExVat', c."amountExVat", 'category_id', c."old_category", 'sub_category_id', c."old_sub"),
       jsonb_build_object('ticket', 'OGS-446', 'sub_category_id', c."new_sub", 'reason', 'Chứng chỉ tiền gửi là tiền gửi, không phải chi phí (không lên P&L, không vào Thực chi Ngân sách)')
  FROM changed c;

-- ── 4. INV-2026-041: Loại thu → Dịch vụ ─────────────────────────────────────────
WITH old AS (
  SELECT i."id", i."code", i."revenue_type"::text AS "old_type" FROM "fin_invoice" i
   WHERE i."code" = 'INV-2026-041' AND i."revenue_type" IN ('DEPOSIT', 'COLLECTION_3388')
), changed AS (
  UPDATE "fin_invoice" i
     SET "revenue_type" = 'REVENUE', "updatedAt" = CURRENT_TIMESTAMP
    FROM old
   WHERE i."id" = old."id"
  RETURNING i."id", old."code", old."old_type"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs446' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.invoice.revenue_type.change', 'fin_invoice', c."id",
       jsonb_build_object('ticket', 'OGS-446', 'code', c."code", 'revenue_type', c."old_type"),
       jsonb_build_object('ticket', 'OGS-446', 'revenue_type', 'REVENUE', 'reason', 'FO sheet 03 ghi Loại thu "Dịch vụ"; lần thu giữ nguyên')
  FROM changed c;

-- ── 5. Dự án Adiva Consulting PRJ021 → PRJ016 ──────────────────────────────────
DO $ogs446$
DECLARE
  v_pid  constant text := 'xcvptvb0jwnlbrkrzz3p3y6g';
  v_prj  record;
  v_taken text;
BEGIN
  SELECT p."id", p."name", p."projectCode", p."spaceId" INTO v_prj
    FROM "space_project" p
   WHERE p."id" = 'xcvptvb0jwnlbrkrzz3p3y6g' AND p."projectCode" = 'PRJ021'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-446: không có dự án id % mang mã PRJ021 — đã đổi hoặc không khớp, bỏ qua', v_pid;
    RETURN;
  END IF;

  SELECT string_agg(o."id" || ' «' || o."name" || '»', ', ' ORDER BY o."id") INTO v_taken
    FROM "space_project" o
   WHERE o."id" <> v_pid AND upper(btrim(o."projectCode")) = 'PRJ016';
  IF v_taken IS NOT NULL THEN
    RAISE NOTICE 'OGS-446: KHÔNG đổi mã dự án % (id %) — đã có dự án khác mang mã PRJ016: %', v_prj."name", v_pid, v_taken;
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
    SELECT 'ogs446' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'ogs446.project.code.skipped', 'space_project', v_pid,
           jsonb_build_object('ticket', 'OGS-446', 'name', v_prj."name", 'code', v_prj."projectCode", 'spaceId', v_prj."spaceId", 'blocking', v_taken)
     WHERE NOT EXISTS (SELECT 1 FROM "audit_log" a WHERE a."action" = 'ogs446.project.code.skipped' AND a."entity_id" = v_pid);
    RETURN;
  END IF;

  UPDATE "space_project" p
     SET "projectCode" = 'PRJ016', "updatedAt" = CURRENT_TIMESTAMP
   WHERE p."id" = 'xcvptvb0jwnlbrkrzz3p3y6g' AND p."projectCode" = 'PRJ021';
  -- Bộ đếm PRJ chỉ tăng: ≥ 21 (số đã cấp) và ≥ số PRJ lớn nhất đang có của space.
  INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
  VALUES (v_prj."spaceId", 'PRJ',
          GREATEST(21, COALESCE((SELECT MAX(CAST(substr(q."projectCode", 4) AS BIGINT))::int FROM "space_project" q
                                  WHERE q."spaceId" = v_prj."spaceId" AND q."projectCode" ~ '^PRJ[0-9]+$'), 0)),
          now())
  ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
  VALUES ('ogs446' || substr(md5(random()::text || clock_timestamp()::text || v_pid), 1, 20), NULL, 'space_project.code.change', 'space_project', v_pid,
          jsonb_build_object('ticket', 'OGS-446', 'name', v_prj."name", 'code', v_prj."projectCode", 'spaceId', v_prj."spaceId"),
          jsonb_build_object('ticket', 'OGS-446', 'code', 'PRJ016', 'reason', 'Anna chốt 02/01/2027: khớp mã SALES / FO (INV-2026-050, CON022)'));
  RAISE NOTICE 'OGS-446: đã đổi mã dự án % (id %) PRJ021 → PRJ016', v_prj."name", v_pid;
END
$ogs446$;
