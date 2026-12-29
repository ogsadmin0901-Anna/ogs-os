-- Ogs OS — OGS-359 (Client Studio V3 · tab Working link, mockup Tab 3 Anna gửi 28/12): bảng mặc định đúng 6 cột Tên Working link · Khách ·
-- Type · Source · Trạng thái · Thao tác. Cột URL và Created time (cấu hình cột DÙNG CHUNG mọi khách — bảng customer_working_link_column)
-- chuyển sang ẨN MỘT lần; CEO / Quản lý bật lại được qua nút "Sửa cột". Cột tự thêm giữ nguyên ẩn / hiện đã lưu (cấu hình người dùng tự
-- tạo). Bảng Working File của Tài chính / Nhân sự (office_working_file_column) không đụng.
-- Chỉ đổi dữ liệu cấu hình, không đổi cấu trúc bảng, không đụng dòng link. Phát hành tự chạy file này đúng 1 lần (bảng ogs_sql_applied, sau
-- db push) — KHÔNG chạy tay lại sau khi phát hành (sẽ ẩn lại cột người dùng đã bật). Chạy lại ngay trong lần phát hành thì không hỏng (WHERE
-- chỉ đụng cột còn đang hiện). Không BEGIN / COMMIT.
-- Xem trước cho người duyệt: `npm run data:v63 -- preview --only OGS-359` (src/lib/import/data-fix-ogs359.ts).
-- Quay lui (nếu cần, chạy tay): UPDATE "customer_working_link_column" SET "hidden" = false WHERE "key" IN ('url', 'created_time');

UPDATE "customer_working_link_column" SET "hidden" = true, "updated_at" = CURRENT_TIMESTAMP WHERE "key" IN ('url', 'created_time') AND "hidden" = false;
