-- Ogs OS — OGS-178: Ngân sách và yêu cầu chi — phần db push không làm.
-- Bảng budget_plans, budgets, spend_requests, enum BudgetStatus / SpendResult, khoá duy nhất (brand_id, period) và (plan_id, project_id)
-- do `prisma db push` tạo từ prisma/schema.prisma. File này thêm CHECK:
--   1. Kỳ dạng YYYY-MM (tháng 01–12) ở budget_plans và budgets.
--   2. Tiền VND: amount_limit > 0, committed >= 0, used >= 0, committed + used <= amount_limit (budgets); amount > 0 (spend_requests).
--      Code (src/lib/budgets/budget-store.ts) đã kiểm trước — CHECK chặn cả đường ghi khác.
--   3. Khoá duy nhất (brand_id, period) / (plan_id, project_id) — tạo thêm nếu db push chưa tạo (tên khác thì bỏ qua).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại vẫn an toàn: ràng buộc đã có thì bỏ qua.

-- ── 1. Kỳ YYYY-MM ─────────────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "budget_plans" ADD CONSTRAINT "budget_plans_period_chk" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "budgets" ADD CONSTRAINT "budgets_period_chk" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Tiền ───────────────────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "budgets" ADD CONSTRAINT "budgets_amount_limit_positive_chk" CHECK ("amount_limit" > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "budgets" ADD CONSTRAINT "budgets_committed_nonneg_chk" CHECK ("committed" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "budgets" ADD CONSTRAINT "budgets_used_nonneg_chk" CHECK ("used" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "budgets" ADD CONSTRAINT "budgets_within_limit_chk" CHECK ("committed" + "used" <= "amount_limit");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "spend_requests" ADD CONSTRAINT "spend_requests_amount_positive_chk" CHECK ("amount" > 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 3. Khoá duy nhất ──────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS "budget_plans_brand_id_period_key" ON "budget_plans" ("brand_id", "period");
CREATE UNIQUE INDEX IF NOT EXISTS "budgets_plan_id_project_id_key" ON "budgets" ("plan_id", "project_id");
