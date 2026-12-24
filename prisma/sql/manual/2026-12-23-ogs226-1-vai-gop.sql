-- Ogs OS — OGS-226 (1/3): TẠO VAI GỘP "Tài chính & Nhân sự" (mã cột v63_role = 'finppl', role v63_finppl). CHẠY TAY sau khi Anna duyệt —
-- phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Quay lui: prisma/sql/manual/2026-12-23-ogs226-1-vai-gop-rollback.sql.
-- Xem trước (chỉ đọc): prisma/sql/manual/2026-12-23-ogs226-0-xem-truoc.sql.
--
-- Làm đúng 3 việc, KHÔNG đổi cấu trúc bảng (không thêm cột, không ALTER TYPE), KHÔNG gán vai cho ai:
--   1. Luật kiểm cột user.v63_role (user_v63_role_chk) nhận thêm mã 'finppl' và 'salesops' (vai Sales & Operation — file 1b; thay luật
--      cũ 5 mã — bot vẫn không nhận vai);
--   2. Thêm role hệ thống v63_finppl (giống catalog src/lib/rbac/catalog.ts SYSTEM_ROLES);
--   3. Quyền của v63_finppl = MỌI quyền đang có trong DB của v63_fin CỘNG v63_ppl (đọc thẳng bảng role_permission — nếu Anna đã chỉnh
--      quyền 2 vai đơn ở bảng phân quyền thì vai gộp theo đúng bản đã chỉnh).
-- Chạy lại an toàn: role / quyền đã có → bỏ qua (ON CONFLICT DO NOTHING); luật kiểm tạo lại đúng 1 bản.
--
-- Cách chạy (sao lưu trước):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql      (hiện dòng NOTICE)
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql --schema prisma/schema.prisma

BEGIN;

-- ── 1. Luật kiểm cột v63_role: 5 mã cũ + finppl + salesops (cùng luật với file 1b — chạy file nào trước cũng được) ──
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_v63_role_chk";
ALTER TABLE "user" ADD CONSTRAINT "user_v63_role_chk"
  CHECK ("v63_role" IS NULL OR ("v63_role" IN ('ceo', 'mgr', 'staff', 'fin', 'ppl', 'finppl', 'salesops') AND "role"::text <> 'SYSTEM'));

-- ── 2. Role hệ thống v63_finppl ─────────────────────────────────────────────────────────────────────────────────
INSERT INTO "role" ("id", "key", "name", "description", "isSystem", "isAdmin", "sortOrder", "updatedAt")
VALUES ('ogs226' || substr(md5('v63_finppl'), 1, 20), 'v63_finppl', 'Tài chính & Nhân sự (V6.3)',
        'V6.3: vai gộp Finance + People — quyền của cả 2 vai', true, false, 25, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

-- ── 3. Quyền = quyền hiện có của v63_fin + v63_ppl ──────────────────────────────────────────────────────────────
INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT DISTINCT ON (src."permissionId")
       'ogs226' || substr(md5(r."id" || ':' || src."permissionId"), 1, 20), r."id", src."permissionId"
FROM "role_permission" src
JOIN "role" s ON s."id" = src."roleId" AND s."key" IN ('v63_fin', 'v63_ppl') AND s."isSystem" = true AND s."isAdmin" = false
JOIN "role" r ON r."key" = 'v63_finppl' AND r."isSystem" = true AND r."isAdmin" = false
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_fin INT; v_ppl INT; v_gop INT;
BEGIN
  SELECT COUNT(*) INTO v_fin FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" WHERE r."key" = 'v63_fin';
  SELECT COUNT(*) INTO v_ppl FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" WHERE r."key" = 'v63_ppl';
  SELECT COUNT(*) INTO v_gop FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" WHERE r."key" = 'v63_finppl';
  IF v_gop = 0 THEN
    RAISE EXCEPTION 'OGS-226: vai gộp chưa có quyền nào — kiểm lại role v63_fin / v63_ppl (file OGS-166 đã chạy chưa?)';
  END IF;
  RAISE NOTICE 'OGS-226: đã có vai gộp v63_finppl với % quyền (Finance: %, People: %; khoá trùng tính 1 lần)', v_gop, v_fin, v_ppl;
END $$;

COMMIT;
