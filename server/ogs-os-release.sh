#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Ogs OS — phát hành 1 bản build đã đẩy lên thư mục chờ (CI/CD: .github/workflows/release.yml, hoặc deploy-prod.sh).
# Cài ở /usr/local/sbin/ogs-os-release (root 0755) bằng server/setup-cicd.sh. User ogsdeploy chỉ được sudo đúng lệnh này.
#
#   sudo /usr/local/sbin/ogs-os-release <commit sha> [mốc build UTC, vd 2026-12-04T03:00:00Z]
#
# An toàn: thư mục chờ do ogsdeploy ghi → KHÔNG tin. Script chép nó sang ảnh chụp của root (đọc BẰNG QUYỀN ogsdeploy, nên symlink
# không trỏ được tới file của root), từ chối symlink / file đặc biệt, rồi chỉ dùng ảnh chụp. SQL chạy bằng role thường ogs_os (không
# superuser), Prisma CLI cài cố định ở /opt/ogs-os-tools và chạy trong thư mục tạm chỉ có schema.prisma. App chạy bằng user ogsapp
# (không đặc quyền) — code mới không bao giờ chạy dưới root. Thư mục app thuộc root (ogsapp chỉ ghi .next/cache), env ở
# /etc/ogs-os/env.production (root:ogsapp 0640) — root không chown / chmod đường dẫn nào ogsapp kiểm soát.
#
# Thứ tự: khoá → ảnh chụp + kiểm → backup DB → prisma db push (chỉ thêm = tự áp; mất dữ liệu = DỪNG) → SQL bootstrap → SQL của task
# (mỗi file 1 lần) → giữ bản cũ → thay bản chạy
# → restart (ogsapp) → kiểm /login (không sống = quay về bản cũ) → báo phát hành cho OS.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

REF="${1:-}"
STARTED="${2:-}"
STAGE=/var/www/ogs-os-stage
STAGE_USER=ogsdeploy
SNAP=/var/lib/ogs-os/release
LIVE=/var/www/ogs-os
PREV=/var/www/ogs-os-prev
TOOLS=/opt/ogs-os-tools
ENV_FILE=/etc/ogs-os/env.production
CACHE_DIR="$LIVE/.next/cache"
APP=ogs-os
APP_USER=ogsapp
HEALTH_URL="http://127.0.0.1:3000/login"

die() { echo "❌ $*" >&2; exit 1; }
step() { echo "── $* ──"; }

