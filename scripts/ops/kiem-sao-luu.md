# Kiểm sao lưu DB Ogs OS và khôi phục thử (OGS-263)

Dùng trước go live để chắc 2 điều: DB PostgreSQL `ogs_os` được **sao lưu tự động mỗi ngày**, và **bản sao khôi phục được**.
Người chạy: bên kỹ thuật có quyền root trên máy chủ OS. Chạy xong gửi 2 file kết quả cho Anna.

## Theo repo: đang có gì

| Có | Ở đâu | Ghi chú |
|---|---|---|
| Sao lưu hằng ngày `pg_dump -Fc ogs_os` vào `/var/backups/ogs-os`, giữ 14 ngày | `server/setup-server.sh` bước 9/9 → cài `/usr/local/bin/ogs-os-backup.sh` | Lịch `/etc/cron.d/ogs-os-backup`: 19:30 UTC = **02:30 giờ VN**. Log: `/var/log/ogs-os-backup.log` |
| Sao lưu trước mỗi lần phát hành | `server/ogs-os-release.sh` bước 2/7 | Dùng chung thư mục và luật giữ 14 ngày với bản hằng ngày |
| Đẩy bản sao ra ngoài máy chủ (rclone) | trong `ogs-os-backup.sh` | **Chỉ chạy** khi đã cài rclone **và** có `/etc/ogs-os-backup.conf` khai `BACKUP_REMOTE`. Mặc định không có |

Kết luận theo repo: **có** cơ chế sao lưu tự động hằng ngày, nhưng mặc định bản sao **chỉ nằm trên chính máy chủ**.
Máy chủ thật có thể khác repo (cài từ bản cũ, có người sửa tay) → phải chạy file kiểm bên dưới mới chắc.

Hai script trong thư mục này **không chứa mật khẩu hay DATABASE_URL**. Chúng vào DB bằng user hệ thống `postgres`
(`runuser -u postgres`, xác thực peer của máy chủ — không cần mật khẩu).

## Bước 1 — Chép 2 script lên máy chủ

Từ máy có repo (thay `root@IP` bằng máy chủ OS):

```bash
scp scripts/ops/kiem-sao-luu.sh scripts/ops/khoi-phuc-thu.sh root@IP:/root/
ssh root@IP
```

## Bước 2 — Chạy file kiểm (chỉ đọc)

```bash
sudo bash /root/kiem-sao-luu.sh 2>&1 | tee /root/kiem-sao-luu-$(date +%F).txt
```

Script **không ghi, không xoá, không đổi gì**. Nó xem:

1. Lịch chạy: `/etc/cron.d/ogs-os-backup`, crontab của root, `/etc/crontab`, dịch vụ cron có chạy không, nhật ký cron 3 ngày gần nhất.
2. Script sao lưu `/usr/local/bin/ogs-os-backup.sh` có trên máy không, các dòng chính.
3. Danh sách bản sao trong `/var/backups/ogs-os`: ngày giờ (giờ VN), dung lượng, bản mới nhất cách đây bao nhiêu giờ, bản mới nhất
   có đọc được không (`pg_restore -l`, chỉ đọc mục lục), giữ được bao nhiêu ngày, quyền thư mục.
4. Dung lượng: tổng bản sao, chỗ trống ổ đĩa, dung lượng DB `ogs_os`.
5. 20 dòng cuối của `/var/log/ogs-os-backup.log`.
6. Bản sao ngoài máy chủ: có rclone không, có `/etc/ogs-os-backup.conf` không, file có khai `BACKUP_REMOTE` không.
   **Không in** nội dung file cấu hình hay khoá rclone.

Cuối file có dòng **KẾT LUẬN**:

- ✅ CÓ sao lưu hằng ngày, có đẩy ra ngoài máy chủ.
- 🟡 CÓ sao lưu hằng ngày nhưng CHƯA ĐỦ: bản sao chỉ nằm trên máy chủ (cần chọn nơi lưu ngoài — xem mục cuối).
- ❌ CHƯA CÓ sao lưu chạy đều (không có lịch, không có bản sao, hoặc bản mới nhất cũ hơn 26 giờ / hỏng).

