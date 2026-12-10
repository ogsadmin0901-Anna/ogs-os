#!/bin/bash
# ── Deploy PROD bằng tay (dự phòng) — bình thường CI/CD tự phát hành khi có code vào develop (.github/workflows/release.yml) ──
# Build TRÊN MÁY MÌNH → rsync vào thư mục chờ trên server → chạy cùng lệnh phát hành với CI (/usr/local/sbin/ogs-os-release:
# backup DB → prisma db push → SQL bootstrap → thay bản → kiểm /login, lỗi thì quay về bản cũ → báo phát hành).
#   OGS_SERVER=root@IP bash deploy-prod.sh
# Kèm đẩy .env.production (máy mình) lên server — sửa biến môi trường thì chạy lệnh này, hoặc scp + pm2 restart.
set -e

APP_USER="ogsapp"
ENV_FILE=".env.production"            # env (local, gitignored) — đẩy lên server
SERVER="${OGS_SERVER:-}"              # SSH root tới server Ogs OS
STAGE="/var/www/ogs-os-stage"
REMOTE_ENV="/etc/ogs-os/env.production"
[ -n "$SERVER" ] || { echo "❌ Thiếu OGS_SERVER (vd OGS_SERVER=root@1.2.3.4 bash deploy-prod.sh)"; exit 1; }
[ -f "$ENV_FILE" ] || { echo "❌ Thiếu $ENV_FILE — tạo bằng server/make-env.sh"; exit 1; }

DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -1 | sed -E 's/^DATABASE_URL=//; s/^"(.*)"$/\1/')"
[ -n "$DB_URL" ] || { echo "❌ Không đọc được DATABASE_URL trong $ENV_FILE"; exit 1; }

BUILD_STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
BUILD_REF="$(git rev-parse HEAD)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "❌ Còn thay đổi chưa commit — commit trước (bản phát hành phải khớp 1 commit)"; exit 1
fi

echo "🔧 prisma generate..."
DATABASE_URL="$DB_URL" npx prisma generate

echo "🏗️  build standalone (trên máy mình)..."
pkill -9 -f "$PWD/node_modules/.*next" 2>/dev/null || true  # chỉ tắt next dev CỦA REPO NÀY → tránh race chung .next
rm -rf .next
npm run build
S=.next/standalone
cp -r .next/static "$S/.next/static"
cp -r public "$S/public"
# Prisma engine: build trên Mac chỉ trace engine darwin → copy thủ công engine Linux (debian) vào
mkdir -p "$S/node_modules/.prisma/client"
cp -r node_modules/.prisma/client/. "$S/node_modules/.prisma/client/"
rm -f "$S"/.env*
mkdir -p "$S/_release/sql"
cp prisma/schema.prisma "$S/_release/"
cp prisma/sql/bootstrap.sql prisma/sql/agent-workflows.sql "$S/_release/sql/"
mkdir -p "$S/_release/sql/tasks" && cp prisma/sql/20*.sql "$S/_release/sql/tasks/" 2>/dev/null || true   # SQL của task — phát hành chạy mỗi file 1 lần
node -p "require('prisma/package.json').version" > "$S/_release/prisma-version"
echo "$BUILD_REF" > "$S/_release/ref"

echo "🚚 rsync vào thư mục chờ + đẩy env..."
rsync -az --delete --chown=ogsdeploy:ogsdeploy "$S/" "$SERVER:$STAGE/"
scp "$ENV_FILE" "$SERVER:$REMOTE_ENV"
ssh "$SERVER" "chown root:$APP_USER '$REMOTE_ENV' && chmod 0640 '$REMOTE_ENV'"

echo "🚀 phát hành trên server..."
ssh "$SERVER" "/usr/local/sbin/ogs-os-release '$BUILD_REF' '$BUILD_STARTED_AT'"
