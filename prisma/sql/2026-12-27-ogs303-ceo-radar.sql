-- Ogs OS — OGS-303 (CEO Radar · US1): tab Mục tiêu kinh doanh của Tổng quan CEO thành màn CEO Radar (Anna duyệt v2 ngày 27/12/2026).
-- 2 bảng mới ceo_radar_settings, ceo_radar_scenarios — đúng model CeoRadarSetting, CeoRadarScenario ở prisma/schema.prisma (`prisma db push`
-- cũng tạo; ở đây tạo bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch). Không đụng dữ liệu cũ (Tài chính,
-- Nhân sự, Mục tiêu không đổi).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua, ON CONFLICT DO NOTHING).
-- Không BEGIN / COMMIT.
--   1. Bảng + index.
--   2. CHECK: 1 dòng cài đặt (id = 'company'); loại kịch bản BASE / CONSERVATIVE / GROWTH; % trong 0–100; phiên bản ≥ 1.
--   3. Khoá quyền ceo.radar + cấp cho vai CEO (V6.3) — = V63_CEO_RADAR_GRANTS ở src/lib/rbac/catalog.ts. Quyền "chỉ gán"
--      (EXPLICIT_ONLY_PERMISSIONS): Admin hệ thống KHÔNG tự có. Máy chủ còn kiểm thêm "là CEO V6.3" (isSystemCeoUser).
--   Không chèn dòng cài đặt / kịch bản: chưa có thì code dùng số mặc định (số giả) và tự tạo kịch bản Base khi CEO mở màn.

-- ── 1. Bảng ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "ceo_radar_settings" (
    "id" VARCHAR(30) NOT NULL DEFAULT 'company',
    "targets" JSONB NOT NULL,
    "profit_margin_target" DECIMAL(5,2) NOT NULL DEFAULT 30,
    "headcount_budget_pct" DECIMAL(5,2) NOT NULL DEFAULT 30,
    "tier_thresholds" JSONB NOT NULL,
    "insurance" JSONB NOT NULL,
    "role_mapping" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_id" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ceo_radar_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ceo_radar_scenarios" (
    "id" VARCHAR(30) NOT NULL,
    "year" INTEGER NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "inputs" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "client_request_id" VARCHAR(64),
    "updated_by_id" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ceo_radar_scenarios_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ceo_radar_scenarios_client_request_id_key" ON "ceo_radar_scenarios"("client_request_id");
CREATE UNIQUE INDEX IF NOT EXISTS "ceo_radar_scenarios_year_kind_key" ON "ceo_radar_scenarios"("year", "kind");

-- ── 2. Ràng buộc dữ liệu ───────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_radar_settings_single_row_chk') THEN
    ALTER TABLE "ceo_radar_settings" ADD CONSTRAINT "ceo_radar_settings_single_row_chk" CHECK ("id" = 'company');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_radar_settings_pct_chk') THEN
    ALTER TABLE "ceo_radar_settings" ADD CONSTRAINT "ceo_radar_settings_pct_chk"
      CHECK ("profit_margin_target" BETWEEN 0 AND 100 AND "headcount_budget_pct" BETWEEN 0 AND 100 AND "version" >= 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_radar_scenarios_kind_chk') THEN
    ALTER TABLE "ceo_radar_scenarios" ADD CONSTRAINT "ceo_radar_scenarios_kind_chk"
      CHECK ("kind" IN ('BASE', 'CONSERVATIVE', 'GROWTH') AND "version" >= 1 AND "year" BETWEEN 2000 AND 2100);
  END IF;
END $$;

-- ── 3. Quyền ceo.radar — chỉ vai CEO (V6.3) ─────────────────────────────────────
INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs303' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('ceo.radar', 'ceo', 'Xem / sửa CEO Radar: doanh thu, khách theo hạng, dòng tiền, kịch bản và cài đặt (chỉ CEO V6.3, Admin không tự có)')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs303' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ceo', 'ceo.radar')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
