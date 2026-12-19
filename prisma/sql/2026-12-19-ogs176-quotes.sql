-- Ogs OS — OGS-176: Báo giá có phiên bản theo Nhãn + xác nhận của khách — phần db push không làm.
-- Bảng quotes, quote_confirmations, enum QuoteStatus / QuoteConfirmationResult, khoá duy nhất (brand_id, version) và quote_id do
-- `prisma db push` tạo từ prisma/schema.prisma. File này thêm:
--   1. CHECK phiên bản >= 1 (quotes) và phiên bản khách xác nhận >= 1 (quote_confirmations).
--   2. Trigger chỉ đọc: từ CEO đã duyệt trở đi (CEO_APPROVED, SENT, CONFIRMED, SUPERSEDED) không đổi được file báo giá; khách / nhãn /
--      phiên bản / người tạo không bao giờ đổi. Code (src/lib/quotes/quote-store.ts) đã chặn trước — trigger chặn cả đường ghi khác.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại vẫn an toàn: ràng buộc đã có thì bỏ qua, hàm / trigger tạo lại.

-- ── 1. CHECK phiên bản ─────────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "quotes" ADD CONSTRAINT "quotes_version_positive_chk" CHECK ("version" >= 1);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "quote_confirmations" ADD CONSTRAINT "quote_confirmations_version_positive_chk" CHECK ("confirmed_version" >= 1);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Chỉ đọc sau khi CEO duyệt ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_quotes_read_only() RETURNS trigger AS $$
BEGIN
  IF NEW."client_id" IS DISTINCT FROM OLD."client_id" OR NEW."brand_id" IS DISTINCT FROM OLD."brand_id"
     OR NEW."version" IS DISTINCT FROM OLD."version" OR NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
    RAISE EXCEPTION 'quotes: không đổi được khách, nhãn, phiên bản, người tạo của báo giá' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status"::text NOT IN ('DRAFT', 'PENDING_MANAGER', 'PENDING_CEO')
     AND NEW."file_url" IS DISTINCT FROM OLD."file_url" THEN
    RAISE EXCEPTION 'quotes: báo giá đã được CEO duyệt — chỉ đọc' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS quotes_read_only ON "quotes";
CREATE TRIGGER quotes_read_only BEFORE UPDATE ON "quotes"
  FOR EACH ROW EXECUTE FUNCTION ogs_quotes_read_only();
