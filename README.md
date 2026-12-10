# Ogs OS

Hệ thống quản lý công việc của OGS. Tách từ Arena QMS (bản develop ngày 2026-12-03), chỉ giữ phần lõi quản lý công việc.

## Có gì

- Space, việc (Epic / US / Task / Bug / subtask), Sprint, Backlog, Board, Timeline
- Dự án, bình luận, đính kèm, thông báo
- Chat nội bộ, Calendar tuần, Goals / OKR
- Sản phẩm, Discovery, Roadmap
- Bug, test case, chất lượng, feedback
- User, role, phân quyền, đăng nhập
- Agent AI (hub + `/api/agent/v1`) và MCP (`/api/mcp`). Agent hiện dùng chung bộ chạy arena-agent.

Đã bỏ so với Arena QMS: CRM, bán hàng/kho/thu chi, retail, marketing, KPI, HRM/chấm công, giải đấu, đánh giá năng lực, sơ đồ tổ chức, ngân sách, BXH, biên bản họp.

## Chạy local

```bash
cp .env.example .env.local   # điền DATABASE_URL, AUTH_SECRET, ...
npm ci
npx prisma generate
npx prisma db push           # DB mới — tạo bảng theo schema
npx prisma db seed           # quyền + 1 tài khoản admin
npm run dev
```

Dữ liệu GIẢ cho Finance (OGS-69 — hợp đồng, hóa đơn, chặng thu, khoản chi, giao dịch NH trải 2026–2027; chỉ DB thử, không chạy
khi `NODE_ENV=production` hay DB `ogs_os`): `node --import tsx scripts/seed-finance-fake.ts --confirm-fake-db`.
Cùng script nạp thêm bộ 3 tháng T9–T11/2026 + Kế hoạch giả (`fin_plan_line`) cho tab "Doanh thu / Chi phí / Lợi nhuận" (OGS-85). DB đã có
dữ liệu cũ: chạy `prisma/sql/2026-12-10-ogs85-fin-pnl.sql` (hoặc `prisma db push` + `npm run db:bootstrap`) trước.

Dữ liệu GIẢ cho Data Hub → Từ điển KPI (OGS-83 — KPI mẫu GMV / NMV / Cohort hoàn-hủy, v1 + v2, số chốt giả; cùng chốt chặn như Finance):
`node --import tsx scripts/seed-data-hub-fake.ts --confirm-fake-db`.

Lưu ý: Next.js bản này có thay đổi lớn so với bản cũ, đọc `AGENTS.md` trước khi code.

## Phát hành tự động (CI/CD)

**develop = nhánh phát hành.** Mỗi khi có code vào `develop` (merge PR / agent gộp), GitHub Actions
[`.github/workflows/release.yml`](.github/workflows/release.yml) tự: kiểm (tsc + test) → build trên Linux → đẩy lên
`/var/www/ogs-os-stage` (user `ogsdeploy`) → chạy [`server/ogs-os-release.sh`](server/ogs-os-release.sh) trên server:
backup DB → `prisma db push` (đổi schema làm mất dữ liệu = **dừng**, bản đang chạy giữ nguyên) → SQL bootstrap → thay bản chạy
→ kiểm `/login` (lỗi = **tự quay về bản cũ**) → báo phát hành cho OS (việc agent "Chờ phát hành" → Done).

- Xem / chạy lại: GitHub → Actions → **Phát hành** (có nút Run workflow để phát hành tay).
- Secrets trên GitHub: `OGS_DEPLOY_SSH_KEY`, `OGS_DEPLOY_KNOWN_HOSTS`, `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` (phải trùng giá trị trên server).
  Mật khẩu DB / token báo phát hành chỉ nằm trên server.
- Phía server cài bằng [`server/setup-cicd.sh`](server/setup-cicd.sh): user `ogsdeploy` chỉ được sudo đúng lệnh `ogs-os-release`.
- App chạy bằng user `ogsapp` (không đặc quyền, pm2 riêng); thư mục app `/var/www/ogs-os` thuộc root, env ở `/etc/ogs-os/env.production`.
- Đổi biến môi trường: sửa `.env.production` trên máy rồi `OGS_SERVER=root@IP bash server/push-env.sh` — CI/CD không đụng file env.
- Phát hành tay (dự phòng): `OGS_SERVER=root@IP bash deploy-prod.sh` — build trên máy, cùng đường phát hành với CI.
- Xem log app: `ssh root@IP 'sudo -u ogsapp pm2 logs ogs-os'`.
- File SQL chạy tay (không nằm trong đường phát hành, chạy lại an toàn — staging trước, rồi production):
  - OGS-57 (CRM khách hàng: Ngành, Trạng thái hồ sơ, Nguồn lead 10.3, tên chuẩn hoá khách cũ, bộ đếm mã CUS):
    `npx prisma db execute --file prisma/sql/2026-12-08-ogs57-crm-customer-cus.sql --schema prisma/schema.prisma`
  - OGS-83 (Data Hub: hồ sơ / nhật ký Agent Control, KPI + phiên bản + số đã chốt + nơi dùng, trigger chặn sửa phiên bản / số đã chốt):
    `npx prisma db execute --file prisma/sql/2026-12-10-ogs83-data-hub.sql --schema prisma/schema.prisma`
  - OGS-87 (vai trò CEO: mọi quyền Xem + Quản lý vai trò; vai trò HR: Xem Finance + Xem phân quyền — chỉ chèn; quyền Admin đã gỡ
    khỏi CEO / HR sẽ được cấp lại):
    `npx prisma db execute --file prisma/sql/2026-12-10-ogs87-ceo-hr-perms.sql --schema prisma/schema.prisma`

## Deploy (1 server: nginx + Next + Postgres + Redis)

Postgres và Redis chỉ nghe localhost; máy mình build rồi đẩy `.next/standalone` lên qua SSH.

```bash
# 1. Dựng server mới (Ubuntu 22.04/24.04, chạy 1 lần bằng root; DNS của DOMAIN trỏ về server trước khi xin SSL)
scp server/setup-server.sh root@IP:/root/
ssh root@IP 'DOMAIN=os.example.com EMAIL=it@example.com bash /root/setup-server.sh'

# 2. Tạo .env.production trên máy mình (secret mới, lấy DATABASE_URL từ server)
OGS_SERVER=root@IP DOMAIN=os.example.com bash server/make-env.sh

# 3. Cài nhận bản phát hành (user ogsapp chạy app, ogsdeploy cho GitHub Actions) — xem mục CI/CD
scp server/setup-cicd.sh server/ogs-os-release.sh root@IP:/root/
ssh root@IP 'bash /root/setup-cicd.sh /root/ogs-os-release.sh "<public key ed25519 của GitHub Actions>"'

# 3b. Phát hành lần đầu: push vào develop (CI/CD) hoặc bấm tay
OGS_SERVER=root@IP bash deploy-prod.sh

# 4. Lần đầu: tạo admin + quyền + quy trình agent mẫu
OGS_SERVER=root@IP bash bootstrap-prod.sh
```

Backup: `pg_dump` 02:30 mỗi ngày vào `/var/backups/ogs-os` (giữ 14 ngày). Muốn đẩy ra ngoài máy: cài rclone, tạo `/etc/ogs-os-backup.conf` với `BACKUP_REMOTE=...`.
