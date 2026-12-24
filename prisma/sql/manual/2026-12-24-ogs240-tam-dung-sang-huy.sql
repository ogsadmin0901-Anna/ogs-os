-- Ogs OS — OGS-240 (Anna sửa 24/12 13:49): quy đổi Trạng thái HĐ cũ "Tạm dừng" → "Hủy" (hiển thị "Hủy HĐ").
-- CHẠY TAY sau khi Anna duyệt — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
-- Quay lui: prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy-rollback.sql.
--
-- Đổi 2 chỗ lưu chữ "Tạm dừng" (chữ lưu DB, không phải chữ hiển thị):
--   1. fin_contract.status            — Trạng thái HĐ của hợp đồng / phụ lục (Hợp đồng, Nhãn hàng, Tổng quan CEO đọc cột này).
--   2. space_project.contract_status  — Status HĐ của dự án.
-- Mỗi dòng đổi ghi 1 dòng audit_log (action "contract.status.ogs240", after.source = "OGS-240-tam-dung") để file quay lui trả đúng các dòng
-- này về "Tạm dừng". Không đổi cột nào khác (trừ "updatedAt"). Chạy lại an toàn: không còn "Tạm dừng" thì không đổi gì.
-- Hệ quả nghiệp vụ: HĐ / dự án "Hủy" không còn tính vào số liệu trang chủ, nút Đóng dự án không hiện cho các dự án này.
--
-- Xem trước (cho Anna duyệt) — danh sách sẽ bị đổi:
--   SELECT id, code, title, status FROM fin_contract WHERE status = 'Tạm dừng' ORDER BY code;
--   SELECT id, "projectCode", name, contract_status FROM space_project WHERE contract_status = 'Tạm dừng' ORDER BY "projectCode";
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy.sql      (hiện dòng NOTICE)
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_contracts INT;
  v_projects  INT;
BEGIN
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  SELECT 'sql' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 26), NULL, 'contract.status.ogs240', 'fin_contract', c."id",
         jsonb_build_object('status', 'Tạm dừng'), jsonb_build_object('status', 'Hủy', 'source', 'OGS-240-tam-dung'), now()
  FROM "fin_contract" c WHERE c."status" = 'Tạm dừng';
  UPDATE "fin_contract" SET "status" = 'Hủy', "updatedAt" = now() WHERE "status" = 'Tạm dừng';
  GET DIAGNOSTICS v_contracts = ROW_COUNT;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  SELECT 'sql' || substr(md5(random()::text || clock_timestamp()::text || p."id"), 1, 26), NULL, 'contract.status.ogs240', 'space_project', p."id",
         jsonb_build_object('status', 'Tạm dừng'), jsonb_build_object('status', 'Hủy', 'source', 'OGS-240-tam-dung'), now()
  FROM "space_project" p WHERE p."contract_status" = 'Tạm dừng';
  UPDATE "space_project" SET "contract_status" = 'Hủy', "updatedAt" = now() WHERE "contract_status" = 'Tạm dừng';
  GET DIAGNOSTICS v_projects = ROW_COUNT;

  RAISE NOTICE 'OGS-240: đã đổi "Tạm dừng" → "Hủy": % hợp đồng / phụ lục, % dự án (mỗi dòng 1 audit_log)', v_contracts, v_projects;
END $$;

COMMIT;
