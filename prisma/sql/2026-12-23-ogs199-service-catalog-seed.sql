-- Ogs OS — OGS-199: dữ liệu GIẢ cho danh mục Dịch vụ (bảng service_catalog — tạo bởi `prisma db push` từ prisma/schema.prisma).
-- 10 dịch vụ trong 4 nhóm, có 1 dòng đơn vị "%" (dịch vụ tính theo %, không nhập số lượng). KHÔNG có cột giá.
-- Danh mục thật (27 dịch vụ trong 10 nhóm — Master Quotation tab External) Anna nạp khi nghiệm thu: sửa / tắt (active = false) các dòng
-- giả này hoặc thêm dòng mới với số No. khác.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: dòng đã có số No. thì bỏ qua (ON CONFLICT ("no") DO NOTHING) — không
-- ghi đè dòng Anna đã sửa. Không BEGIN / COMMIT.

INSERT INTO "service_catalog" ("id", "no", "group_name", "name", "unit", "is_external", "active") VALUES
  ('ogs199svc01', 1, 'Vận hành gian hàng', 'Vận hành gian hàng Shopee', 'gian hàng / tháng', true, true),
  ('ogs199svc02', 2, 'Vận hành gian hàng', 'Vận hành gian hàng TikTok Shop', 'gian hàng / tháng', true, true),
  ('ogs199svc03', 3, 'Vận hành gian hàng', 'Thiết kế gian hàng và banner', 'bộ', true, true),
  ('ogs199svc04', 4, 'Quảng cáo', 'Quản lý quảng cáo sàn', 'tài khoản / tháng', true, true),
  ('ogs199svc05', 5, 'Quảng cáo', 'Phí quản lý ngân sách quảng cáo', '%', true, true),
  ('ogs199svc06', 6, 'Livestream', 'Phiên livestream bán hàng', 'giờ', true, true),
  ('ogs199svc07', 7, 'Livestream', 'Thuê host livestream', 'giờ', true, true),
  ('ogs199svc08', 8, 'Nội dung', 'Video ngắn sản phẩm', 'video', true, true),
  ('ogs199svc09', 9, 'Nội dung', 'Bộ ảnh sản phẩm', 'bộ', true, true),
  ('ogs199svc10', 10, 'Nội dung', 'Kết nối creator / affiliate', 'creator', true, true)
ON CONFLICT ("no") DO NOTHING;
