-- OGS-176 (bản sửa) — file báo giá CHỈ đổi được ở Nháp.
-- File 2026-12-19-ogs176-quotes.sql đã lên develop (và đã chạy khi phát hành) với luật cũ: còn đổi file được ở Chờ Manager rà /
-- Chờ CEO duyệt. Theo quy ước, file đã chạy không sửa nữa — file này thay hàm trigger ogs_quotes_read_only() bằng luật mới:
--   đã nộp thì Quản lý / CEO duyệt đúng file đã nộp, muốn sửa thì tạo phiên bản mới; khách / nhãn / phiên bản / người tạo không bao giờ đổi.
-- Code (src/lib/quotes/quote-store.ts, QUOTE_EDITABLE_STATUSES trong quote-model.ts) đã chặn trước — trigger chặn cả đường ghi khác.
-- Tên file cố ý "ogs176-r2-…" (không phải "ogs176b-…"): xếp SAU 2026-12-19-ogs176-quotes.sql cả khi `sort` theo locale (bỏ qua
-- dấu -) lẫn LC_ALL=C — DB mới chạy file cũ trước rồi file này mới thay hàm, không bị bản cũ ghi đè.
-- Chạy lại vẫn an toàn: hàm CREATE OR REPLACE, trigger xoá rồi tạo lại.

CREATE OR REPLACE FUNCTION ogs_quotes_read_only() RETURNS trigger AS $$
BEGIN
  IF NEW."client_id" IS DISTINCT FROM OLD."client_id" OR NEW."brand_id" IS DISTINCT FROM OLD."brand_id"
     OR NEW."version" IS DISTINCT FROM OLD."version" OR NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
    RAISE EXCEPTION 'quotes: không đổi được khách, nhãn, phiên bản, người tạo của báo giá' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status"::text <> 'DRAFT' AND NEW."file_url" IS DISTINCT FROM OLD."file_url" THEN
    RAISE EXCEPTION 'quotes: báo giá đã nộp — chỉ đổi file ở Nháp, muốn sửa thì tạo phiên bản mới' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS quotes_read_only ON "quotes";
CREATE TRIGGER quotes_read_only BEFORE UPDATE ON "quotes"
  FOR EACH ROW EXECUTE FUNCTION ogs_quotes_read_only();
