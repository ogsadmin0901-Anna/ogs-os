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

## Chạy local (dựng từ đầu)

Cần: Node.js 22, PostgreSQL 16+ (tạo sẵn DB tên **`ogs_os_dev`** — `prisma db seed` chỉ chạy trên DB tên này), Redis (tuỳ chọn — mất Redis
app vẫn chạy, chỉ tắt cache + giới hạn tần suất).

```bash
cp .env.example .env.local   # điền giá trị — xem bảng biến bên dưới. .env.local bị gitignore, không commit
npm ci
npx prisma generate
npx prisma db push           # tạo bảng theo prisma/schema.prisma
npm run db:bootstrap         # prisma/sql/bootstrap.sql + agent-workflows.sql: index, trigger, cột tìm kiếm mà db push không làm
npm run db:sql               # chạy MỌI file prisma/sql/20*.sql theo thứ tự tên (gồm các file V6.3 2026-12-19-ogs*.sql) — như bước phát hành
npx prisma db seed           # quyền + vai trò hệ thống + tài khoản admin (mặc định admin / admin123, đổi bằng SEED_ADMIN_PASSWORD)
npm run dev                  # http://localhost:3000/login
```

- `npm run db:sql` chạy lại được (mỗi file đều "chạy lại an toàn"). Trên máy chủ, bước phát hành tự chạy mỗi file đúng 1 lần (bảng
  `ogs_sql_applied`) — không chạy tay lệnh này trên production.
- Tài khoản thử V6.3 (5 vai trò CEO / Quản lý / Nhân viên / Finance / People + 1 team thử; script của OGS-166 — có sau khi OGS-166 gộp
  vào develop; chỉ DB thử): `OGS_TEST_ENV=1 npx tsx scripts/create-v63-test-accounts.ts` (mật khẩu chung nhập lúc chạy, không lưu
  trong code). Chạy sau `npx prisma db seed`.
- Tài khoản CEO đầu tiên cho database mới (OGS-168 — chỉ CEO cấp quyền xem lương, gán vai trò CEO, bật / tắt ô "Xem lương" ở bảng phân
  quyền; Admin không tự làm được): `OGS_BOOTSTRAP_CEO=1 npx tsx scripts/create-first-ceo.ts` (hoặc `OGS_BOOTSTRAP_CEO=1 npm run
  bootstrap:ceo`). Script in tên DB, hỏi tên đăng nhập / tên hiển thị (hoặc lấy từ `FIRST_CEO_USERNAME` / `FIRST_CEO_NAME`), mật khẩu
  nhập 2 lần lúc chạy (không lưu, không ghi log), tạo tài khoản Đang hoạt động có vai trò V6.3 CEO. Từ chối, không ghi gì khi: thiếu cờ,
  DB là production (`ogs_os`), DB đã có CEO đang hoạt động, tên đăng nhập đã có. Chạy sau `npm run db:sql` / `npx prisma db seed`.
- Hóa đơn có **Loại doanh thu** (OGS-182): Doanh thu / Đặt cọc / Thu hộ (TK 3388). Báo cáo DT/CP/LN và KPI doanh thu CEO (mục tiêu
  17.000.000.000 ₫ năm 2027, trước VAT — file `prisma/sql/2026-12-19-ogs182-revenue-type.sql` tạo sẵn) chỉ cộng loại Doanh thu.
- Chuyển dữ liệu cũ sang V6.3 có Anna duyệt: `npm run data:v63` — xem [src/lib/import/README.md](src/lib/import/README.md) mục
  "Chuyển dữ liệu cũ sang V6.3". Bản có file SQL sửa dòng cũ: xem "Luật phát hành" ở mục CI/CD.

### Biến môi trường (`.env.example` chỉ là mẫu — repo không chứa key thật; key thật nằm ở env của máy chủ)

