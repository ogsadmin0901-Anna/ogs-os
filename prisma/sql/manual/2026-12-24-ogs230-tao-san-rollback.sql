-- Ogs OS — QUAY LUI OGS-230 tạo sẵn (2026-12-24-ogs230-tao-san.sql). CHẠY TAY.
--
-- CHỈ dùng khi bản mới (OGS-203 / OGS-215) CHƯA phát hành. Đã phát hành rồi thì KHÔNG chạy: app đang ghi các cột này (chống lưu 2 lần
-- hoá đơn / khoản chi, khoá chống trùng việc) — xoá là mất dữ liệu đó, và lần db push sau Prisma lại đòi tạo, phát hành lại kẹt.
-- File tự kiểm: cột nào đã có giá trị (khác NULL) → DỪNG, không xoá gì. contractId chỉ đặt lại NOT NULL khi không có hoá đơn nào trống
-- hợp đồng. Không đụng work_item_task_code_uq. Chạy lại an toàn.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs230-tao-san-rollback.sql

BEGIN;

DO $$
DECLARE r record; n bigint;
BEGIN
  FOR r IN SELECT * FROM (VALUES ('fin_invoice', 'client_request_id'), ('fin_expense', 'client_request_id'),
                                 ('work_item', 'dedupe_key')) AS t(tbl, col) LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = r.tbl AND column_name = r.col) THEN
      EXECUTE format('SELECT count(*) FROM %I WHERE %I IS NOT NULL', r.tbl, r.col) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION '%.% đã có % dòng có giá trị — bản mới đã chạy, KHÔNG quay lui', r.tbl, r.col, n;
      END IF;
    END IF;
  END LOOP;
END $$;

DROP INDEX IF EXISTS "fin_invoice_client_request_id_key";
ALTER TABLE "fin_invoice" DROP COLUMN IF EXISTS "client_request_id";
DROP INDEX IF EXISTS "fin_expense_client_request_id_key";
ALTER TABLE "fin_expense" DROP COLUMN IF EXISTS "client_request_id";
DROP INDEX IF EXISTS "work_item_dedupe_key_key";
ALTER TABLE "work_item" DROP COLUMN IF EXISTS "dedupe_key";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "fin_invoice" WHERE "contractId" IS NULL) THEN
    RAISE NOTICE 'Có hoá đơn không gắn hợp đồng — giữ contractId không bắt buộc';
  ELSE
    ALTER TABLE "fin_invoice" ALTER COLUMN "contractId" SET NOT NULL;
  END IF;
END $$;

COMMIT;
