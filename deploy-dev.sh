#!/bin/bash
# ── Deploy DEV — BUILD TRÊN MÁY MÌNH rồi ship .next/standalone lên server ───
# (KHÔNG chạy trên server). pm2 restart được trigger qua SSH.
set -e

# ↓↓↓ chỉnh theo môi trường của mày ↓↓↓
APP="ogs-os-dev"                      # tên process pm2 trên server
ENV_FILE=".env.development"           # env (local, gitignored) — DB ogs_os_dev + PORT khác prod
SERVER="root@CHANGE_ME"               # SSH tới server OGS (chưa chốt)
REMOTE_PATH="/var/www/ogs-os-dev"     # thư mục app dev trên server
# ↑↑↑

echo "🔧 prisma generate..."
npx prisma generate

if [ "${SKIP_DB_PUSH:-0}" = "1" ]; then
  echo "⏭️  SKIP_DB_PUSH=1 → bỏ qua db push (đợt deploy không đổi schema)"
else
  echo "🗄️  db push vào DB của $ENV_FILE (DB remote — chạy từ local)..."
  # Lấy DATABASE_URL qua dotenv (parse literal) — KHÔNG dùng `source` để tránh shell expand ký tự $ trong password
  DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -1 | sed -E 's/^DATABASE_URL=//; s/^"(.*)"$/\1/')"
  # KHÔNG dùng --accept-data-loss: DB dev dùng chung (có flow khác tạo bảng/cột riêng, vd feedback_* trên bảng idea).
  # Lệch schema mà cần xoá dữ liệu → db push dừng, deploy dừng → xử lý tay (đưa model vào schema hoặc chủ động xoá).
  DATABASE_URL="$DB_URL" npx prisma db push --skip-generate
fi

echo "🏗️  build standalone (trên máy mình)..."
pkill -9 -f "next dev" 2>/dev/null || true    # tắt next dev (parent)
pkill -9 -f "next-server" 2>/dev/null || true # + worker next-server (cmdline KHÔNG chứa "next dev" nên pkill trên SÓT) → tránh race chung .next: "Cannot find module for page"
rm -rf .next                                 # tránh ENOENT pages-manifest.json khi .next còn rác
npm run build
cp -r .next/static .next/standalone/.next/static
cp -r public .next/standalone/public 2>/dev/null || true
# Prisma engine: Next standalone (build trên Mac) chỉ trace engine darwin → copy thủ công engine Linux (debian) vào
mkdir -p .next/standalone/node_modules/.prisma/client
cp -r node_modules/.prisma/client/. .next/standalone/node_modules/.prisma/client/

echo "🚚 rsync standalone + env lên server..."
rsync -az --delete --exclude='.env*' --exclude='logs/' .next/standalone/ "$SERVER:$REMOTE_PATH/"
scp "$ENV_FILE" "$SERVER:$REMOTE_PATH/$ENV_FILE"

echo "♻️  restart pm2 trên server (qua ssh)..."
ssh "$SERVER" "cd '$REMOTE_PATH' && (pm2 restart '$APP' --update-env || pm2 start server.js --name '$APP' --node-args='--env-file=$ENV_FILE' --log-date-format 'YYYY-MM-DD HH:mm:ss' --time) && pm2 save"

echo "✅ DEV deployed → ssh $SERVER 'pm2 logs $APP'"
