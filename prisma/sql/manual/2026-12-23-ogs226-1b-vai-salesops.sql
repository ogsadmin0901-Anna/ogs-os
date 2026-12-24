-- Ogs OS — OGS-226 (1b): TẠO VAI "Kinh doanh & Vận hành" (EN: Sales & Operation) (mã cột v63_role = 'salesops', role v63_salesops) — thay vai cũ Sale (Business
-- Development) và Operation. CHẠY TAY sau khi Anna duyệt — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Chạy sau file 1, trước
-- file 3. Quay lui: prisma/sql/manual/2026-12-23-ogs226-1b-vai-salesops-rollback.sql. Xem trước (chỉ đọc): …-0-xem-truoc.sql (phần B2).
--
-- Làm đúng 3 việc, KHÔNG đổi cấu trúc bảng (không thêm cột, không ALTER TYPE), KHÔNG gán vai cho ai:
--   1. Luật kiểm cột user.v63_role (user_v63_role_chk) nhận 7 mã: 5 vai đơn + finppl + salesops (bot vẫn không nhận vai);
--   2. Thêm role hệ thống v63_salesops (giống catalog src/lib/rbac/catalog.ts SYSTEM_ROLES);
--   3. Quyền của v63_salesops = MỌI quyền đang có trong DB của v63_staff (Nhân viên kinh doanh) CỘNG các quyền Vận hành thương mại
--      (commerce.*), Mục tiêu (goals.*) và Sản phẩm (products.*) mà role cũ sale / operation ĐANG CÓ trong DB. Không thêm quyền 2 vai cũ
--      không có (đọc thẳng bảng role_permission — Anna đã chỉnh quyền ở bảng phân quyền thì theo đúng bản đã chỉnh).
-- Chạy lại an toàn: role / quyền đã có → bỏ qua (ON CONFLICT DO NOTHING); luật kiểm tạo lại đúng 1 bản.
--
-- Cách chạy (sao lưu trước):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1b-vai-salesops.sql      (hiện dòng NOTICE)
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs226-1b-vai-salesops.sql --schema prisma/schema.prisma

BEGIN;

-- ── 1. Luật kiểm cột v63_role: 5 vai đơn + finppl + salesops ────────────────────────────────────────────────────────
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_v63_role_chk";
ALTER TABLE "user" ADD CONSTRAINT "user_v63_role_chk"
  CHECK ("v63_role" IS NULL OR ("v63_role" IN ('ceo', 'mgr', 'staff', 'fin', 'ppl', 'finppl', 'salesops') AND "role"::text <> 'SYSTEM'));

-- ── 2. Role hệ thống v63_salesops ───────────────────────────────────────────────────────────────────────────────
INSERT INTO "role" ("id", "key", "name", "description", "isSystem", "isAdmin", "sortOrder", "updatedAt")
VALUES ('ogs226' || substr(md5('v63_salesops'), 1, 20), 'v63_salesops', 'Kinh doanh & Vận hành (V6.3)',
        'V6.3: Nhân viên kinh doanh + Vận hành thương mại, Mục tiêu, Sản phẩm (thay vai cũ Sale / Operation)', true, false, 26, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- ── 3. Quyền = quyền hiện có của v63_staff + quyền commerce.* / goals.* / products.* đang có của sale, operation ──────
INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT DISTINCT ON (src."permissionId")
       'ogs226' || substr(md5(r."id" || ':' || src."permissionId"), 1, 20), r."id", src."permissionId"
FROM "role_permission" src
JOIN "role" s ON s."id" = src."roleId" AND s."isAdmin" = false
JOIN "permission" p ON p."id" = src."permissionId"
JOIN "role" r ON r."key" = 'v63_salesops' AND r."isSystem" = true AND r."isAdmin" = false
WHERE (s."key" = 'v63_staff' AND s."isSystem" = true)
   OR (s."key" IN ('sale', 'operation')
       AND (p."key" LIKE 'commerce.%' OR p."key" LIKE 'goals.%' OR p."key" LIKE 'products.%'))
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_staff INT; v_new INT; v_keys TEXT;
BEGIN
  SELECT COUNT(*) INTO v_staff FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" WHERE r."key" = 'v63_staff';
  SELECT COUNT(*), string_agg(p."key", ', ' ORDER BY p."key") INTO v_new, v_keys
  FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" JOIN "permission" p ON p."id" = rp."permissionId"
  WHERE r."key" = 'v63_salesops';
  IF v_staff = 0 OR v_new = 0 THEN
    RAISE EXCEPTION 'OGS-226: v63_staff chưa có quyền nào — kiểm lại file OGS-166 đã chạy chưa; không ghi gì';
  END IF;
  RAISE NOTICE 'OGS-226: đã có vai Sales & Operation (v63_salesops) với % quyền (Nhân viên kinh doanh: %): %', v_new, v_staff, v_keys;
END $$;

COMMIT;
