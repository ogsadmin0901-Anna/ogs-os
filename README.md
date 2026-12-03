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

Lưu ý: Next.js bản này có thay đổi lớn so với bản cũ, đọc `AGENTS.md` trước khi code.

## Deploy (1 server: nginx + Next + Postgres + Redis)

Postgres và Redis chỉ nghe localhost; máy mình build rồi đẩy `.next/standalone` lên qua SSH.

```bash
# 1. Dựng server mới (Ubuntu 22.04/24.04, chạy 1 lần bằng root; DNS của DOMAIN trỏ về server trước khi xin SSL)
scp server/setup-server.sh root@IP:/root/
ssh root@IP 'DOMAIN=os.example.com EMAIL=it@example.com bash /root/setup-server.sh'

# 2. Tạo .env.production trên máy mình (secret mới, lấy DATABASE_URL từ server)
OGS_SERVER=root@IP DOMAIN=os.example.com bash server/make-env.sh

# 3. Deploy: db push (qua SSH tunnel) + SQL bootstrap + build + pm2
OGS_SERVER=root@IP bash deploy-prod.sh

# 4. Lần đầu: tạo admin + quyền + quy trình agent mẫu
OGS_SERVER=root@IP bash bootstrap-prod.sh
```

Backup: `pg_dump` 02:30 mỗi ngày vào `/var/backups/ogs-os` (giữ 14 ngày). Muốn đẩy ra ngoài máy: cài rclone, tạo `/etc/ogs-os-backup.conf` với `BACKUP_REMOTE=...`.
