-- Ogs OS — OGS-429: màn sửa mẫu E-commerce (/ceo/process-templates). db push đã thêm cột: process_template_version.source (mặc định 'code'),
-- code_key (unique), pending, edited_by_id, applied_from_id; process_template_step.enabled (mặc định true).
-- File này GHI BÙ cho các phiên bản ĐÃ NẠP trước OGS-429: nguồn = code + mã bản code (seed-data.ts `codeKey`). Seed mới (seed.ts) nhận biết bản
-- code đã nạp theo MÃ, không theo số phiên bản — thiếu bước này thì lần chạy sau nạp lại Vận hành bản 1, bản 2, Khởi động bản 1… thành phiên bản mới.
-- Phiên bản bị trigger khoá (bootstrap.sql) → bật cờ ghi bù CHỈ trong giao dịch của file này (SET LOCAL), xong tắt lại.
-- Phát hành tự chạy file này 1 lần (sau db push + bootstrap.sql, trong 1 transaction). Chạy lại an toàn: chỉ ghi dòng chưa có mã, mã chưa dùng.
-- Không BEGIN / COMMIT.

-- Hàm trigger có cờ ghi bù (cùng nội dung với bootstrap.sql) — để file này không phụ thuộc thứ tự chạy.
CREATE OR REPLACE FUNCTION "process_template_version_immutable"() RETURNS trigger AS $$
BEGIN
  IF current_setting('ogs.process_template_backfill', true) = 'on' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '%: phiên bản mẫu quy trình tạo xong không được sửa — lên phiên bản mới (OGS-67)', TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;

SET LOCAL ogs.process_template_backfill = 'on';

UPDATE "process_template_version" v
SET "code_key" = m.code_key, "source" = 'code'
FROM "process_template" t,
  (VALUES
    ('UGC Booking', 1, 'ugc-booking@1'),
    ('E-commerce · Vận hành tuần & sale', 1, 'ecom-weekly-sale@1'),
    ('Social Commerce / DTC · Tracking & đối soát', 1, 'social-dtc@1'),
    ('Cross-border · Go/No-go', 1, 'cross-border@1'),
    ('E-commerce · Vận hành', 1, 'ecom-ops@1'),
    ('E-commerce · Vận hành', 2, 'ecom-ops@2'),
    ('E-commerce · Khởi động, ra mắt, bàn giao', 1, 'ecom-launch@1')
  ) AS m(name, version, code_key)
WHERE v."templateId" = t."id"
  AND t."name" = m.name
  AND v."version" = m.version
  AND v."code_key" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "process_template_version" x WHERE x."code_key" = m.code_key);

SET LOCAL ogs.process_template_backfill = 'off';
