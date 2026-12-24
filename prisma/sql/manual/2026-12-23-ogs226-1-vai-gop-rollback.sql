-- Ogs OS — QUAY LUI OGS-226 (1/3): bỏ vai gộp "Tài chính & Nhân sự" (role v63_finppl, mã 'finppl'). CHẠY TAY — phát hành KHÔNG tự chạy
-- file trong prisma/sql/manual/. Ngược với prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql.
--
-- Còn người đang giữ vai gộp → DỪNG, không xoá gì (tránh ai đó mất quyền). Quay lui file 2 (gán Sang) / đổi vai những người đó ở
-- /users trước. Không còn ai → xoá quyền + role v63_finppl, trả luật kiểm cột v63_role về 5 mã như OGS-166 (giữ 'salesops' nếu vai
-- Sales & Operation — file 1b — còn trong DB).
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1-vai-gop-rollback.sql
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs226-1-vai-gop-rollback.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_count INT;
  v_codes TEXT := '''ceo'', ''mgr'', ''staff'', ''fin'', ''ppl''';
BEGIN
  SELECT COUNT(*) INTO v_count FROM "user" u
  WHERE u."v63_role" = 'finppl'
     OR EXISTS (SELECT 1 FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
                WHERE a."userId" = u."id" AND r."key" = 'v63_finppl');
  IF v_count > 0 THEN
    RAISE EXCEPTION 'OGS-226: còn % người giữ vai gộp Tài chính & Nhân sự — đổi vai họ trước (hoặc chạy quay lui file 2), không xoá gì', v_count;
  END IF;

  DELETE FROM "role_permission" WHERE "roleId" IN (SELECT "id" FROM "role" WHERE "key" = 'v63_finppl');
  DELETE FROM "role" WHERE "key" = 'v63_finppl';

  IF EXISTS (SELECT 1 FROM "role" WHERE "key" = 'v63_salesops') THEN
    v_codes := v_codes || ', ''salesops''';
  END IF;
  ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_v63_role_chk";
  EXECUTE format('ALTER TABLE "user" ADD CONSTRAINT "user_v63_role_chk" CHECK ("v63_role" IS NULL OR ("v63_role" IN (%s) AND "role"::text <> %L))',
                 v_codes, 'SYSTEM');
  RAISE NOTICE 'OGS-226: đã bỏ vai gộp Tài chính & Nhân sự; cột v63_role nhận: %', v_codes;
END $$;

COMMIT;
