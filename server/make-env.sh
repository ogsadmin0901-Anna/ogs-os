#!/usr/bin/env bash
# Ogs OS — tạo .env.production trên MÁY MÌNH (gitignored; deploy-prod.sh scp lên server). Toàn bộ secret MỚI, không dùng lại của Arena.
#   OGS_SERVER=root@IP DOMAIN=os.example.com bash server/make-env.sh
# Lấy DATABASE_URL từ /root/ogs-os-db.env do server/setup-server.sh tạo.
set -euo pipefail
cd "$(dirname "$0")/.."

SERVER="${OGS_SERVER:?Thiếu OGS_SERVER, vd OGS_SERVER=root@1.2.3.4}"
DOMAIN="${DOMAIN:?Thiếu DOMAIN, vd DOMAIN=os.example.com}"
SCHEME="${SCHEME:-https}"   # http khi chưa có SSL (vd đang chạy tạm bằng IP)
OUT=".env.production"

if [ -f "$OUT" ] && [ "${FORCE:-0}" != "1" ]; then
  echo "❌ $OUT đã có. Tạo lại = đổi AUTH_SECRET (mọi người bị đăng xuất) + khoá Server Action. Chắc chắn thì chạy với FORCE=1."
  exit 1
fi

DB_LINE="$(ssh "$SERVER" 'grep -E "^DATABASE_URL=" /root/ogs-os-db.env')"
[ -n "$DB_LINE" ] || { echo "❌ Không đọc được DATABASE_URL trên server (đã chạy server/setup-server.sh chưa?)"; exit 1; }

rnd() { openssl rand -base64 "$1" | tr -d '\n'; }

umask 077
cat > "$OUT" <<EOF
# Ogs OS — PRODUCTION. Sinh bởi server/make-env.sh lúc $(date -u +%FT%TZ). KHÔNG commit.
${DB_LINE}
AUTH_SECRET="$(rnd 33)"
NEXTAUTH_URL="${SCHEME}://${DOMAIN}"
# Giữ NGUYÊN qua mọi lần deploy (đổi → tab đang mở báo "Failed to find Server Action").
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="$(rnd 32)"
PORT=3000
HOSTNAME=127.0.0.1
REDIS_URL="redis://127.0.0.1:6379"

# Lưu file upload (Cloudflare R2) — điền để bật đính kèm / ảnh.
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=ogs-os
R2_PUBLIC_URL=

# deploy-prod.sh báo phát hành → việc agent "Chờ phát hành" tự Done.
OPS_RELEASE_TOKEN="$(openssl rand -hex 32)"

# (Tuỳ chọn) đọc code GitHub qua MCP — token fine-grained, Contents: Read.
GITHUB_READ_TOKEN=
GITHUB_ORG=
# (Tuỳ chọn) Google Meet cho Calendar.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
EOF

echo "✅ Đã tạo $OUT (chmod 600). Còn trống: R2_* (upload file), GITHUB_READ_TOKEN, GOOGLE_* — điền khi cần."
