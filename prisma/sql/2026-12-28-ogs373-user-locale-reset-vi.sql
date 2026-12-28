-- Ogs OS — OGS-373 (mở lại nút VI | EN cho mọi người dùng): đưa mọi tài khoản đang lưu ngôn ngữ "en" về "vi" MỘT lần.
-- Lý do (Anna chốt 28/12 — mặc định tiếng Việt, chỉ ai tự bấm EN mới thấy tiếng Anh): không phân biệt được "en" do người tự chọn với "en"
-- bị ghi do lỗi cũ "lúc VI lúc EN". Ai thật sự muốn tiếng Anh chỉ cần bấm EN lại 1 lần (menu tài khoản / Hồ sơ cá nhân).
-- Chỉ đổi dữ liệu, không đổi cấu trúc bảng (cột "locale" giữ nguyên, mặc định 'vi').
-- Phát hành tự chạy file này đúng 1 lần (bảng ogs_sql_applied, sau db push) — KHÔNG chạy tay lại sau khi phát hành (sẽ xoá lựa chọn EN
-- người dùng bấm sau đó). Chạy lại ngay trong lần phát hành thì không hỏng (WHERE chỉ đụng dòng còn 'en'). Không BEGIN / COMMIT.
-- Xem trước cho người duyệt: `npm run data:v63 -- preview --only OGS-373` (src/lib/import/data-fix-ogs373.ts).

UPDATE "user" SET "locale" = 'vi' WHERE "locale" = 'en';