[ "$(id -u)" = 0 ] || die "Phải chạy bằng root (sudo)"
[[ "$REF" =~ ^[0-9a-f]{7,40}$ ]] || die "Mã commit không hợp lệ"
[[ -z "$STARTED" || "$STARTED" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || die "Mốc build không hợp lệ"
id -u "$APP_USER" >/dev/null 2>&1 || die "Chưa có user $APP_USER — chạy server/setup-cicd.sh"
[ -f "$ENV_FILE" ] && [ ! -L "$ENV_FILE" ] && [ "$(stat -c %U "$ENV_FILE")" = root ] || die "Thiếu $ENV_FILE (file thường, chủ root)"

exec 9>/var/lock/ogs-os-release.lock
flock -w 600 9 || die "Đang có lượt phát hành khác quá 10 phút"

step "1/7 Chụp thư mục chờ + kiểm"
rm -rf "$SNAP"
install -d -o root -g root -m 0700 "$SNAP"
# tar chạy BẰNG ogsdeploy: chỉ đọc được thứ ogsdeploy đọc được. Bung ra bằng root, chủ = root.
( cd / && runuser -u "$STAGE_USER" -- tar -C "$STAGE" -cf - . ) | tar -C "$SNAP" -xf - --no-same-owner
if [ -n "$(find "$SNAP" ! -type f ! -type d -print -quit)" ]; then die "Bản build có symlink / file đặc biệt — từ chối"; fi
# Bỏ bit setuid / setgid / sticky và quyền ghi của nhóm / người khác — bản build không cần, giữ lại là leo quyền.
chmod -R u+rwX,go-w,ug-s,-t "$SNAP"
for f in bootstrap.sql agent-workflows.sql; do
  [ -f "$SNAP/_release/sql/$f" ] || die "Bản build thiếu _release/sql/$f"
  # psql coi dòng bắt đầu bằng \ là lệnh của psql (vd \! chạy shell) — SQL phát hành không được có.
  if grep -qE '^[[:space:]]*\\' "$SNAP/_release/sql/$f"; then die "_release/sql/$f có lệnh psql (dòng bắt đầu bằng \\) — từ chối"; fi
done
for f in "$SNAP"/_release/sql/tasks/*.sql; do
  [ -e "$f" ] || continue
  [[ "$(basename "$f")" =~ ^20[0-9A-Za-z._-]+\.sql$ ]] || die "Tên file SQL của task lạ: $(basename "$f")"
  if grep -qE '^[[:space:]]*\\' "$f"; then die "_release/sql/tasks/$(basename "$f") có lệnh psql (dòng bắt đầu bằng \\) — từ chối"; fi
  # File chạy trong transaction của script (cùng dòng ghi ogs_sql_applied) — tự BEGIN / COMMIT sẽ phá điều đó.
  if grep -qiE '^[[:space:]]*(BEGIN|COMMIT|ROLLBACK)[[:space:]]*;' "$f"; then die "_release/sql/tasks/$(basename "$f") tự mở / đóng transaction — bỏ BEGIN / COMMIT"; fi
done
[ -f "$SNAP/server.js" ] || die "Bản build thiếu server.js"
[ -f "$SNAP/_release/schema.prisma" ] || die "Bản build thiếu _release/schema.prisma"
[ "$(head -c 64 "$SNAP/_release/ref" | tr -d '[:space:]')" = "$REF" ] || die "Bản trong thư mục chờ không phải commit $REF"
PRISMA_VER="$(head -c 32 "$SNAP/_release/prisma-version" | tr -d '[:space:]')"
[[ "$PRISMA_VER" =~ ^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$ ]] || die "Phiên bản Prisma trong bản build không hợp lệ"

env_val() { grep -m1 -E "^$1=" "$ENV_FILE" | sed -E "s/^$1=//; s/^\"(.*)\"$/\1/"; }
DB_URL="$(env_val DATABASE_URL)"
[[ "$DB_URL" =~ ^postgres(ql)?://([^:@/]+):([^@/]+)@([^:/]+):([0-9]+)/([A-Za-z0-9_]+)(\?.*)?$ ]] \
  || die "DATABASE_URL trong $ENV_FILE không đúng dạng postgresql://user:pass@host:port/db"
PG_USER="${BASH_REMATCH[2]}" PG_PASS="${BASH_REMATCH[3]}" PG_HOST="${BASH_REMATCH[4]}" PG_PORT="${BASH_REMATCH[5]}" PG_DB="${BASH_REMATCH[6]}"

step "2/7 Backup DB"
/usr/local/bin/ogs-os-backup.sh

step "3/7 prisma db push (prisma@${PRISMA_VER})"
PRISMA_DIR="$TOOLS/prisma-$PRISMA_VER"
if [ ! -x "$PRISMA_DIR/node_modules/.bin/prisma" ]; then
  install -d -o root -g root -m 0755 "$PRISMA_DIR"
  ( cd "$PRISMA_DIR" && npm install --prefix "$PRISMA_DIR" --no-audit --no-fund --loglevel=error "prisma@$PRISMA_VER" )
fi
# Prisma + psql chạy bằng ogsapp (không đặc quyền) — dù schema / SQL trong bản build có gì cũng không chạy dưới root.
# Mật khẩu DB KHÔNG đi qua tham số dòng lệnh (ps thấy được): ghi vào .pgpass (psql) + .env cạnh schema (Prisma tự nạp), 0600.
# Ghi bằng printf (lệnh có sẵn của bash, không tạo tiến trình) khi thư mục tạm còn của root, XONG mới giao cho ogsapp — không có khe
# để tiến trình của ogsapp tráo symlink.
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
( umask 077
  printf '%s:%s:%s:%s:%s\n' "$PG_HOST" "$PG_PORT" "$PG_DB" "$PG_USER" "$PG_PASS" > "$WORK/.pgpass"
  printf 'DATABASE_URL="%s"\n' "$DB_URL" > "$WORK/.env"
  cp "$SNAP/_release/schema.prisma" "$WORK/schema.prisma" )
chown -R "$APP_USER:$APP_USER" "$WORK"
as_app() { runuser -u "$APP_USER" -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME="/home/$APP_USER" "$@"; }
as_psql() { as_app PGPASSFILE="$WORK/.pgpass" PGHOST="$PG_HOST" PGPORT="$PG_PORT" PGUSER="$PG_USER" PGDATABASE="$PG_DB" psql -X -v ON_ERROR_STOP=1 -q "$@"; }
# Prisma không hiểu cột GENERATED (agent_memory.search — tsvector tìm kiếm bộ nhớ agent) → db push đòi sửa cột đó và Postgres từ chối.
# Cột này TÍNH RA từ title / summary / tags / content (không chứa dữ liệu riêng) → bỏ trước khi push; Prisma tạo lại cột thường,
# bước 4 (prisma/sql/bootstrap.sql) đổi về GENERATED + dựng lại index tìm kiếm.
( cd "$WORK" && as_psql -c "DO \$\$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agent_memory'
             AND column_name = 'search' AND is_generated = 'ALWAYS') THEN
    ALTER TABLE agent_memory DROP COLUMN search;
  END IF;
END \$\$;" )
# Không --accept-data-loss: đổi schema làm mất dữ liệu → Prisma dừng → lượt phát hành dừng, bản đang chạy giữ nguyên.
# Dừng thì PHẢI dựng lại cột search vừa bỏ ở trên (chạy prisma/sql) — không thì bot mất tìm kiếm bộ nhớ tới lượt phát hành sau.
prisma_cli() { ( cd "$WORK" && as_app "$PRISMA_DIR/node_modules/.bin/prisma" "$@" ); }
db_push() { prisma_cli db push --schema schema.prisma --skip-generate; }
stop_push() {
  echo "⚠️  db push dừng — dựng lại cột tìm kiếm bộ nhớ agent rồi mới thoát"
  cat "$SNAP/_release/sql/bootstrap.sql" | ( cd "$WORK" && as_psql -f - ) || echo "❌ Dựng lại cột search lỗi — chạy tay prisma/sql/bootstrap.sql"
  die "$1"
}

# Prisma cũng dừng ở thay đổi CHỈ THÊM mà nó coi là rủi ro (vd unique index trên cột mới, toàn NULL) — 9–10/12 kẹt 2 lần, task đứng
# "Chờ phát hành" cả buổi. Nên: dừng → sinh SQL (prisma migrate diff, chỉ đọc) → nếu MỌI lệnh đều thuộc danh sách CHỈ THÊM (tạo enum /
# bảng / index, thêm giá trị enum, ALTER TABLE chỉ gồm ADD …) thì áp trong 1 transaction rồi push lại. Có lệnh khác (DROP, ALTER COLUMN,
# RENAME, …) → vẫn dừng chờ người như cũ. Dữ liệu cũ vi phạm (trùng giá trị unique, cột NOT NULL không mặc định) → transaction lỗi,
# Postgres huỷ hết, DB giữ nguyên, lượt phát hành dừng.
# Ngoại lệ thứ nhất: DROP INDEX của index mà prisma/sql/bootstrap.sql tạo lại ("CREATE … INDEX IF NOT EXISTS", bước 4 ngay sau) — Prisma
# không biết các index đó (unique riêng phần, index GIN…) nên lần db push nào cũng xoá rồi bootstrap dựng lại; đi đường SQL này cũng vậy.
# 19/12 kẹt 4 lượt (OGS-177 → OGS-174) chỉ vì DROP INDEX "work_item_task_code_uq" (OGS-230: nay khai trong schema.prisma, Prisma hết đòi xoá).
# Ngoại lệ thứ hai: ALTER TABLE … ALTER COLUMN "x" DROP NOT NULL — chỉ NỚI ràng buộc (cột thành không bắt buộc), không mất dòng / giá trị
# nào. 24/12 kẹt lượt 40 → 50 (OGS-203: hoá đơn không cần hợp đồng — fin_invoice."contractId" DROP NOT NULL).
additive_only() {
  python3 - "$1" "$2" <<'PY'
import re, sys
text = open(sys.argv[1], encoding="utf-8").read()
boot = open(sys.argv[2], encoding="utf-8").read() if len(sys.argv) > 2 and sys.argv[2] else ""
recreated = set(re.findall(r'CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+"?([A-Za-z0-9_]+)"?', boot, re.I))
# Bỏ chú thích + dòng thông báo của Prisma (nếu lẫn vào stdout).
NOISE = re.compile(r"^(--|Environment variables loaded|Prisma schema loaded|Datasource )")
body = "\n".join(l for l in text.splitlines() if l.strip() and not NOISE.match(l.lstrip()))
if re.search(r"^\s*\\", body, re.M):
    sys.exit("có lệnh psql (dòng bắt đầu bằng \\)")
stmts = [s.strip() for s in re.split(r";\s*$", body, flags=re.M) if s.strip()]
if not stmts:
    sys.exit("SQL rỗng")
NAME = r'"[A-Za-z0-9_]+"'
ok_single = [
    re.compile(rf"^CREATE TYPE {NAME} AS ENUM \(.*\)$", re.S),
    re.compile(rf"^CREATE TABLE {NAME} \(.*\)$", re.S),
    re.compile(rf"^CREATE (UNIQUE )?INDEX {NAME} ON {NAME}", re.S),
    re.compile(rf"^ALTER TYPE {NAME} ADD VALUE '[^']*'$"),
]
# Mệnh đề của ALTER TABLE được nhận: ADD … (không chứa DROP / RENAME / TRUNCATE / ALTER COLUMN), hoặc nới NOT NULL của 1 cột.
RISKY = re.compile(r"\b(DROP|RENAME|TRUNCATE)\b|ALTER COLUMN")
RELAX_NOT_NULL = re.compile(rf"^ALTER COLUMN {NAME} DROP NOT NULL$")
def ok_clause(c):
    c = c.strip()
    if RELAX_NOT_NULL.match(c):
        return True
    return c.startswith("ADD ") and not RISKY.search(c)
for s in stmts:
    m = re.match(r'^DROP INDEX "([A-Za-z0-9_]+)"$', s)
    if m and m.group(1) in recreated:
        continue
    m = re.match(rf"^ALTER TABLE {NAME}\s+(.*)$", s, re.S)
    if m:
        if all(ok_clause(c) for c in re.split(r",\s*\n", m.group(1))):
            continue
        sys.exit(f"lệnh không chỉ thêm: {s[:160]}")
    if RISKY.search(s):
        sys.exit(f"lệnh không chỉ thêm: {s[:160]}")
    if any(p.match(s) for p in ok_single):
        continue
    sys.exit(f"lệnh không chỉ thêm: {s[:160]}")
print(f"{len(stmts)} lệnh, tất cả chỉ thêm (DROP INDEX chỉ với index bootstrap.sql dựng lại; ALTER COLUMN chỉ DROP NOT NULL)")
PY
}

if ! db_push; then
  # File của root ngoài $WORK (thư mục của ogsapp — root không ghi vào chỗ ogsapp tráo được symlink); psql đọc qua stdin.
  DIFF_SQL="$(mktemp)"
  trap 'rm -rf "$WORK" "$DIFF_SQL"' EXIT
  prisma_cli migrate diff --from-schema-datasource schema.prisma --to-schema-datamodel schema.prisma --script > "$DIFF_SQL" \
    || stop_push "prisma db push dừng và không sinh được SQL để so — bản đang chạy giữ nguyên"
  echo "── SQL Prisma muốn chạy ──"
  cat "$DIFF_SQL"
  if ! additive_only "$DIFF_SQL" "$SNAP/_release/sql/bootstrap.sql"; then
    stop_push "prisma db push dừng: có thay đổi không chỉ thêm (xem SQL ở trên) — bản đang chạy giữ nguyên. Chạy SQL tay đã duyệt rồi phát hành lại"
  fi
  echo "🧩 Thay đổi chỉ thêm — áp trong 1 transaction rồi db push lại"
  ( cd "$WORK" && as_psql --single-transaction -f - ) < "$DIFF_SQL" \
    || stop_push "Áp SQL chỉ thêm lỗi (dữ liệu cũ không hợp ràng buộc mới?) — Postgres đã huỷ, DB giữ nguyên, bản đang chạy giữ nguyên"
  db_push || stop_push "Đã áp SQL chỉ thêm nhưng db push vẫn dừng — bản đang chạy giữ nguyên, xem cảnh báo ở trên"
fi

step "4/7 SQL bootstrap (prisma/sql) — chạy bằng role ${PG_USER}, không superuser"
cat "$SNAP/_release/sql/bootstrap.sql" "$SNAP/_release/sql/agent-workflows.sql" \
  | ( cd "$WORK" && as_psql -f - )

# SQL của task (prisma/sql/20*.sql — dữ liệu mẫu, quyền, trigger, sửa dữ liệu cũ mà db push không làm). Owner 10/12: trước đây người
# phải chạy tay → có file bị quên (OGS-79, OGS-90). Nay: theo thứ tự tên, file nào CHƯA có trong ogs_sql_applied thì chạy — file + dòng
# ghi nhận trong CÙNG 1 transaction (lỗi → Postgres huỷ cả file, chưa ghi nhận, lượt phát hành dừng, bản đang chạy giữ nguyên).
# Đã chạy thì không chạy lại, kể cả khi nội dung file đổi sau đó (chỉ cảnh báo) — sửa dữ liệu tiếp thì viết file mới.
run_task_sql() {
  local dir="$SNAP/_release/sql/tasks" f name sha done_sha
  [ -d "$dir" ] || { echo "(bản build không kèm SQL của task — bỏ qua)"; return 0; }
  ( cd "$WORK" && as_psql -tA -c "SELECT to_regclass('public.ogs_sql_applied') IS NOT NULL" ) | grep -qx t \
    || die "Chưa có bảng ogs_sql_applied (schema.prisma model OgsSqlApplied) — db push chưa tạo?"
  for f in $(find "$dir" -maxdepth 1 -type f -name '20*.sql' | sort); do
    name="$(basename "$f")"
    sha="$(sha256sum "$f" | cut -c1-64)"
    done_sha="$( ( cd "$WORK" && as_psql -tA -v name="$name" <<<"SELECT sha256 FROM ogs_sql_applied WHERE file = :'name'" ) )"
    if [ -n "$done_sha" ]; then
      [ "$done_sha" = "$sha" ] || echo "⚠️  $name đã chạy trước đây nhưng nội dung đã đổi — KHÔNG chạy lại (sửa tiếp thì viết file mới)"
      continue
    fi
    echo "▶ chạy SQL của task: $name"
    { cat "$f"; printf '\nINSERT INTO ogs_sql_applied ("file", "sha256") VALUES (%s, %s);\n' "'$name'" "'$sha'"; } \
      | ( cd "$WORK" && as_psql --single-transaction -f - ) \
      || die "SQL của task $name lỗi — Postgres đã huỷ cả file, bản đang chạy giữ nguyên. Sửa file (hoặc viết file mới) rồi phát hành lại"
  done
}
run_task_sql

app_pm2() { ( cd "$LIVE" && runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" PM2_HOME="/home/$APP_USER/.pm2" pm2 "$@" ); }
restart_app() {
  app_pm2 restart "$APP" --update-env >/dev/null 2>&1 \
    || app_pm2 start server.js --name "$APP" --node-args="--env-file=$ENV_FILE" --log-date-format 'YYYY-MM-DD HH:mm:ss' --time >/dev/null
  app_pm2 save >/dev/null
}
healthy() {
  local i
  for i in $(seq 1 30); do
    curl -fsS -o /dev/null --max-time 5 "$HEALTH_URL" && return 0
    sleep 2
  done
  return 1
}
# Cache của Next là chỗ DUY NHẤT ogsapp ghi được. .next thuộc root nên ogsapp không thay được chính mục cache bằng symlink;
# root chỉ tạo khi chưa có, không bao giờ chown / chmod bên trong.
ensure_cache() { [ -d "$CACHE_DIR" ] || install -d -o "$APP_USER" -g "$APP_USER" -m 0755 "$CACHE_DIR"; }

step "5/7 Thay bản chạy (giữ bản cũ ở $PREV)"
install -d -o root -g root -m 0755 "$PREV"
SYNC=(rsync -a --delete --chown=root:root --exclude='.env*' --exclude='logs/' --exclude='/.next/cache/')
"${SYNC[@]}" "$LIVE/" "$PREV/"
"${SYNC[@]}" --exclude='_release/' "$SNAP/" "$LIVE/"
ensure_cache

step "6/7 Restart (user $APP_USER) + kiểm app sống"
restart_app
if ! healthy; then
  echo "⚠️  $HEALTH_URL không lên sau 60 giây — quay về bản cũ"
  "${SYNC[@]}" "$PREV/" "$LIVE/"
  ensure_cache
  restart_app
  if healthy; then die "Bản $REF lỗi khi chạy — đã quay về bản cũ (DB giữ schema mới)"; fi
  die "Bản $REF lỗi và bản cũ cũng không lên — xem: sudo -u $APP_USER pm2 logs $APP"
fi
echo "App đang chạy bản $REF"

step "7/7 Báo phát hành cho Ogs OS"
TOKEN="$(env_val OPS_RELEASE_TOKEN)"
BASE="$(env_val NEXTAUTH_URL)"
if [ -n "$TOKEN" ] && [ -n "$BASE" ]; then
  payload="{\"repo\":\"ogs-os\",\"ref\":\"$REF\",\"releasedAt\":\"${STARTED:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}\"}"
  curl -sS --max-time 20 --retry 3 -o /dev/null -w 'Báo phát hành: HTTP %{http_code}\n' -X POST "${BASE%/}/api/ops/released" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "$payload" || echo "⚠️  Báo phát hành lỗi mạng"
else
  echo "⚠️  Thiếu OPS_RELEASE_TOKEN / NEXTAUTH_URL — bỏ qua báo phát hành"
fi
rm -rf "$SNAP"

echo "✅ Đã phát hành Ogs OS bản $REF"
