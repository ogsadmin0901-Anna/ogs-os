-- Ogs OS — OGS-78 (CEO-02): tab Mục tiêu kinh doanh & Việc cần quyết của Tổng quan CEO.
--   - Goal: cờ "Mục tiêu kinh doanh" (isBusiness) + đơn vị, hướng đo, mức cần đạt, kỳ đo, nguồn số.
--   - GoalNote (Decision): người quyết, hạn, lý do, trạng thái (OPEN / DECIDED / CANCELLED).
--   - Bảng goal_project: liên kết Goal ↔ Dự án (khóa chính đôi, xoá goal / dự án → tự bỏ liên kết).
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs78-goal-business.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (kiểu / cột / bảng / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma đặt).
-- Chạy lại nhiều lần vẫn an toàn. Goal cũ: isBusiness = false, các trường mới để trống (direction = HIGHER_BETTER, source = NONE).
-- Decision cũ: status = OPEN (chỉ hiện ở "Việc cần quyết" khi goal được bật cờ Mục tiêu kinh doanh).

-- ── 1. Kiểu mới ──────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "GoalBusinessUnit" AS ENUM ('VND', 'PERCENT', 'NUMBER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "GoalBusinessDirection" AS ENUM ('HIGHER_BETTER', 'LOWER_BETTER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "GoalBusinessSource" AS ENUM ('NONE', 'FINANCE_REVENUE', 'NMV_DIRECT', 'NMV_PMAX', 'SELLING_COST_RATIO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "GoalDecisionStatus" AS ENUM ('OPEN', 'DECIDED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Cột mới của goal ──────────────────────────────────────────────────────
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "isBusiness" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "unit" "GoalBusinessUnit";
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "direction" "GoalBusinessDirection" NOT NULL DEFAULT 'HIGHER_BETTER';
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "targetValue" DECIMAL(20, 2);
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "periodStart" DATE;
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "periodEnd" DATE;
ALTER TABLE "goal" ADD COLUMN IF NOT EXISTS "source" "GoalBusinessSource" NOT NULL DEFAULT 'NONE';
CREATE INDEX IF NOT EXISTS "goal_isBusiness_idx" ON "goal"("isBusiness");

-- ── 3. Cột mới của goal_note (Decision) ──────────────────────────────────────
ALTER TABLE "goal_note" ADD COLUMN IF NOT EXISTS "deciderId" VARCHAR(30);
ALTER TABLE "goal_note" ADD COLUMN IF NOT EXISTS "dueDate" DATE;
ALTER TABLE "goal_note" ADD COLUMN IF NOT EXISTS "reason" TEXT;
ALTER TABLE "goal_note" ADD COLUMN IF NOT EXISTS "status" "GoalDecisionStatus" NOT NULL DEFAULT 'OPEN';
CREATE INDEX IF NOT EXISTS "goal_note_deciderId_idx" ON "goal_note"("deciderId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goal_note_deciderId_fkey') THEN
    ALTER TABLE "goal_note" ADD CONSTRAINT "goal_note_deciderId_fkey"
      FOREIGN KEY ("deciderId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 4. Bảng goal_project ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "goal_project" (
    "goalId" VARCHAR(30) NOT NULL,
    "projectId" VARCHAR(30) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "goal_project_pkey" PRIMARY KEY ("goalId", "projectId")
);
CREATE INDEX IF NOT EXISTS "goal_project_projectId_idx" ON "goal_project"("projectId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goal_project_goalId_fkey') THEN
    ALTER TABLE "goal_project" ADD CONSTRAINT "goal_project_goalId_fkey"
      FOREIGN KEY ("goalId") REFERENCES "goal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'goal_project_projectId_fkey') THEN
    ALTER TABLE "goal_project" ADD CONSTRAINT "goal_project_projectId_fkey"
      FOREIGN KEY ("projectId") REFERENCES "space_project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
