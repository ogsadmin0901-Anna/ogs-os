-- OGS-181 — Tìm kiếm không dấu (ô tìm trên thanh trên + GET /api/v1/search).
-- Hàm public.ogs_search_norm(text) = chữ thường + bỏ dấu tiếng Việt (unaccent — "Khách Hàng Đà Nẵng" → "khach hang da nang").
-- IMMUTABLE để dùng được trong chỉ mục. Chỉ mục GIN trigram trên đúng biểu thức mà src/lib/search/search-core.ts dùng trong
-- `ogs_search_norm(cột) LIKE '%…%'` → Postgres dùng chỉ mục khi từ khoá từ 3 ký tự.
-- Chạy lại an toàn (IF NOT EXISTS / OR REPLACE). Đã thử: prisma db push KHÔNG xoá chỉ mục biểu thức này (Prisma bỏ qua chúng).

CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- unaccent bỏ dấu TRƯỚC rồi mới lower(): DB dùng locale C thì lower() không đổi được chữ hoa có dấu ("Đ", "Á"), sau unaccent chỉ còn ASCII.
CREATE OR REPLACE FUNCTION public.ogs_search_norm(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, $1)) $$;

CREATE INDEX IF NOT EXISTS "crm_customer_name_search_trgm" ON "crm_customer" USING GIN (public.ogs_search_norm("name") gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "crm_customer_code_search_trgm" ON "crm_customer" USING GIN (public.ogs_search_norm("code") gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "work_item_title_search_trgm" ON "work_item" USING GIN (public.ogs_search_norm("title") gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "work_item_deal_code_search_trgm" ON "work_item" USING GIN (public.ogs_search_norm("dealCode") gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "space_project_name_search_trgm" ON "space_project" USING GIN (public.ogs_search_norm("name") gin_trgm_ops);
