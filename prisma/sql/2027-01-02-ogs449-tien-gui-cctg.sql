-- Ogs OS — OGS-449: sổ Tiền gửi & CCTG (tab Ngân hàng → Tiền gửi & CCTG; 4 ô Tài khoản thanh toán · Tiền gửi có kỳ hạn · CCTG · Tổng tiền).
-- Bảng fin_deposit do `prisma db push` tạo (chạy TRƯỚC file này); ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều
-- không lệch. CHỈ THÊM dòng vào bảng mới: KHÔNG sửa / xoá giao dịch NH, hóa đơn, khoản chi nào (khoản chi CCTG EXP-2026-0125 giữ nguyên —
-- sổ chỉ lấy từ giao dịch NH để không đếm 2 lần).
-- Xem trước (Anna duyệt trước khi gộp): npm run data:v63 -- preview --only OGS-449 — mục src/lib/import/data-fix-ogs449.ts (cùng điều kiện).
-- Cùng luật với bộ nhập sheet 05 (src/lib/finance/deposit-model.ts planDepositSync):
--   1. Giao dịch "Gửi tiền có kỳ hạn" (chiều Ra) chưa gắn khoản → khoản Đang giữ (gốc / giá mua = số tiền, ngày mở = ngày giao dịch). Loại:
--      BNK-2026-0164 / 0185 / 0195 (CCTG Bảo Lộc) hoặc nội dung có CCTG / chứng chỉ / chuyển nhượng → CCTG, còn lại Tiết kiệm. Số sổ đọc
--      từ nội dung; BNK-2026-0166 / 0167 thiếu số thì theo spec. Mệnh giá CCTG để trống (Anna nhập — ô CCTG tạm lấy giá mua).
--   2. Giao dịch "Tất toán tiền gửi" (chiều Vào) chưa gắn khoản: số sổ của đúng 1 khoản Đang giữ có trong nội dung / TK đối ứng → Đã tất toán,
--      lãi = tiền tất toán − gốc.
--   3. Còn lại, đọc được số sổ mới → khoản Đã tất toán, ngày mở / giao dịch mở trống (sổ mở trước 2026), gốc = tiền tất toán − lãi sheet 03
--      (không tìm được lãi → gốc trống). Không thấy số sổ → không tạo ("Chưa ghép" trên tab, người dùng chọn khoản).
-- Mọi bước ghi audit_log. Chạy lại an toàn: giao dịch đã gắn khoản bị bỏ qua (NOT EXISTS + khoá unique open_txn_id / close_txn_id), id cố
-- định theo giao dịch (ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "fin_deposit"; — và bỏ model FinDeposit trong prisma/schema.prisma.

-- ── 0. Bảng fin_deposit ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "fin_deposit" (
    "id" VARCHAR(30) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "number" VARCHAR(60),
    "open_date" DATE,
    "term_months" INTEGER,
    "maturity_date" DATE,
    "principal" DECIMAL(18,0),
    "face_value" DECIMAL(18,0),
    "interest_received" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "status" VARCHAR(10) NOT NULL DEFAULT 'HOLDING',
    "closed_date" DATE,
    "open_txn_id" VARCHAR(30),
    "close_txn_id" VARCHAR(30),
    "note" TEXT,
    "created_by_id" VARCHAR(30),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_deposit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fin_deposit_open_txn_id_key" ON "fin_deposit"("open_txn_id");
CREATE UNIQUE INDEX IF NOT EXISTS "fin_deposit_close_txn_id_key" ON "fin_deposit"("close_txn_id");
CREATE INDEX IF NOT EXISTS "fin_deposit_status_idx" ON "fin_deposit"("status");
CREATE INDEX IF NOT EXISTS "fin_deposit_created_by_id_idx" ON "fin_deposit"("created_by_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_deposit_open_txn_id_fkey') THEN
    ALTER TABLE "fin_deposit" ADD CONSTRAINT "fin_deposit_open_txn_id_fkey"
      FOREIGN KEY ("open_txn_id") REFERENCES "fin_bank_txn"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_deposit_close_txn_id_fkey') THEN
    ALTER TABLE "fin_deposit" ADD CONSTRAINT "fin_deposit_close_txn_id_fkey"
      FOREIGN KEY ("close_txn_id") REFERENCES "fin_bank_txn"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_deposit_created_by_id_fkey') THEN
    ALTER TABLE "fin_deposit" ADD CONSTRAINT "fin_deposit_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 1. Giao dịch "Gửi tiền có kỳ hạn" → khoản Đang giữ ──────────────────────────────
WITH ins AS (
  INSERT INTO "fin_deposit" ("id", "kind", "number", "status", "open_date", "principal", "interest_received", "open_txn_id", "note", "created_at", "updated_at")
  SELECT 'ogs449o' || substr(md5(t."id"), 1, 20),
         CASE WHEN t."code" IN ('BNK-2026-0164', 'BNK-2026-0185', 'BNK-2026-0195') OR regexp_replace(lower(translate(normalize(coalesce(t."content", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') ~ '(cctg|chungchi|chuyennhuong)' OR regexp_replace(lower(translate(normalize(coalesce(t."counterparty", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') ~ '(cctg|chungchi|chuyennhuong)' THEN 'CD' ELSE 'SAVINGS' END,
         coalesce((SELECT m.r[1] FROM regexp_matches(coalesce(t."content", ''), '\d+', 'g') WITH ORDINALITY AS m(r, i) WHERE length(m.r[1]) BETWEEN 10 AND 20 AND m.r[1] <> regexp_replace(coalesce(t."account", ''), '\D', '', 'g') AND m.r[1] <> regexp_replace(coalesce(t."counter_account", ''), '\D', '', 'g') ORDER BY m.i LIMIT 1), CASE WHEN t."code" IN ('BNK-2026-0166', 'BNK-2026-0167') AND t."amount" = 30000000 THEN '14901134446005' WHEN t."code" IN ('BNK-2026-0166', 'BNK-2026-0167') AND t."amount" = 10000000 THEN '14901134447001' END),
         'HOLDING', t."date", t."amount", 0, t."id",
         'OGS-449: tạo từ giao dịch NH ' || t."code", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM "fin_bank_txn" t
   WHERE t."direction" = 'OUT' AND regexp_replace(lower(translate(normalize(coalesce(t."cashflow_category", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') LIKE '%guitiencokyhan%' AND regexp_replace(lower(translate(normalize(coalesce(t."cashflow_category", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') NOT LIKE '%tattoantiengui%'
     AND NOT EXISTS (SELECT 1 FROM "fin_deposit" d0 WHERE d0."open_txn_id" = t."id" OR d0."close_txn_id" = t."id")
  ON CONFLICT DO NOTHING
  RETURNING "id", "kind", "number", "principal", "open_date", "open_txn_id"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs449' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.deposit.create', 'fin_deposit', c."id",
       jsonb_build_object('ticket', 'OGS-449'),
       jsonb_build_object('ticket', 'OGS-449', 'kind', c."kind", 'number', c."number", 'principal', c."principal", 'open_date', c."open_date", 'open_txn_id', c."open_txn_id", 'status', 'HOLDING')
  FROM ins c;

-- ── 2. Giao dịch "Tất toán tiền gửi" → khoản Đang giữ có số sổ trong nội dung ──────────
WITH cand AS (
  SELECT t."id" AS "txn_id", t."code", t."date", t."amount", coalesce(
  (SELECT sum(bm."amount") FROM "fin_bank_match" bm JOIN "fin_invoice" fi ON fi."id" = bm."invoice_id" WHERE bm."bank_txn_id" = t."id" AND bm."doc_type" = 'INV' AND fi."revenue_type" = 'FINANCIAL_INCOME'),
  CASE WHEN (SELECT count(*) FROM "fin_bank_txn" t2 WHERE t2."date" = t."date" AND t2."direction" = 'IN' AND regexp_replace(lower(translate(normalize(coalesce(t2."cashflow_category", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') LIKE '%tattoantiengui%') = 1
       THEN (SELECT sum(fi2."amountExVat") FROM "fin_invoice" fi2 WHERE fi2."revenue_type" = 'FINANCIAL_INCOME' AND fi2."issueDate" = t."date") END) AS "interest", d."id" AS "dep_id",
         count(*) OVER (PARTITION BY t."id") AS "n_txn"
    FROM "fin_bank_txn" t
    JOIN "fin_deposit" d ON d."status" = 'HOLDING' AND d."close_txn_id" IS NULL AND length(regexp_replace(coalesce(d."number", ''), '\D', '', 'g')) >= 6
       AND (regexp_replace(coalesce(d."number", ''), '\D', '', 'g') IN (SELECT x.r[1] FROM regexp_matches(coalesce(t."content", ''), '\d+', 'g') AS x(r)) OR regexp_replace(coalesce(d."number", ''), '\D', '', 'g') = regexp_replace(coalesce(t."counter_account", ''), '\D', '', 'g'))
       AND (d."open_date" IS NULL OR d."open_date" <= t."date")
   WHERE t."direction" = 'IN' AND regexp_replace(lower(translate(normalize(coalesce(t."cashflow_category", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') LIKE '%tattoantiengui%'
     AND NOT EXISTS (SELECT 1 FROM "fin_deposit" d0 WHERE d0."open_txn_id" = t."id" OR d0."close_txn_id" = t."id")
), pick AS (
  SELECT c.*, row_number() OVER (PARTITION BY c."dep_id" ORDER BY c."date", c."code") AS "rn" FROM cand c WHERE c."n_txn" = 1
), changed AS (
  UPDATE "fin_deposit" d
     SET "status" = 'CLOSED', "close_txn_id" = p."txn_id", "closed_date" = p."date",
         "interest_received" = CASE WHEN d."interest_received" > 0 THEN d."interest_received"
                                    WHEN d."principal" IS NOT NULL THEN greatest(0, p."amount" - d."principal")
                                    WHEN p."interest" > 0 THEN p."interest" ELSE 0 END,
         "updated_at" = CURRENT_TIMESTAMP
    FROM pick p
   WHERE p."dep_id" = d."id" AND p."rn" = 1 AND d."close_txn_id" IS NULL
  RETURNING d."id", p."txn_id", p."date", d."interest_received"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs449' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.deposit.close', 'fin_deposit', c."id",
       jsonb_build_object('ticket', 'OGS-449', 'status', 'HOLDING'),
       jsonb_build_object('ticket', 'OGS-449', 'status', 'CLOSED', 'close_txn_id', c."txn_id", 'closed_date', c."date", 'interest_received', c."interest_received")
  FROM changed c;

-- ── 3. Tất toán còn lại thấy số sổ mới → khoản Đã tất toán (sổ mở trước 2026) ───────────
WITH src AS (
  SELECT DISTINCT ON (x."num") x.*
    FROM (
      SELECT t."id", t."code", t."date", t."amount", CASE WHEN t."code" IN ('BNK-2026-0164', 'BNK-2026-0185', 'BNK-2026-0195') OR regexp_replace(lower(translate(normalize(coalesce(t."content", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') ~ '(cctg|chungchi|chuyennhuong)' OR regexp_replace(lower(translate(normalize(coalesce(t."counterparty", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') ~ '(cctg|chungchi|chuyennhuong)' THEN 'CD' ELSE 'SAVINGS' END AS "kind", (SELECT m.r[1] FROM regexp_matches(coalesce(t."content", ''), '\d+', 'g') WITH ORDINALITY AS m(r, i) WHERE length(m.r[1]) BETWEEN 10 AND 20 AND m.r[1] <> regexp_replace(coalesce(t."account", ''), '\D', '', 'g') AND m.r[1] <> regexp_replace(coalesce(t."counter_account", ''), '\D', '', 'g') ORDER BY m.i LIMIT 1) AS "num", coalesce(
  (SELECT sum(bm."amount") FROM "fin_bank_match" bm JOIN "fin_invoice" fi ON fi."id" = bm."invoice_id" WHERE bm."bank_txn_id" = t."id" AND bm."doc_type" = 'INV' AND fi."revenue_type" = 'FINANCIAL_INCOME'),
  CASE WHEN (SELECT count(*) FROM "fin_bank_txn" t2 WHERE t2."date" = t."date" AND t2."direction" = 'IN' AND regexp_replace(lower(translate(normalize(coalesce(t2."cashflow_category", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') LIKE '%tattoantiengui%') = 1
       THEN (SELECT sum(fi2."amountExVat") FROM "fin_invoice" fi2 WHERE fi2."revenue_type" = 'FINANCIAL_INCOME' AND fi2."issueDate" = t."date") END) AS "interest"
        FROM "fin_bank_txn" t
       WHERE t."direction" = 'IN' AND regexp_replace(lower(translate(normalize(coalesce(t."cashflow_category", ''), NFC), 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđÀÁẠẢÃÂẦẤẬẨẪĂẰẮẶẲẴÈÉẸẺẼÊỀẾỆỂỄÌÍỊỈĨÒÓỌỎÕÔỒỐỘỔỖƠỜỚỢỞỠÙÚỤỦŨƯỪỨỰỬỮỲÝỴỶỸĐ', 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyydaaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd')), '[^a-z0-9]', '', 'g') LIKE '%tattoantiengui%'
         AND NOT EXISTS (SELECT 1 FROM "fin_deposit" d0 WHERE d0."open_txn_id" = t."id" OR d0."close_txn_id" = t."id")
    ) x
   WHERE x."num" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM "fin_deposit" d WHERE regexp_replace(coalesce(d."number", ''), '\D', '', 'g') = x."num")
   ORDER BY x."num", x."date", x."code"
), ins AS (
  INSERT INTO "fin_deposit" ("id", "kind", "number", "status", "open_date", "principal", "interest_received", "closed_date", "close_txn_id", "note", "created_at", "updated_at")
  SELECT 'ogs449c' || substr(md5(s."id"), 1, 20), s."kind", s."num", 'CLOSED', NULL,
         CASE WHEN s."interest" IS NOT NULL THEN s."amount" - greatest(s."interest", 0) END,
         greatest(coalesce(s."interest", 0), 0), s."date", s."id",
         'OGS-449: sổ mở trước 2026 — tạo từ giao dịch tất toán ' || s."code" || CASE WHEN s."interest" IS NULL THEN ' (chưa tìm được lãi ở sheet 03 — gốc để trống)' ELSE '' END,
         CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM src s
  ON CONFLICT DO NOTHING
  RETURNING "id", "kind", "number", "principal", "interest_received", "closed_date", "close_txn_id"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs449' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.deposit.create', 'fin_deposit', c."id",
       jsonb_build_object('ticket', 'OGS-449'),
       jsonb_build_object('ticket', 'OGS-449', 'kind', c."kind", 'number', c."number", 'principal', c."principal", 'interest_received', c."interest_received", 'closed_date', c."closed_date", 'close_txn_id', c."close_txn_id", 'status', 'CLOSED')
  FROM ins c;
