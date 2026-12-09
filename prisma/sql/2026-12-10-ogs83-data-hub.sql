-- Ogs OS — OGS-83 (DATA-03/04): Data Hub — Agent Control (hồ sơ vận hành, cờ Dừng / Chỉ đọc, nhật ký điều khiển) + Từ điển KPI
-- (KPI, phiên bản KPI, số KPI đã chốt theo kỳ, nơi dùng KPI).
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs83-data-hub.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (bảng / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma đặt). Chạy lại an toàn.
-- Không đụng bảng cũ: bot chưa có dòng hồ sơ = Đang chạy, Chỉ đọc tắt (hành vi y như trước).
-- Quyền datahub.agent.manage / datahub.kpi.manage / datahub.formula.view: app tự nạp + cấp cho vai trò CEO lần đầu (src/lib/data-hub/
-- data-hub-seed.ts) — file này không chèn quyền.
-- Phần 2 (trigger) db push không tạo được: chặn SỬA phiên bản KPI và số đã chốt ở mức DB (luật "phiên bản đã tạo không sửa").
-- Trigger này cũng nằm trong prisma/sql/bootstrap.sql (tự chạy khi phát hành) — chạy file này trước hay sau đều được.

-- ── 1. Bảng ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "agent_control_profile" (
    "id" VARCHAR(30) NOT NULL,
    "botUserId" VARCHAR(30) NOT NULL,
    "goal" TEXT,
    "scope" TEXT,
    "dataAllowed" TEXT,
    "approvalNeeded" TEXT,
    "picUserId" VARCHAR(30),
    "schedule" VARCHAR(500),
    "stopCondition" VARCHAR(1000),
    "stopped" BOOLEAN NOT NULL DEFAULT false,
    "readOnly" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "agent_control_profile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "agent_control_log" (
    "id" VARCHAR(30) NOT NULL,
    "botUserId" VARCHAR(30) NOT NULL,
    "action" VARCHAR(30) NOT NULL,
    "actorId" VARCHAR(30),
    "reason" VARCHAR(1000),
    "detail" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_control_log_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "kpi_definition" (
    "id" VARCHAR(30) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "definition" TEXT,
    "source" VARCHAR(500),
    "grain" VARCHAR(20) NOT NULL,
    "timezone" VARCHAR(60) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    "createdById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "kpi_definition_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "kpi_version" (
    "id" VARCHAR(30) NOT NULL,
    "kpiId" VARCHAR(30) NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "definition" TEXT NOT NULL,
    "formula" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "createdById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kpi_version_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "kpi_snapshot" (
    "id" VARCHAR(30) NOT NULL,
    "kpiId" VARCHAR(30) NOT NULL,
    "period" VARCHAR(7) NOT NULL,
    "value" DECIMAL(20,4) NOT NULL,
    "versionId" VARCHAR(30) NOT NULL,
    "note" VARCHAR(500),
    "lockedById" VARCHAR(30),
    "lockedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kpi_snapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "kpi_usage" (
    "id" VARCHAR(30) NOT NULL,
    "kpiId" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "path" VARCHAR(500) NOT NULL,
    "createdById" VARCHAR(30),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kpi_usage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "agent_control_profile_botUserId_key" ON "agent_control_profile"("botUserId");

CREATE INDEX IF NOT EXISTS "agent_control_profile_picUserId_idx" ON "agent_control_profile"("picUserId");

CREATE INDEX IF NOT EXISTS "agent_control_log_botUserId_createdAt_idx" ON "agent_control_log"("botUserId", "createdAt");

CREATE INDEX IF NOT EXISTS "agent_control_log_actorId_idx" ON "agent_control_log"("actorId");

CREATE UNIQUE INDEX IF NOT EXISTS "kpi_definition_code_key" ON "kpi_definition"("code");

CREATE UNIQUE INDEX IF NOT EXISTS "kpi_version_kpiId_versionNo_key" ON "kpi_version"("kpiId", "versionNo");

CREATE INDEX IF NOT EXISTS "kpi_snapshot_versionId_idx" ON "kpi_snapshot"("versionId");

CREATE UNIQUE INDEX IF NOT EXISTS "kpi_snapshot_kpiId_period_key" ON "kpi_snapshot"("kpiId", "period");

CREATE UNIQUE INDEX IF NOT EXISTS "kpi_usage_kpiId_path_key" ON "kpi_usage"("kpiId", "path");

DO $$ BEGIN
  ALTER TABLE "agent_control_profile" ADD CONSTRAINT "agent_control_profile_botUserId_fkey" FOREIGN KEY ("botUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "agent_control_profile" ADD CONSTRAINT "agent_control_profile_picUserId_fkey" FOREIGN KEY ("picUserId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "agent_control_profile" ADD CONSTRAINT "agent_control_profile_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "agent_control_log" ADD CONSTRAINT "agent_control_log_botUserId_fkey" FOREIGN KEY ("botUserId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "agent_control_log" ADD CONSTRAINT "agent_control_log_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_definition" ADD CONSTRAINT "kpi_definition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_version" ADD CONSTRAINT "kpi_version_kpiId_fkey" FOREIGN KEY ("kpiId") REFERENCES "kpi_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_version" ADD CONSTRAINT "kpi_version_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_snapshot" ADD CONSTRAINT "kpi_snapshot_kpiId_fkey" FOREIGN KEY ("kpiId") REFERENCES "kpi_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_snapshot" ADD CONSTRAINT "kpi_snapshot_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "kpi_version"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_snapshot" ADD CONSTRAINT "kpi_snapshot_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_usage" ADD CONSTRAINT "kpi_usage_kpiId_fkey" FOREIGN KEY ("kpiId") REFERENCES "kpi_definition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "kpi_usage" ADD CONSTRAINT "kpi_usage_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Phiên bản KPI / số đã chốt: không sửa cột nội dung (xoá theo KPI, SET NULL người tạo khi xoá user vẫn được) ──
CREATE OR REPLACE FUNCTION ogs_kpi_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Bản ghi % đã tạo không sửa được (OGS-83: đổi định nghĩa = tạo phiên bản KPI mới; số đã chốt giữ nguyên)', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS kpi_version_no_update ON "kpi_version";
CREATE TRIGGER kpi_version_no_update BEFORE UPDATE OF "kpiId", "versionNo", "definition", "formula", "effectiveFrom" ON "kpi_version" FOR EACH ROW EXECUTE FUNCTION ogs_kpi_immutable();

DROP TRIGGER IF EXISTS kpi_snapshot_no_update ON "kpi_snapshot";
CREATE TRIGGER kpi_snapshot_no_update BEFORE UPDATE OF "kpiId", "period", "value", "versionId" ON "kpi_snapshot" FOR EACH ROW EXECUTE FUNCTION ogs_kpi_immutable();
