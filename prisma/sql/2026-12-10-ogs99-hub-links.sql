-- Ogs OS — OGS-99 (HUB-05): Company Hub có nội dung + nhiều link nguồn + file đính kèm.
-- Phát hành tự chạy file này 1 lần SAU `prisma db push` (db push đã tạo bảng hub_link / hub_file, cột content, và bỏ NOT NULL ở cột
-- link cũ). Chạy lại an toàn: CHECK thêm khi chưa có; chép link chỉ cho dòng CHƯA có link nào trong hub_link.
-- KHÔNG xoá cột link cũ (hub_company_info.url, hub_template.url, hub_training.url, hub_market_update.notion_url) — dọn ở việc sau.

-- ── 1. Ràng buộc db push không tạo được ─────────────────────────────────────
-- Link: đúng 1 dòng cha. File: tối đa 1 dòng cha (cả 4 trống = vừa tải lên, chưa lưu form).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_link_one_parent') THEN
    ALTER TABLE "hub_link" ADD CONSTRAINT "hub_link_one_parent"
      CHECK (num_nonnulls("company_info_id", "template_id", "training_id", "market_update_id") = 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_file_max_one_parent') THEN
    ALTER TABLE "hub_file" ADD CONSTRAINT "hub_file_max_one_parent"
      CHECK (num_nonnulls("company_info_id", "template_id", "training_id", "market_update_id") <= 1);
  END IF;
END $$;

-- ── 2. Chép link cũ thành link đầu tiên (giữ nguyên chữ của link, kể cả link Notion) ──
INSERT INTO "hub_link" ("id", "company_info_id", "url", "sort_order", "created_at")
SELECT substr(md5(random()::text || r."id" || clock_timestamp()::text), 1, 25), r."id", r."url", 0, now()
FROM "hub_company_info" r
WHERE btrim(coalesce(r."url", '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."company_info_id" = r."id");

INSERT INTO "hub_link" ("id", "template_id", "url", "sort_order", "created_at")
SELECT substr(md5(random()::text || r."id" || clock_timestamp()::text), 1, 25), r."id", r."url", 0, now()
FROM "hub_template" r
WHERE btrim(coalesce(r."url", '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."template_id" = r."id");

INSERT INTO "hub_link" ("id", "training_id", "url", "sort_order", "created_at")
SELECT substr(md5(random()::text || r."id" || clock_timestamp()::text), 1, 25), r."id", r."url", 0, now()
FROM "hub_training" r
WHERE btrim(coalesce(r."url", '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."training_id" = r."id");

INSERT INTO "hub_link" ("id", "market_update_id", "url", "sort_order", "created_at")
SELECT substr(md5(random()::text || r."id" || clock_timestamp()::text), 1, 25), r."id", r."notion_url", 0, now()
FROM "hub_market_update" r
WHERE btrim(coalesce(r."notion_url", '')) <> ''
  AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."market_update_id" = r."id");

-- ── 3. Đối soát: mọi dòng có link cũ đều có link đó trong hub_link — thiếu thì dừng (cả file rollback, không mất gì) ──
DO $$
DECLARE
  missing integer;
BEGIN
  SELECT
      (SELECT count(*) FROM "hub_company_info" r WHERE btrim(coalesce(r."url", '')) <> ''
         AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."company_info_id" = r."id" AND l."url" = r."url"))
    + (SELECT count(*) FROM "hub_template" r WHERE btrim(coalesce(r."url", '')) <> ''
         AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."template_id" = r."id" AND l."url" = r."url"))
    + (SELECT count(*) FROM "hub_training" r WHERE btrim(coalesce(r."url", '')) <> ''
         AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."training_id" = r."id" AND l."url" = r."url"))
    + (SELECT count(*) FROM "hub_market_update" r WHERE btrim(coalesce(r."notion_url", '')) <> ''
         AND NOT EXISTS (SELECT 1 FROM "hub_link" l WHERE l."market_update_id" = r."id" AND l."url" = r."notion_url"))
    INTO missing;
  IF missing > 0 THEN
    RAISE EXCEPTION 'OGS-99: % dòng Company Hub chưa chép được link cũ sang hub_link', missing;
  END IF;
END $$;
