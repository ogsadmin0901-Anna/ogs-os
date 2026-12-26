-- Ogs OS — OGS-271: tab "Working link" của khách (link file làm việc: Drive, Sheet, Slides…), bảng linh hoạt như Notion.
-- Bảng "customer_working_link" (dòng) + "customer_working_link_column" (cột dùng chung mọi khách) + kiểu enum do `prisma db push` tạo từ
-- prisma/schema.prisma — chạy TRƯỚC file này. File này chỉ bổ sung phần db push không làm:
--   1. Ràng buộc CHECK của dòng: Name không rỗng, URL bắt đầu bằng http:// hoặc https://.
--   2. Tạo sẵn 6 cột như Notion: Name, URL, Type, Source, Status, Created time (id cố định, trùng
--      src/lib/crm/customer-working-link-column-model.ts — DEFAULT_WORKING_LINK_COLUMNS). Đã có thì bỏ qua (ON CONFLICT DO NOTHING).
-- Chỉ thêm bảng / dữ liệu mới, không sửa / xoá dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (nếu cần, chạy tay): DROP TABLE IF EXISTS "customer_working_link"; DROP TABLE IF EXISTS "customer_working_link_column";
--   DROP TYPE IF EXISTS "CustomerWorkingLinkColumnType";

-- ── 1. Ràng buộc dữ liệu của dòng (bảng mới, chưa có dòng nào vi phạm) ──────────────
ALTER TABLE "customer_working_link" DROP CONSTRAINT IF EXISTS "customer_working_link_types_check";
ALTER TABLE "customer_working_link" DROP CONSTRAINT IF EXISTS "customer_working_link_name_check";
ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_name_check" CHECK (btrim("name") <> '');
ALTER TABLE "customer_working_link" DROP CONSTRAINT IF EXISTS "customer_working_link_url_check";
ALTER TABLE "customer_working_link" ADD CONSTRAINT "customer_working_link_url_check" CHECK ("url" ~* '^https?://.+');

-- ── 2. 6 cột mặc định như Notion ──────────────
INSERT INTO "customer_working_link_column" ("id", "key", "name", "type", "position", "hidden", "options", "created_at", "updated_at") VALUES
  ('wlc_name', 'name', 'Name', 'TEXT', 0, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wlc_url', 'url', 'URL', 'URL', 1, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wlc_type', 'type', 'Type', 'MULTI_SELECT', 2, false, '[
    {"id": "wlo_type_sales_plan", "name": "Sales Plan P&L", "color": "green"},
    {"id": "wlo_type_contract", "name": "Contract", "color": "blue"},
    {"id": "wlo_type_quotation", "name": "Quotation", "color": "orange"},
    {"id": "wlo_type_market_research", "name": "Market Research", "color": "purple"},
    {"id": "wlo_type_brief", "name": "Brief", "color": "yellow"},
    {"id": "wlo_type_report", "name": "Report", "color": "pink"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wlc_source', 'source', 'Source', 'SELECT', 3, false, '[
    {"id": "wlo_src_internal", "name": "Internal", "color": "red", "key": "internal"},
    {"id": "wlo_src_ogs_pmax", "name": "External OGS x Pmax", "color": "blue"},
    {"id": "wlo_src_ogs_pmax_client", "name": "External OGS x Pmax x Client", "color": "green"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wlc_status', 'status', 'Status', 'SELECT', 4, false, '[
    {"id": "wlo_st_active", "name": "Active", "color": "green", "key": "active"},
    {"id": "wlo_st_closed", "name": "Closed", "color": "gray", "key": "closed"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wlc_created', 'created_time', 'Created time', 'CREATED_TIME', 5, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
