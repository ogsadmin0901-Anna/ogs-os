-- Ogs OS — QUAY LUI OGS-186 (bảng quyền V6.3 8 cột). CHẠY TAY khi cần trả quyền 5 vai trò v63_* về như trước OGS-186 — phát hành KHÔNG
-- tự chạy file trong prisma/sql/manual/. Chỉ đụng role_permission của role hệ thống v63_*; role cũ, quyền cấp riêng không đổi.
--   npx prisma db execute --file prisma/sql/manual/2026-12-20-ogs186-v63-perm-table-rollback.sql --schema prisma/schema.prisma
-- Sau đó triển khai bản code trước OGS-186 (menu Commercial Operations của CEO / Finance cần khoá commercial_ops.view trả lại ở đây).
--
-- Trả lại: commercial_ops.view cho v63_ceo và v63_fin (đúng bảng OGS-166 — prisma/sql/2026-12-19-ogs166-v63-roles.sql).
-- KHÔNG trả lại: các dòng "phòng hờ" bước 2–3 của file OGS-186 gỡ (finance.* của Manager / Staff, khoá vào phân hệ ở ô "–") — các dòng
-- đó nằm ngoài bảng quyền chuẩn (OGS-166 không cấp), nếu có là do sửa tay. Cần giữ chính xác thì sao lưu TRƯỚC khi phát hành OGS-186:
--   SELECT r."key", p."key" FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" JOIN "permission" p ON p."id" = rp."permissionId"
--   WHERE r."key" LIKE 'v63\_%' ORDER BY 1, 2;

BEGIN;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs166' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ceo', 'commercial_ops.view'),
  ('v63_fin', 'commercial_ops.view')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;

COMMIT;
