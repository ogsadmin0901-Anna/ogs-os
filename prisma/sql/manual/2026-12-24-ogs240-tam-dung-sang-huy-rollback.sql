-- Ogs OS — QUAY LUI OGS-240 "Tạm dừng → Hủy": trả các HĐ / dự án do file prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy.sql đổi
-- về lại "Tạm dừng". CHẠY TAY — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
--
-- Chỉ trả dòng: (a) có audit_log source "OGS-240-tam-dung" (file đổi đã ghi), lần ghi OGS-240 MỚI NHẤT của dòng đó là lần đổi (chưa quay
-- lui), và (b) hiện vẫn đang "Hủy". Dòng người đã sửa tay sang trạng thái khác sau khi đổi → giữ nguyên. Mỗi dòng trả ghi 1 audit_log
-- source "OGS-240-tam-dung-rollback" → chạy lại file này không đổi gì thêm; chạy lại file đổi rồi quay lui lần nữa vẫn đúng.
-- CHECK Status HĐ của dự án (space_project_contract_status_chk) vẫn nhận "Tạm dừng" (file 2026-12-24-ogs240-contract-status-accepting.sql).
--
-- Xem trước — danh sách sẽ được trả:
--   SELECT entity_type, entity_id, created_at FROM audit_log WHERE action = 'contract.status.ogs240' ORDER BY created_at DESC;
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy-rollback.sql
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs240-tam-dung-sang-huy-rollback.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_contracts INT;
  v_projects  INT;
BEGIN
  CREATE TEMP TABLE ogs240_back ON COMMIT DROP AS
  SELECT entity_type, entity_id
  FROM (
    SELECT DISTINCT ON (entity_type, entity_id) entity_type, entity_id, "after"->>'source' AS source
    FROM "audit_log"
    WHERE "action" = 'contract.status.ogs240'
    ORDER BY entity_type, entity_id, "created_at" DESC, "id" DESC
  ) last
  WHERE last.source = 'OGS-240-tam-dung';

  -- Chỉ giữ dòng hiện vẫn "Hủy".
  DELETE FROM ogs240_back b
  WHERE (b.entity_type = 'fin_contract' AND NOT EXISTS (SELECT 1 FROM "fin_contract" c WHERE c."id" = b.entity_id AND c."status" = 'Hủy'))
     OR (b.entity_type = 'space_project' AND NOT EXISTS (SELECT 1 FROM "space_project" p WHERE p."id" = b.entity_id AND p."contract_status" = 'Hủy'));

  UPDATE "fin_contract" c SET "status" = 'Tạm dừng', "updatedAt" = now()
  FROM ogs240_back b WHERE b.entity_type = 'fin_contract' AND b.entity_id = c."id";
  GET DIAGNOSTICS v_contracts = ROW_COUNT;

  UPDATE "space_project" p SET "contract_status" = 'Tạm dừng', "updatedAt" = now()
  FROM ogs240_back b WHERE b.entity_type = 'space_project' AND b.entity_id = p."id";
  GET DIAGNOSTICS v_projects = ROW_COUNT;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  SELECT 'sql' || substr(md5(random()::text || clock_timestamp()::text || b.entity_id), 1, 26), NULL, 'contract.status.ogs240', b.entity_type, b.entity_id,
         jsonb_build_object('status', 'Hủy'), jsonb_build_object('status', 'Tạm dừng', 'source', 'OGS-240-tam-dung-rollback'), now()
  FROM ogs240_back b;

  RAISE NOTICE 'OGS-240 quay lui: đã trả về "Tạm dừng": % hợp đồng / phụ lục, % dự án', v_contracts, v_projects;
END $$;

COMMIT;
