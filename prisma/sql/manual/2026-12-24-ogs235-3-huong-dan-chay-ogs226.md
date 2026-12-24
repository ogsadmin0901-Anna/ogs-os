# Hướng dẫn chạy SQL tay OGS-226 (vai Tài chính & Nhân sự, Kinh doanh & Vận hành) — cho Anna

Soạn cho OGS-235 (24/12). Phát hành **không** tự chạy file trong `prisma/sql/manual/` — phải chạy tay, đúng thứ tự dưới đây.

## Vì sao cần chạy

- Bảng *Hệ thống → Quyền theo vai trò* đọc quyền thật trong DB. Hai dòng **Tài chính & Nhân sự** và **Kinh doanh & Vận hành** toàn dấu "–" =
  2 vai này chưa có quyền nào trong DB → file 1 và 1b chưa chạy.
- Chưa chạy file 1 thì DB **không nhận** vai `finppl`: Sang hiện chỉ có thể là vai **Tài chính** (`fin`) → tạo việc chọn được Clients /
  Finance / Nội bộ, **không có People**.
- Lỗi 1 (không lưu được việc Finance) **không** do 4 file này: tạo việc không đọc bảng "Quyền theo vai trò". Lỗi 1 do máy chủ chỉ cho
  thành viên space HR & FIN tạo việc — đã gỡ bằng cách thêm Sang vào space FIN, và sửa hẳn trong code OGS-235.

## Trước khi chạy

1. Kiểm hiện trạng (chỉ đọc): `psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-24-ogs235-2-kiem-vai-va-quyen.sql`
   - Mục A: không có dòng `v63_finppl` / `v63_salesops` → chưa chạy file 1 / 1b. Dòng `v63_fin`, `v63_ppl`, `v63_staff` phải có quyền
     (so_quyen > 0) — nếu bằng 0 thì file OGS-166 chưa chạy, dừng lại báo Dev.
2. Xem trước (chỉ đọc): `psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-23-ogs226-0-xem-truoc.sql`
   - Phần C: danh sách người file 3 sẽ đổi vai. Phần E: người cần Anna sửa tay ở /users. Duyệt xong mới chạy file 3.
3. Sao lưu: `pg_dump "$DATABASE_URL" -Fc -f ogs-truoc-ogs226-$(date +%Y%m%d-%H%M).dump`

Chạy trên máy chủ có `DATABASE_URL` của DB thật, đứng ở thư mục repo ogs-os. Mỗi file tự BEGIN / COMMIT: lỗi giữa chừng thì không ghi gì.

## Thứ tự chạy

| Bước | Lệnh | Làm gì | Quay lui |
|---|---|---|---|
| 1 | `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql` | Tạo vai Tài chính & Nhân sự, quyền = Tài chính + Nhân sự | `…-1-vai-gop-rollback.sql` |
| 2 | `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1b-vai-salesops.sql` | Tạo vai Kinh doanh & Vận hành | `…-1b-vai-salesops-rollback.sql` |
| 3 | `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-2-gan-sang.sql` | Gán Sang vai Tài chính & Nhân sự | `…-2-gan-sang-rollback.sql` |
| 4 | `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-3-quy-doi-vai-cu.sql` | Đổi vai cũ → vai V6.3 cho người chưa có vai V6.3 | `…-3-quy-doi-vai-cu-rollback.sql` |

- Mỗi bước in dòng `NOTICE` báo kết quả. Gặp `ERROR` → dừng, chụp màn hình gửi Dev, không chạy bước sau.
- Bước 3 làm được bằng giao diện thay SQL (sau bước 1): /users → Sửa Nhật Sang → ô "Vai trò" = Tài chính & Nhân sự → Lưu.
- Không có `psql`: thay bằng `npx prisma db execute --file <file> --schema prisma/schema.prisma` (không in NOTICE — kiểm lại bằng file
  kiểm ở dưới).
- Cả 4 file chạy lại an toàn (đã làm rồi thì bỏ qua).

## Sau khi chạy

- Chạy lại file kiểm `2026-12-24-ogs235-2-kiem-vai-va-quyen.sql`: mục A có `v63_finppl`, `v63_salesops` với so_quyen > 0; mục D Sang có
  vai `finppl`.
- Hệ thống → Quyền theo vai trò: 2 dòng mới có dấu ✓.
- Sang mở Tạo nhanh → Việc mới: ô Không gian có thêm People. Menu chưa đổi thì đăng xuất rồi đăng nhập lại.

## Quay lui (ngược thứ tự: 4 → 3 → 2 → 1)

```
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-3-quy-doi-vai-cu-rollback.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-2-gan-sang-rollback.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1b-vai-salesops-rollback.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-1-vai-gop-rollback.sql
```

- Quay lui file 3 chỉ trả về "Chưa gán" những người file 3 đổi mà vai vẫn chưa ai sửa tay.
- Quay lui file 2 trả Sang về vai trước đó (thường là Tài chính).
- Quay lui file 1 / 1b **dừng, không xoá gì** nếu còn người giữ vai đó — đổi vai họ ở /users (hoặc quay lui file 2 / 3) trước.
