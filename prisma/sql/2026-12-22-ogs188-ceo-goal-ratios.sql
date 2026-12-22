-- Ogs OS — OGS-188 (V6.3 CEO · 01): "Ước tính năm trước" của mục tiêu + 3 mục tiêu tỷ lệ năm 2027 (Anna duyệt 21/12/2026).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay (DB dựng từ đầu / DB thử — chạy `prisma db push` trước):
--   npx prisma db execute --file prisma/sql/2026-12-22-ogs188-ceo-goal-ratios.sql --schema prisma/schema.prisma
-- Chạy lại an toàn (IF NOT EXISTS, chỉ chèn khi chưa có). Không BEGIN / COMMIT. Quay lui: prisma/sql/manual/2026-12-22-ogs188-rollback.sql.
--   1. Cột goal."priorYearEstimate" DECIMAL(20,2), để trống được — giống hệt db push tạo; db push chạy trước thì bước này không làm gì.
--      Dữ liệu cũ không đổi (cột mới = NULL → thẻ CEO hiện "Chưa có").
--   2. 2 giá trị enum "GoalBusinessSource" mới (STAFF_COST_RATIO, PROFIT_RATIO) do db push thêm từ schema.prisma. KHÔNG thêm ở đây:
--      PostgreSQL không cho dùng giá trị enum vừa thêm trong cùng transaction với lệnh chèn bên dưới.
--   3. Mục tiêu kinh doanh tỷ lệ năm 2027, kỳ 01/01–31/12/2027 (thẻ ở /ceo — tab Mục tiêu kinh doanh):
--        Chi phí bán hàng ≤ 40% doanh thu · Chi phí nhân sự ≤ 25% doanh thu · Lợi nhuận ≥ 30% doanh thu.
--      Ước tính 2026 để trống — Anna nhập ở trang Goals. Đã có mục tiêu cùng nguồn, cùng kỳ (đặt tay trước) thì không chèn thêm.

-- ── 1. Ước tính năm trước ───────────────────────────────────────────────────────
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "priorYearEstimate" DECIMAL(20,2);

-- ── 3. Mục tiêu tỷ lệ 2027 ─────────────────────────────────────────────────────
INSERT INTO "goal" ("id", "title", "description", "status", "startDate", "endDate", "createdAt", "updatedAt",
                    "isBusiness", "unit", "direction", "targetValue", "periodStart", "periodEnd", "source")
SELECT v.id, v.title, v.description, 'PENDING', DATE '2027-01-01', DATE '2027-12-31', now(), now(),
       true, 'PERCENT', v.direction::"GoalBusinessDirection", v.target, DATE '2027-01-01', DATE '2027-12-31', v.source::"GoalBusinessSource"
FROM (VALUES
  ('ogs188-selling-cost-2027', 'Tỷ lệ chi phí bán hàng năm 2027',
   '<p>Chi phí bán hàng năm 2027 tối đa 40% doanh thu. Ước tính 2026 nhập ở trang Goals.</p>',
   'LOWER_BETTER', 40::numeric, 'SELLING_COST_RATIO'),
  ('ogs188-staff-cost-2027', 'Tỷ lệ chi phí nhân sự năm 2027',
   '<p>Chi phí nhân sự năm 2027 tối đa 25% doanh thu. Ước tính 2026 nhập ở trang Goals.</p>',
   'LOWER_BETTER', 25::numeric, 'STAFF_COST_RATIO'),
  ('ogs188-profit-2027', 'Tỷ lệ lợi nhuận năm 2027',
   '<p>Lợi nhuận năm 2027 tối thiểu 30% doanh thu. Ước tính 2026 nhập ở trang Goals.</p>',
   'HIGHER_BETTER', 30::numeric, 'PROFIT_RATIO')
) AS v(id, title, description, direction, target, source)
WHERE NOT EXISTS (
  SELECT 1 FROM "goal" g
  WHERE g."id" = v.id
     OR (g."isBusiness" AND g."source"::text = v.source AND g."periodStart" = DATE '2027-01-01' AND g."periodEnd" = DATE '2027-12-31')
);
