-- Ogs OS — OGS-124 (UX-13): màu riêng cho từng trạng thái khách / deal.
-- 1. Trạng thái hồ sơ (crm_profile_status) thêm cột "color" (mã hex, null = chưa chọn → chip xám xanh / slate).
-- 2. Điền màu cho 7 trạng thái hồ sơ chuẩn ở MỌI space — nhận diện theo tên hiện tại, chỉ lúc điền; sau đó giao diện đọc màu
--    từ cột color (đổi tên / dịch vẫn giữ màu).
-- 3. Pipeline Stage chuẩn: chỉ đổi stage còn ĐÚNG màu mặc định cũ (Active #22c55e, Inactive/ Closed #64748b); màu admin đã tự
--    chọn giữ nguyên.
-- Bảng màu: cùng src/lib/crm/status-color-model.ts (STANDARD_STATUS_COLORS) và src/lib/crm/deal-model.ts (DEAL_PIPELINE_STAGES).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay:
--   npx prisma db execute --file prisma/sql/2026-12-11-ogs124-status-colors.sql --schema prisma/schema.prisma
-- Chạy lại nhiều lần vẫn an toàn: chỉ điền trạng thái chưa có màu; stage chỉ đổi khi còn màu mặc định cũ (lần 2 không khớp nữa).
-- Tên so như stageKey(): thường, gộp khoảng trắng, bỏ khoảng trắng quanh "/" ("Inactive / Closed" = "inactive/closed").

ALTER TABLE "crm_profile_status" ADD COLUMN IF NOT EXISTS "color" VARCHAR(20);

-- ── 2. Trạng thái hồ sơ chuẩn chưa có màu → màu theo bảng ─────────────────────
UPDATE "crm_profile_status" x
SET "color" = v.color
FROM (VALUES
  ('pitching',         '#94a3b8'),
  ('dealing contract', '#3b82f6'),
  ('sign off',         '#8b5cf6'),
  ('active',           '#377301'),
  ('pending',          '#f59e0b'),
  ('inactive/closed',  '#737373'),
  ('cancel',           '#ef4444'),
  ('cancelled',        '#ef4444')
) AS v(k, color)
WHERE x."color" IS NULL
  AND lower(regexp_replace(regexp_replace(btrim(normalize(x."name", NFC)), '\s*/\s*', '/', 'g'), '\s+', ' ', 'g')) = v.k;

-- ── 3. Pipeline Stage chuẩn còn màu mặc định cũ → màu mới ─────────────────────
UPDATE "crm_pipeline_stage" x
SET "color" = v.new_color
FROM (VALUES
  ('active',          '#22c55e', '#377301'),
  ('inactive/closed', '#64748b', '#737373')
) AS v(k, old_color, new_color)
WHERE lower(btrim(x."color")) = v.old_color
  AND lower(regexp_replace(regexp_replace(btrim(normalize(x."name", NFC)), '\s*/\s*', '/', 'g'), '\s+', ' ', 'g')) = v.k;