## Bước 3 — Khôi phục thử vào DB thử

```bash
sudo bash /root/khoi-phuc-thu.sh 2>&1 | tee /root/khoi-phuc-thu-$(date +%F).txt
```

Script làm lần lượt:

1. Chặn tên DB đích nguy hiểm: **từ chối** `ogs_os` (viết hoa hay thường), `postgres`, `template0/1`, hay trùng DB thật.
2. Lấy bản sao mới nhất trong `/var/backups/ogs-os` (hoặc bản chỉ định), in **ngày giờ tạo bản sao** (giờ VN), kiểm file đọc được.
   Không có bản sao → **dừng** kèm thông báo.
3. Kiểm chỗ trống ổ chứa dữ liệu PostgreSQL: cần ≥ 130% dung lượng DB thật. Thiếu → **dừng** kèm thông báo, chưa tạo gì.
4. Tạo DB thử `ogs_restore_test` (nếu DB này đã có sẵn → dừng, không tự xoá), `pg_restore` bản sao vào đó.
5. Đếm dòng các bảng chính (tài khoản, space, việc, bình luận, chat, khách, hoá đơn, chấm công, lịch) ở DB thử và DB thật
   (DB thật đọc trong phiên chỉ đọc). DB thật thường có **nhiều hơn** vì có dữ liệu mới từ sau lúc sao lưu — bình thường.
   Bản sao nhiều hơn DB thật → có cảnh báo (có thể ai đó đã xoá dữ liệu).
6. In **KHÔI PHỤC THỬ THÀNH CÔNG** + tên và ngày giờ bản sao đã dùng, rồi **xoá DB thử** (kể cả khi lỗi giữa chừng).

Tuỳ chọn:

```bash
# Khôi phục 1 bản chỉ định
sudo bash /root/khoi-phuc-thu.sh /var/backups/ogs-os/ogs_os-2026-12-24T19-30-01.dump
# Đổi tên DB thử / giữ DB thử để xem tay (nhớ xoá: sudo -u postgres dropdb ogs_restore_test)
sudo TARGET_DB=ogs_restore_test2 KEEP_TEST_DB=1 bash /root/khoi-phuc-thu.sh
```

Lưu ý: khôi phục làm máy bận vài phút (DB lớn thì lâu hơn) — nên chạy giờ vắng người dùng.

## Bước 4 — Gửi kết quả cho Anna

Gửi 2 file `/root/kiem-sao-luu-<ngày>.txt` và `/root/khoi-phuc-thu-<ngày>.txt` (không chứa mật khẩu). Xong thì xoá 2 script
khỏi `/root` nếu muốn — chúng không cài gì lên máy.

## Nơi lưu bản sao ngoài máy chủ (để Anna chọn)

Hiện bản sao chỉ nằm trên máy chủ OS: máy chủ hỏng ổ, bị xoá nhầm hay mất tài khoản nhà cung cấp là mất cả DB lẫn bản sao.
Script sao lưu đã hỗ trợ sẵn đẩy ra ngoài qua **rclone** (biến `BACKUP_REMOTE`), nên cả 3 lựa chọn dưới đây **không cần sửa code**.

