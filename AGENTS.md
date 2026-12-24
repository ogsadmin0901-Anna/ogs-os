<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Đổi dữ liệu / DB: để phát hành tự chạy, không bắt người chạy tay

Anna không vào được server, nên mọi thay đổi DB phải **tự lên khi phát hành**. File trong `prisma/sql/manual/` chỉ chạy được khi
bên kỹ thuật có quyền root vào server chạy tay — tránh dùng.

1. **Chỉ thêm, chạy lại an toàn** (tạo bảng / cột / index, thêm role, thêm quyền cho role, thêm danh mục, nới ràng buộc như
   `DROP NOT NULL`, sửa luật CHECK cho nhận thêm giá trị) → đặt ở `prisma/sql/YYYY-MM-DD-ogsNNN-<tên>.sql`. Bước phát hành tự chạy
   mỗi file `prisma/sql/20*.sql` đúng 1 lần (bảng `ogs_sql_applied`). Viết để chạy lại không hỏng: `IF NOT EXISTS`,
   `ON CONFLICT DO NOTHING`, `DROP CONSTRAINT IF EXISTS` rồi tạo lại, gói trong `BEGIN; … COMMIT;`.
2. **Gán vai / quyền / space cho một NGƯỜI cụ thể** → không viết SQL. Ghi trong báo cáo cách Anna tự làm trên giao diện (vd /users →
   Sửa → ô "Vai trò"). Giao diện chưa làm được việc đó → làm thêm phần giao diện trong US, không thay bằng SQL tay.
3. **Sửa / xoá dòng đang có** (UPDATE / DELETE dữ liệu cũ) → vẫn đặt ở `prisma/sql/20*.sql`, theo mục "Luật phát hành: bản có file SQL
   sửa dòng cũ" trong README (Anna duyệt bản xem trước trước khi gộp).
4. `prisma/sql/manual/` chỉ cho: file quay lui, sửa sự cố một lần, hoặc thay đổi mất dữ liệu mà bước phát hành cố ý dừng (xoá / đổi tên
   cột). Dùng thì ghi rõ trong báo cáo và mô tả PR: **"Cần bên kỹ thuật chạy SQL tay trên server"** + lý do không tự chạy được.
5. Sửa file trong `server/` (vd `server/ogs-os-release.sh`) → phát hành **không** tự cài lên server. Ghi trong mô tả PR: **"Cần bên kỹ
   thuật cài lại script trên server"**.
