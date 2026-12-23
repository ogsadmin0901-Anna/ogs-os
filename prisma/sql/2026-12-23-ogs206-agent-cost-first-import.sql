-- Ogs OS — OGS-206 (V6.3 Bổ sung · 13): Hệ thống → Agent Control (Agent owner, trần chi phí ₫, tỷ giá USD→₫) + tab Nhập dữ liệu lần đầu
-- (loại Khách hàng). Anna duyệt SQL trước khi gộp.
-- Cột / bảng / giá trị enum mới đúng prisma/schema.prisma (`prisma db push` cũng tạo; ở đây dùng IF NOT EXISTS, đúng tên Prisma đặt — chạy
-- trước hay sau db push đều không lệch):
--   agent_control_profile."costCapPerTaskVnd" / "costCapMonthlyVnd" (INTEGER, null = chưa đặt) / "pauseReason" (TEXT: MANUAL | MONTHLY_CAP)
--   system_config (key PK, value, updatedById, updatedAt) — khoá "agent.cost.usdVndRate" = tỷ giá USD→₫. KHÔNG chèn tỷ giá mặc định.
--   enum "ImportBatchStatus" thêm PENDING (Chờ xác nhận), CANCELLED (Đã huỷ) — db push thêm. Lô Nhập dữ liệu lần đầu: kind = 'CUSTOMER'.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua, ON CONFLICT DO NOTHING,
-- UPDATE có WHERE chặn làm lại). Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs206-agent-cost-first-import-rollback.sql.
--   1. Cột / bảng.
--   2. CHECK: trần là số nguyên 1–2.000.000.000; pauseReason chỉ MANUAL / MONTHLY_CAP (cùng luật src/lib/agent/control-model.ts).
--   3. Agent đang Dừng từ trước → pauseReason = MANUAL (người đã bấm Dừng). Không tự dừng agent nào; agent chưa có owner vẫn chạy như cũ.
--   4. Mỗi loại dữ liệu chỉ 1 lô "Đã nhập": index duy nhất một phần trên import_batch (kind = 'CUSTOMER', status = 'DONE').
--   5. Khoá quyền datahub.ceo.manage + cấp cho vai CEO (V6.3) — = V63_DATAHUB_CEO_GRANTS ở src/lib/rbac/catalog.ts.

-- ── 1. Cột / bảng / enum ───────────────────────────────────────────────────────
ALTER TABLE "agent_control_profile" ADD COLUMN IF NOT EXISTS "costCapPerTaskVnd" INTEGER;
ALTER TABLE "agent_control_profile" ADD COLUMN IF NOT EXISTS "costCapMonthlyVnd" INTEGER;
ALTER TABLE "agent_control_profile" ADD COLUMN IF NOT EXISTS "pauseReason" TEXT;

CREATE TABLE IF NOT EXISTS "system_config" (
    "key" VARCHAR(100) NOT NULL,
    "value" TEXT NOT NULL,
    "updatedById" VARCHAR(30),
    "updatedAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "system_config_pkey" PRIMARY KEY ("key")
);

-- Giá trị enum "ImportBatchStatus" PENDING / CANCELLED: chỉ db push thêm (ALTER TYPE … ADD VALUE không chạy chung transaction với lệnh
-- dùng giá trị mới) — file này không dùng 2 giá trị đó.

-- ── 2. Ràng buộc dữ liệu ───────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agent_control_profile_cost_cap_chk') THEN
    ALTER TABLE "agent_control_profile" ADD CONSTRAINT "agent_control_profile_cost_cap_chk"
      CHECK (("costCapPerTaskVnd" IS NULL OR "costCapPerTaskVnd" BETWEEN 1 AND 2000000000)
         AND ("costCapMonthlyVnd" IS NULL OR "costCapMonthlyVnd" BETWEEN 1 AND 2000000000));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agent_control_profile_pause_reason_chk') THEN
    ALTER TABLE "agent_control_profile" ADD CONSTRAINT "agent_control_profile_pause_reason_chk"
      CHECK ("pauseReason" IS NULL OR "pauseReason" IN ('MANUAL', 'MONTHLY_CAP'));
  END IF;
END $$;

-- ── 3. Agent đang Dừng từ trước = người bấm Dừng ───────────────────────────────
UPDATE "agent_control_profile" SET "pauseReason" = 'MANUAL' WHERE "stopped" = true AND "pauseReason" IS NULL;

-- ── 4. Tối đa 1 lô "Đã nhập" cho loại Khách hàng ──────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS "import_batch_first_import_done_uq" ON "import_batch" ("kind")
  WHERE "kind" = 'CUSTOMER' AND "status" = 'DONE';

-- ── 5. Quyền datahub.ceo.manage — chỉ vai CEO (V6.3) ───────────────────────────
-- Quyền "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS): Admin hệ thống KHÔNG tự có; cần thì cấp thêm khoá cho vai trò ở trang Phân quyền.
INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs206' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('datahub.ceo.manage', 'datahub', 'CEO quản lý Hệ thống: sửa trần chi phí agent và tỷ giá, xác nhận nhập / hoàn tác lô Nhập dữ liệu lần đầu')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs206' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ceo', 'datahub.ceo.manage')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
