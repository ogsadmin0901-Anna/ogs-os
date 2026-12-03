#!/bin/bash
# ── Deploy PROD — BUILD TRÊN MÁY MÌNH rồi ship .next/standalone lên server ──
# (KHÔNG chạy trên server). pm2 restart được trigger qua SSH.
set -e

# ↓↓↓ chỉnh theo môi trường của mày ↓↓↓
APP="ogs-os"                          # tên process pm2 trên server
ENV_FILE=".env.production"            # env (local, gitignored) — dùng cho db push + scp lên server
SERVER="${OGS_SERVER:-}"              # SSH tới server Ogs OS — truyền vào: OGS_SERVER=root@IP bash deploy-prod.sh
REMOTE_PATH="/var/www/ogs-os"         # thư mục app trên server
# ↑↑↑
[ -n "$SERVER" ] || { echo "❌ Thiếu OGS_SERVER (vd OGS_SERVER=root@1.2.3.4 bash deploy-prod.sh)"; exit 1; }
[ -f "$ENV_FILE" ] || { echo "❌ Thiếu $ENV_FILE — tạo bằng server/make-env.sh"; exit 1; }
. server/db-tunnel.sh

# Lấy DATABASE_URL qua dotenv (parse literal) — KHÔNG dùng `source` để tránh shell expand ký tự $ trong password
DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -1 | sed -E 's/^DATABASE_URL=//; s/^"(.*)"$/\1/')"
[ -n "$DB_URL" ] || { echo "❌ Không đọc được DATABASE_URL trong $ENV_FILE"; exit 1; }

echo "🔧 prisma generate..."
DATABASE_URL="$DB_URL" npx prisma generate

if [ "${SKIP_DB_PUSH:-0}" = "1" ]; then
  # Đợt deploy không đổi schema — hoặc DB prod đang có bảng / cột của nhánh khác chưa gộp: db push sẽ XOÁ chúng
  # (bảng RỖNG thì Prisma không cảnh báo mất dữ liệu). Luôn diff schema trước khi deploy prod.
  echo "⏭️  SKIP_DB_PUSH=1 → bỏ qua db push (đợt deploy không đổi schema)"
else
  echo "🗄️  db push vào DB của $ENV_FILE (qua SSH tunnel — Postgres chỉ nghe localhost trên server)..."
  # KHÔNG --accept-data-loss trên prod: schema đổi mà làm mất data (drop/đổi tên cột, bảng) thì
  # db push sẽ DỪNG deploy thay vì âm thầm xoá. Khi đó: backup DB → xử lý thủ công, có chủ đích
  # (prisma.config.ts chặn thêm 1 lớp, cần ALLOW_PROD_DATA_LOSS=ogs_os mới cho qua).
  open_db_tunnel "$SERVER" "$DB_URL"
  DATABASE_URL="$TUNNEL_DB_URL" npx prisma db push --skip-generate
  # db push xoá index / đổi cột không khai báo trong schema (GIN tìm kiếm bộ nhớ agent) → dựng lại ngay (chạy lại an toàn).
  run_bootstrap_sql "$SERVER"
fi

# Mốc phát hành = lúc BẮT ĐẦU build (commit đã nằm trong bản build) — báo OS ở cuối (POST /api/ops/released, docs/agent-pipeline/README.md mục "Chờ phát hành").
BUILD_STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
BUILD_REF="$(git rev-parse HEAD 2>/dev/null || echo "")"
if [ -n "$BUILD_REF" ] && [ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then BUILD_REF="$BUILD_REF-dirty"; fi

echo "🏗️  build standalone (trên máy mình)..."
pkill -9 -f "$PWD/node_modules/.*next" 2>/dev/null || true  # chỉ tắt next dev CỦA REPO NÀY (không đụng dev server repo khác) → tránh race chung .next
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

# Báo OS: repo ogs-os vừa lên production → việc agent đã gộp trước lúc build tự chuyển Done ("Chờ phát hành" → Done).
# KHÔNG BAO GIỜ làm hỏng deploy: lỗi / thiếu cấu hình chỉ cảnh báo — bấm tay "Đã phát hành bản này" ở Users → Agent AI → Chờ phát hành.
report_release() {
  local token url payload code out
  token="$(grep -E '^OPS_RELEASE_TOKEN=' "$ENV_FILE" | head -1 | sed -E 's/^OPS_RELEASE_TOKEN=//; s/^"(.*)"$/\1/')"
  url="${OPS_RELEASE_URL:-$(grep -E '^NEXTAUTH_URL=' "$ENV_FILE" | head -1 | sed -E 's/^NEXTAUTH_URL=//; s/^"(.*)"$/\1/')}"
  if [ -z "$token" ] || [ -z "$url" ]; then
    echo "⚠️  Chưa báo phát hành: thiếu OPS_RELEASE_TOKEN / NEXTAUTH_URL trong $ENV_FILE (bấm tay ở Users → Agent AI → Chờ phát hành)"
    return 0
  fi
  out="$(mktemp)"
  payload="{\"repo\":\"ogs-os\",\"ref\":\"$BUILD_REF\",\"releasedAt\":\"$BUILD_STARTED_AT\"}"
  code="$(curl -sS -o "$out" -w '%{http_code}' --max-time 20 --retry 5 --retry-delay 3 --retry-connrefused \
    -X POST "${url%/}/api/ops/released" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$payload" 2>/dev/null)" || code="000"
  if [ "$code" = "200" ]; then
    echo "📦 Đã báo phát hành ogs-os ($BUILD_REF, mốc $BUILD_STARTED_AT): $(cat "$out" 2>/dev/null)"
  else
    echo "⚠️  Báo phát hành lỗi (HTTP $code): $(cat "$out" 2>/dev/null) — deploy vẫn xong; bấm tay ở Users → Agent AI → Chờ phát hành"
  fi
  rm -f "$out"
  return 0
}
report_release || echo "⚠️  Báo phát hành lỗi — deploy vẫn xong"

echo "✅ PROD deployed → ssh $SERVER 'pm2 logs $APP'"
