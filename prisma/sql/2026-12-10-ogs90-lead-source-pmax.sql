-- Ogs OS — OGS-90 (CRM-07): Nguồn lead "PMAX" đứng ngay sau "Chưa gán" (= để trống) trong ô Nguồn lead.
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs90-lead-source-pmax.sql --schema prisma/schema.prisma
-- Chạy lại nhiều lần vẫn an toàn (không nhân đôi nguồn, lần 2 không đổi gì).
-- Chỉ đụng nguồn còn ĐÚNG tên mặc định (so tên không phân biệt hoa thường / khoảng trắng đầu cuối). Nguồn admin tự tạo hoặc
-- đã đổi tên giữ nguyên. Không xoá / ẩn nguồn nào, không đổi nguồn của khách / deal (khách đang gắn "Đối tác PMAX" giữ đúng
-- nguồn đó, chỉ thấy tên mới).
-- Thứ tự mới — cùng danh sách với DEFAULT_LEAD_SOURCES trong src/lib/crm/lead-sources.ts:
--   PMAX · B2B / Cộng tác viên · Facebook Ads · Website · Fanpage · Giới thiệu · Chủ động tiếp cận · Inbound · Khách cũ tái ký · Khác.

-- ── 1. Đổi tên "Đối tác PMAX" → "PMAX" (space chưa có nguồn tên "PMAX" — tránh trùng tên) ──
UPDATE "crm_lead_source" x
SET "name" = 'PMAX'
FROM "space" s
WHERE s."id" = x."spaceId"
  AND s."type" = 'CRM'
  AND lower(btrim(normalize(x."name", NFC))) = lower(normalize('Đối tác PMAX', NFC))
  AND NOT EXISTS (
    SELECT 1 FROM "crm_lead_source" y WHERE y."spaceId" = x."spaceId" AND lower(btrim(normalize(y."name", NFC))) = 'pmax'
  );

-- ── 2. Space CRM chưa có nguồn nào mang chữ "PMAX" (không có "Đối tác PMAX" để đổi tên) → thêm "PMAX" ──
-- Admin đã tự đổi "Đối tác PMAX" thành tên khác có chữ PMAX (vd "PMAX Partner") → không thêm, tránh 2 nguồn PMAX.
INSERT INTO "crm_lead_source" ("id", "spaceId", "name", "color", "order", "active", "createdAt")
SELECT substr(md5(random()::text || s."id" || 'PMAX'), 1, 25), s."id", 'PMAX', '#6250d6', 0, true, now()
FROM "space" s
WHERE s."type" = 'CRM'
  AND NOT EXISTS (
    SELECT 1 FROM "crm_lead_source" y WHERE y."spaceId" = s."id" AND strpos(lower(normalize(y."name", NFC)), 'pmax') > 0
  );

-- ── 3. Xếp lại thứ tự các nguồn còn tên mặc định ──
UPDATE "crm_lead_source" x
SET "order" = v.ord
FROM "space" s,
  (VALUES
    ('PMAX', 0), ('B2B / Cộng tác viên', 1), ('Facebook Ads', 2), ('Website', 3), ('Fanpage', 4),
    ('Giới thiệu', 5), ('Chủ động tiếp cận', 6), ('Inbound', 7), ('Khách cũ tái ký', 8)
  ) AS v(name, ord)
WHERE s."id" = x."spaceId"
  AND s."type" = 'CRM'
  AND lower(btrim(normalize(x."name", NFC))) = lower(normalize(v.name, NFC))
  AND x."order" <> v.ord;

-- ── 4. "Khác" luôn cuối: đứng sau mọi nguồn khác của space (kể cả nguồn admin tự tạo) ──
UPDATE "crm_lead_source" x
SET "order" = t.last_order
FROM (
  SELECT k."id", COALESCE((SELECT MAX(o."order") FROM "crm_lead_source" o WHERE o."spaceId" = k."spaceId" AND o."id" <> k."id"), -1) + 1 AS last_order
  FROM "crm_lead_source" k
  JOIN "space" s ON s."id" = k."spaceId" AND s."type" = 'CRM'
  WHERE lower(btrim(normalize(k."name", NFC))) = lower(normalize('Khác', NFC))
) t
WHERE x."id" = t."id"
  AND x."order" <> t.last_order;
