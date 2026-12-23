-- Ogs OS — OGS-215 (phần 1): Lặp lại việc theo kỳ + khoá chống trùng dùng chung (Anna duyệt DB 23/12: (a) task_recurrence, (b) dedupe_key).
-- Bảng / cột / chỉ mục / khoá ngoại do `prisma db push` tạo từ prisma/schema.prisma; ở đây tạo lại bằng IF NOT EXISTS, đúng tên Prisma đặt
-- — chạy trước hay sau db push đều không lệch. File này thêm phần db push không làm: CHECK giá trị của quy tắc lặp + khoá chống trùng.
--   (a) task_recurrence: quy tắc lặp của 1 việc gốc (W04). Luật: src/lib/recurrence/recurrence-model.ts.
--   (b) work_item.dedupe_key: "Nhãn|Sàn|Mã mẫu|Kỳ", UNIQUE (NULL không tính). KHÔNG đụng cột period_key / CHECK của HR & FIN (OGS-148).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs215-recurrence-rollback.sql (chạy tay).

-- ── (b) Khoá chống trùng trên việc ─────────────────────────────────────────────
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "dedupe_key" VARCHAR(200);
CREATE UNIQUE INDEX IF NOT EXISTS "work_item_dedupe_key_key" ON "work_item"("dedupe_key");
DO $$ BEGIN
  ALTER TABLE "work_item" ADD CONSTRAINT "work_item_dedupe_key_chk" CHECK (
    "dedupe_key" IS NULL OR "dedupe_key" ~ '^[^|]+\|[^|]+\|[^|]+\|[^|]+$'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── (a) Quy tắc lặp ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "task_recurrence" (
    "id" VARCHAR(30) NOT NULL,
    "work_item_id" VARCHAR(30) NOT NULL,
    "kind" VARCHAR(12) NOT NULL DEFAULT 'none',
    "weekdays" INTEGER[] DEFAULT ARRAY[1]::INTEGER[],
    "month_day" VARCHAR(4),
    "custom_every" INTEGER,
    "custom_unit" VARCHAR(8),
    "end_kind" VARCHAR(8) NOT NULL DEFAULT 'never',
    "end_date" DATE,
    "end_count" INTEGER,
    "remind_before" VARCHAR(4) NOT NULL DEFAULT 'none',
    "last_period_key" VARCHAR(20),
    "generated_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "task_recurrence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "task_recurrence_work_item_id_key" ON "task_recurrence"("work_item_id");
CREATE INDEX IF NOT EXISTS "task_recurrence_kind_idx" ON "task_recurrence"("kind");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_recurrence_work_item_id_fkey') THEN
    ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_work_item_id_fkey"
      FOREIGN KEY ("work_item_id") REFERENCES "work_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_kind_chk"
    CHECK ("kind" IN ('none', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'custom'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_weekdays_chk"
    CHECK ("weekdays" IS NULL OR "weekdays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::INTEGER[]);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_month_day_chk"
    CHECK ("month_day" IS NULL OR "month_day" = 'last' OR "month_day" ~ '^([1-9]|1[0-9]|2[0-8])$');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_custom_chk"
    CHECK (("custom_every" IS NULL OR "custom_every" >= 1) AND ("custom_unit" IS NULL OR "custom_unit" IN ('day', 'week', 'month', 'year')));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_end_chk"
    CHECK ("end_kind" IN ('never', 'until', 'count') AND ("end_count" IS NULL OR "end_count" >= 1));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_remind_before_chk"
    CHECK ("remind_before" IN ('none', '15m', '1h', '1d', '3d'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "task_recurrence" ADD CONSTRAINT "task_recurrence_generated_count_chk" CHECK ("generated_count" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
