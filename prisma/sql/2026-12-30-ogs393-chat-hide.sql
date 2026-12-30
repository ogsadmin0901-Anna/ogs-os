-- Ogs OS — OGS-393: ẩn hội thoại khỏi danh sách Chat của chính mình (vuốt trái / chuột phải → Xoá).
-- Thêm cột "hiddenAt" (lúc ẩn, trống = không ẩn) cho bảng thành viên kênh. Đúng model ChannelMember ở prisma/schema.prisma
-- (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch).
-- Chỉ thêm: không đụng dòng cũ (mọi hội thoại đang có giữ hiddenAt trống = vẫn hiện). Phát hành tự chạy file này 1 lần (sau db push).
-- Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TABLE "channel_member" ADD COLUMN IF NOT EXISTS "hiddenAt" TIMESTAMPTZ;
