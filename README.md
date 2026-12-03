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

## Deploy

`deploy-dev.sh` / `deploy-prod.sh` build trên máy rồi đẩy `.next/standalone` lên server qua SSH. Điền `SERVER` (đang là `CHANGE_ME`) trước khi chạy.