| Biến | Bắt buộc | Giá trị |
|---|---|---|
| `DATABASE_URL` | Có | `postgresql://<user>:<mật khẩu>@localhost:5432/ogs_os_dev?connection_limit=10` (máy dev) |
| `AUTH_SECRET` | Có | `openssl rand -base64 33` — mỗi môi trường một giá trị |
| `NEXTAUTH_URL` | Có | `http://localhost:3000` (dev) / địa chỉ công khai (prod) |
| `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` | Có | `openssl rand -base64 32` — giữ nguyên qua các lần phát hành |
| `REDIS_URL` | Không | `redis://localhost:6379` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` | Khi cần tải file | Cloudflare R2 (S3) |
| `NEXT_PUBLIC_APP_NAME`, `FEEDBACK_SPACE_KEY`, `FEEDBACK_SPACE_NAME` | Không | Tên phần mềm, space nhận feedback |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Không | Google Meet cho Calendar (docs/google-meet/SETUP.md) |
| `OPS_RELEASE_TOKEN` | Không | Báo phát hành (≥ 24 ký tự ngẫu nhiên) |
| `GITHUB_READ_TOKEN`, `GITHUB_ORG` | Không | Đọc code GitHub qua MCP (chỉ đọc) |
| `SEED_ADMIN_USERNAME`, `SEED_ADMIN_PASSWORD` | Không | Tài khoản admin do `prisma db seed` tạo trên DB dev |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Không | Thông báo đẩy Web Push lên điện thoại (OGS-266). Tạo cặp khoá: `npx web-push generate-vapid-keys`; `VAPID_SUBJECT` dạng `mailto:<email quản trị>`. Đọc `process.env` lúc chạy (khoá công khai trả qua API, **không** dùng `NEXT_PUBLIC_`). Thiếu 1 trong 3 → bỏ qua gửi đẩy, thông báo trong app vẫn chạy. Chỉ nhận máy chủ push của Google (`fcm.googleapis.com`) và Apple (`*.push.apple.com`) — Firefox / Edge máy tính không bật được |

Kiểm repo không có key: khi thêm biến mới, chỉ ghi **tên** biến vào `.env.example`; giá trị thật đặt ở `.env.local` (máy mình) hoặc
`/etc/ogs-os/env.production` (máy chủ, đổi bằng `server/push-env.sh`).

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

### Luật phát hành: bản có file SQL sửa dòng cũ (V6.3 — OGS-182)

File `prisma/sql/20*.sql` có câu **UPDATE / DELETE dòng đang có** (vd `2026-12-19-ogs180-notifications.sql` đổi nhóm, giờ đọc của
thông báo cũ) vẫn **tự chạy khi phát hành** như mọi file khác. Vì vào `develop` là phát hành ngay, bản có file loại này phải được Anna
duyệt **trước khi gộp**:

1. Dev của US thêm 1 **mục chỉ xem trước** vào `npm run data:v63` (`src/lib/import/data-fix-conversions.ts`, `previewOnly: true`) — dựng
   bảng cũ → mới đúng như các câu UPDATE của file. Thiếu mục này thì không gộp. (OGS-180 đã có mục; OGS-168, 169, 171 tự thêm trước khi gộp.)
2. Người vận hành chạy xem trước trên DB production (chỉ đọc, không ghi gì) từ nhánh của bản sắp phát hành:
   `npm run data:v63 -- preview --only <mã US, vd OGS-180> --out ./doi-chieu` → file `DOI-CHIEU-V63-<ngày>-<giờ>.xlsx`, sheet
   **"Chỉ xem trước"** (bảng, ID, mã, cột, giá trị cũ, giá trị mới, ghi chú). DB chưa có cột mới (chưa db push) thì giá trị cũ là giá trị
   db push sẽ điền. File SQL đã chạy rồi thì 0 dòng.
3. Gửi file Excel cho **Anna duyệt**. Anna đồng ý → gộp vào `develop` (phát hành, file SQL tự chạy). Anna **không đồng ý → hoãn phát
   hành** (không gộp) cho tới khi sửa xong và Anna duyệt lại.

Mục chỉ xem trước **không có bước áp** (lệnh `apply` từ chối dòng của mục này). Sửa dữ liệu cũ bằng lệnh áp có người duyệt (vd Loại doanh
thu hoá đơn cũ) xem [src/lib/import/README.md](src/lib/import/README.md) mục "Chuyển dữ liệu cũ sang V6.3".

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
