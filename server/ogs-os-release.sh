#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Ogs OS — phát hành 1 bản build đã đẩy lên thư mục chờ (CI/CD: .github/workflows/release.yml).
# Cài ở /usr/local/sbin/ogs-os-release (root 0755) bằng server/setup-cicd.sh. User ogsdeploy chỉ được sudo đúng lệnh này.
#
#   sudo /usr/local/sbin/ogs-os-release <commit sha> <mốc build UTC, vd 2026-12-04T03:00:00Z>
#
# Thứ tự: khoá (1 lượt tại 1 lúc) → backup DB → prisma db push (mất dữ liệu = DỪNG) → SQL bootstrap → giữ bản cũ
# → thay bản chạy → restart → kiểm /login sống (không sống = quay về bản cũ) → báo phát hành cho OS.
# Mật khẩu DB / token báo phát hành chỉ đọc từ .env.production trên server — không đi qua GitHub.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REF="${1:-}"
STARTED="${2:-}"
STAGE=/var/www/ogs-os-stage
LIVE=/var/www/ogs-os
PREV=/var/www/ogs-os-prev
ENV_FILE="$LIVE/.env.production"
APP=ogs-os
HEALTH_URL="http://127.0.0.1:3000/login"

die() { echo "❌ $*" >&2; exit 1; }
step() { echo "── $* ──"; }

[ "$(id -u)" = 0 ] || die "Phải chạy bằng root (sudo)"
[[ "$REF" =~ ^[0-9a-f]{7,40}$ ]] || die "Mã commit không hợp lệ: '$REF'"
[[ -z "$STARTED" || "$STARTED" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || die "Mốc build không hợp lệ: '$STARTED'"

exec 9>/var/lock/ogs-os-release.lock
flock -w 600 9 || die "Đang có lượt phát hành khác quá 10 phút"

[ -f "$STAGE/server.js" ] || die "Thư mục chờ $STAGE chưa có bản build (thiếu server.js)"
[ -f "$STAGE/_release/schema.prisma" ] || die "Thiếu $STAGE/_release/schema.prisma"
[ "$(cat "$STAGE/_release/ref" 2>/dev/null)" = "$REF" ] || die "Bản trong thư mục chờ không phải commit $REF"
[ -f "$ENV_FILE" ] || die "Thiếu $ENV_FILE"

env_val() { grep -m1 -E "^$1=" "$ENV_FILE" | sed -E "s/^$1=//; s/^\"(.*)\"$/\1/"; }
DB_URL="$(env_val DATABASE_URL)"
[ -n "$DB_URL" ] || die "Không đọc được DATABASE_URL trong $ENV_FILE"
PRISMA_VER="$(cat "$STAGE/_release/prisma-version")"
[[ "$PRISMA_VER" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Phiên bản Prisma không hợp lệ: '$PRISMA_VER'"

step "1/6 Backup DB"
/usr/local/bin/ogs-os-backup.sh

step "2/6 prisma db push (prisma@${PRISMA_VER})"
# Không --accept-data-loss: đổi schema làm mất dữ liệu → Prisma dừng → lượt phát hành dừng, bản đang chạy giữ nguyên.
( cd "$STAGE/_release" && DATABASE_URL="$DB_URL" npx --yes "prisma@${PRISMA_VER}" db push --schema schema.prisma --skip-generate )

step "3/6 SQL bootstrap (prisma/sql)"
{ printf 'SET ROLE ogs_os;\n'; cat "$STAGE/_release/sql/bootstrap.sql" "$STAGE/_release/sql/agent-workflows.sql"; } \
  | runuser -u postgres -- psql -d ogs_os -v ON_ERROR_STOP=1 -q

step "4/6 Thay bản chạy (giữ bản cũ ở $PREV)"
mkdir -p "$PREV"
rsync -a --delete --exclude='.env*' --exclude='logs/' "$LIVE/" "$PREV/"
rsync -a --delete --exclude='.env*' --exclude='logs/' --exclude='_release/' "$STAGE/" "$LIVE/"

restart_app() {
  cd "$LIVE"
  pm2 restart "$APP" --update-env >/dev/null 2>&1 \
    || pm2 start server.js --name "$APP" --node-args="--env-file=.env.production" --log-date-format 'YYYY-MM-DD HH:mm:ss' --time >/dev/null
  pm2 save >/dev/null
}
healthy() {
  local i
  for i in $(seq 1 30); do
    curl -fsS -o /dev/null --max-time 5 "$HEALTH_URL" && return 0
    sleep 2
  done
  return 1
}

step "5/6 Restart + kiểm app sống"
restart_app
if ! healthy; then
  echo "⚠️  $HEALTH_URL không lên sau 60 giây — quay về bản cũ"
  rsync -a --delete --exclude='.env*' --exclude='logs/' "$PREV/" "$LIVE/"
  restart_app
  healthy && die "Bản $REF lỗi khi chạy — đã quay về bản cũ (DB giữ schema mới)" \
          || die "Bản $REF lỗi và bản cũ cũng không lên — xem: pm2 logs $APP"
fi
echo "App đang chạy bản $REF"

step "6/6 Báo phát hành cho Ogs OS"
TOKEN="$(env_val OPS_RELEASE_TOKEN)"
BASE="$(env_val NEXTAUTH_URL)"
if [ -n "$TOKEN" ] && [ -n "$BASE" ]; then
  payload="{\"repo\":\"ogs-os\",\"ref\":\"$REF\",\"releasedAt\":\"${STARTED:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}\"}"
  out="$(curl -sS --max-time 20 --retry 3 -w ' HTTP %{http_code}' -X POST "${BASE%/}/api/ops/released" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$payload" 2>&1 || true)"
  echo "$out"
else
  echo "⚠️  Thiếu OPS_RELEASE_TOKEN / NEXTAUTH_URL — bỏ qua báo phát hành"
fi

echo "✅ Đã phát hành Ogs OS bản $REF"