| Lựa chọn | Ưu | Nhược | Cần chuẩn bị |
|---|---|---|---|
| **A. Google Drive công ty** (rclone, loại `drive`) | Không tốn thêm tiền nếu công ty đã có Google Workspace; file đính kèm OS cũng đang ở Drive nên quen; xem / tải bản sao trên trình duyệt | Dùng chung dung lượng Drive của công ty; quyền gắn với 1 tài khoản Google — người đó nghỉ / đổi mật khẩu là đứt (nên dùng Drive dùng chung, không dùng Drive cá nhân); Google giới hạn tốc độ tải lên | 1 Drive dùng chung (Shared drive) riêng cho sao lưu, chỉ 1–2 người quản lý được vào; 1 lần đăng nhập Google để cấp quyền cho rclone |
| **B. Máy chủ khác** (rsync / rclone loại `sftp` qua SSH) | Không phụ thuộc dịch vụ bên thứ ba; nhanh; tự kiểm soát hoàn toàn | Cần sẵn 1 máy chủ thứ hai (nếu phải thuê thêm là tốn tiền); phải tự lo ổ đĩa / bảo trì máy đó; nếu cùng nhà cung cấp, cùng khu vực thì rủi ro chung | Máy chủ thứ hai + 1 user riêng chỉ ghi được vào 1 thư mục; khoá SSH riêng cho việc sao lưu |
| **C. Gói miễn phí dịch vụ lưu trữ** (vd Cloudflare R2 hoặc Backblaze B2, mỗi bên ~10 GB miễn phí; rclone loại `s3` / `b2`) | Bền, tách hẳn khỏi máy chủ; đặt được luật tự xoá bản cũ trên dịch vụ; R2 công ty đã dùng cho file | Vượt hạn mức miễn phí là **tính tiền** (cần Anna duyệt trước); thường phải khai thẻ thanh toán khi đăng ký; cần theo dõi dung lượng | Tài khoản dịch vụ, 1 bucket riêng cho sao lưu, 1 khoá truy cập chỉ cho bucket đó (không dùng chung khoá của app) |

Lưu ý chung cho cả 3:

- **Bản sao chứa toàn bộ dữ liệu OS** (khách, hoá đơn, chấm công…) → nên bọc thêm lớp mã hoá `crypt` của rclone để nơi lưu
  ngoài không đọc được nội dung. Mật khẩu mã hoá phải cất ở chỗ an toàn ngoài máy chủ — mất là không mở được bản sao.
- Script hiện chỉ **chép thêm** lên nơi lưu ngoài, **không xoá bản cũ ở đó** → dung lượng tăng dần (mỗi ngày 1 bản + 1 bản mỗi lần
  phát hành). Cần luật tự xoá trên dịch vụ (lựa chọn C) hoặc dọn định kỳ.

## Cấu hình BACKUP_REMOTE (làm sau khi Anna chọn)

Chạy bằng root trên máy chủ OS:

```bash
# 1. Cài rclone vào /usr/bin (cron chỉ tìm lệnh trong /usr/bin:/bin — KHÔNG cài bằng snap)
apt-get install -y rclone          # hoặc bản mới hơn từ https://rclone.org/install/
command -v rclone                  # phải ra /usr/bin/rclone

# 2. Tạo remote cho root (cấu hình lưu ở /root/.config/rclone/rclone.conf)
rclone config                      # n → đặt tên, vd "saoluu" → chọn loại (drive / sftp / s3 / b2) theo lựa chọn đã duyệt
                                   # (khuyên) tạo thêm remote loại "crypt" bọc lên remote trên, vd "saoluu-mahoa"
chmod 600 /root/.config/rclone/rclone.conf

# 3. Thử ghi / đọc
rclone mkdir saoluu-mahoa:ogs-os/db
rclone lsd saoluu-mahoa:

# 4. Khai cho script sao lưu (chỉ root đọc)
install -m 600 -o root -g root /dev/null /etc/ogs-os-backup.conf
echo 'BACKUP_REMOTE="saoluu-mahoa:ogs-os/db"' > /etc/ogs-os-backup.conf

# 5. Chạy sao lưu 1 lần bằng tay rồi xem bản sao đã lên chưa
/usr/local/bin/ogs-os-backup.sh
rclone ls saoluu-mahoa:ogs-os/db

# 6. Chạy lại file kiểm — mục 6 phải báo "Đã cấu hình đẩy bản sao ra ngoài máy chủ"
bash /root/kiem-sao-luu.sh
```

Không chép nội dung `rclone.conf` hay `/etc/ogs-os-backup.conf` vào việc, bình luận hay chat — file đó chứa khoá.

## Đề xuất thêm (chưa làm)

- Xoay vòng `/var/log/ogs-os-backup.log` (logrotate) — hiện log chỉ dài thêm, không tự cắt.
- Tách số bản giữ lại của bản sao lúc phát hành khỏi bản hằng ngày — ngày phát hành nhiều, thư mục bản sao phình to.
