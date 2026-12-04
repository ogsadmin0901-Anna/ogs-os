#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Ogs OS — dựng server MỚI (Ubuntu 22.04 / 24.04 / 26.04 hoặc Debian 12), 1 máy chạy chung:
#   nginx (HTTPS) → Next standalone (pm2, cổng 3000, chỉ localhost) → Postgres + Redis (chỉ localhost)
#
# Chạy 1 lần bằng root. Chạy lại vẫn an toàn (không đổi mật khẩu DB, không ghi đè cấu hình SSL của certbot).
#   scp server/setup-server.sh root@IP:/root/
#   ssh root@IP 'DOMAIN=os.example.com EMAIL=it@example.com bash /root/setup-server.sh'
#
# Biến:
#   DOMAIN   (bắt buộc)  tên miền của Ogs OS — DNS bản ghi A phải trỏ về IP server trước khi xin SSL
#   EMAIL    (tuỳ chọn)  email Let's Encrypt. Trống → bỏ qua SSL, chạy lại script sau khi DNS trỏ đúng
#   SWAP_GB  (mặc định 4) tạo swap nếu máy chưa có
#   SSL_NO_EMAIL=1       xin SSL không kèm email (không nhận thư báo hết hạn; certbot vẫn tự gia hạn)
#   SKIP_UFW=1           không bật tường lửa ufw
#
# Sau khi xong (trên máy mình, trong repo ogs-os):
#   1. OGS_SERVER=root@IP DOMAIN=... bash server/make-env.sh   → tạo .env.production (secret mới)
#   2. OGS_SERVER=root@IP bash deploy-prod.sh                  → tạo bảng + build + chạy app
#   3. OGS_SERVER=root@IP bash bootstrap-prod.sh               → tạo admin + quyền + quy trình agent mẫu
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

DOMAIN="${DOMAIN:?Thiếu DOMAIN, vd DOMAIN=os.example.com}"
EMAIL="${EMAIL:-}"
SWAP_GB="${SWAP_GB:-4}"
APP_DIR="/var/www/ogs-os"
APP_PORT=3000
DB_NAME="ogs_os"
DB_USER="ogs_os"
NODE_MAJOR=22
CRED_FILE="/root/ogs-os-db.env"
BACKUP_DIR="/var/backups/ogs-os"
BACKUP_KEEP_DAYS=14

step() { echo; echo "── $* ──"; }
pg() { runuser -u postgres -- psql -v ON_ERROR_STOP=1 -qtA "$@"; }

[ "$(id -u)" = 0 ] || { echo "❌ Phải chạy bằng root"; exit 1; }
. /etc/os-release
case "$ID" in ubuntu|debian) ;; *) echo "❌ Chỉ hỗ trợ Ubuntu / Debian (máy này: $ID)"; exit 1 ;; esac
case "$DOMAIN" in *[!a-zA-Z0-9.-]*) echo "❌ DOMAIN không hợp lệ: $DOMAIN"; exit 1 ;; esac
export DEBIAN_FRONTEND=noninteractive

step "1/9 Cài gói hệ thống"
apt-get update -y
apt-get install -y curl ca-certificates gnupg openssl git rsync ufw cron \
  nginx certbot python3-certbot-nginx postgresql redis-server
# Postgres ≥ 16 trên Ubuntu mới đã gộp contrib (unaccent) vào gói chính — chỉ cài gói contrib riêng khi kho còn có.
if [ -n "$(apt-cache policy postgresql-contrib 2>/dev/null | awk '/Candidate/ && $2 != "(none)" {print $2}')" ]; then
  apt-get install -y postgresql-contrib
fi

step "2/9 Swap ${SWAP_GB} GB (nếu chưa có)"
if swapon --show | grep -q .; then
  echo "Đã có swap — giữ nguyên"
else
  fallocate -l "${SWAP_GB}G" /swapfile
  chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/99-ogs-os.conf
sysctl -q -p /etc/sysctl.d/99-ogs-os.conf

step "3/9 Node ${NODE_MAJOR} + pm2"
if ! node -v 2>/dev/null | grep -q "^v${NODE_MAJOR}\."; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
  apt-get install -y nodejs
fi
command -v pm2 >/dev/null || npm install -g pm2
pm2 startup systemd -u root --hp /root >/dev/null
pm2 describe pm2-logrotate >/dev/null 2>&1 || pm2 install pm2-logrotate >/dev/null
pm2 set pm2-logrotate:max_size 20M >/dev/null
pm2 set pm2-logrotate:retain 14 >/dev/null
echo "node $(node -v), pm2 $(pm2 -v)"

step "4/9 Redis (chỉ localhost)"
grep -qE '^bind 127\.0\.0\.1' /etc/redis/redis.conf || echo 'bind 127.0.0.1 -::1' >> /etc/redis/redis.conf
systemctl enable --now redis-server >/dev/null
systemctl restart redis-server
redis-cli ping

step "5/9 Postgres (chỉ localhost) + DB ${DB_NAME}"
systemctl enable --now postgresql >/dev/null
pg -c "ALTER SYSTEM SET listen_addresses = 'localhost'"
# Bộ nhớ theo RAM máy: shared_buffers ≈ RAM/8 (tối đa 1 GB), effective_cache_size ≈ RAM/2.
RAM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
SB=$(( RAM_MB / 8 )); [ "$SB" -gt 1024 ] && SB=1024
pg -c "ALTER SYSTEM SET shared_buffers = '${SB}MB'"
pg -c "ALTER SYSTEM SET effective_cache_size = '$(( RAM_MB / 2 ))MB'"
systemctl restart postgresql

if [ "$(pg -c "SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}'")" = "1" ] && [ -f "$CRED_FILE" ]; then
  echo "User DB ${DB_USER} đã có — giữ mật khẩu cũ ($CRED_FILE)"
else
  DB_PASS="$(openssl rand -hex 24)"
  # Mật khẩu đi qua stdin (không lộ trên danh sách tiến trình).
  if [ "$(pg -c "SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}'")" = "1" ]; then
    echo "ALTER ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASS}';" | pg
    echo "⚠️  User DB có sẵn nhưng thiếu $CRED_FILE → đã đặt mật khẩu mới"
  else
    echo "CREATE ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASS}';" | pg
  fi
  umask 077
  printf 'DATABASE_URL="postgresql://%s:%s@127.0.0.1:5432/%s?connection_limit=10"\n' "$DB_USER" "$DB_PASS" "$DB_NAME" > "$CRED_FILE"
  umask 022
fi
if [ "$(pg -c "SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}'")" != "1" ]; then
  pg -c "CREATE DATABASE ${DB_NAME} OWNER ${DB_USER} ENCODING 'UTF8' TEMPLATE template0"
fi
pg -d "$DB_NAME" -c "CREATE EXTENSION IF NOT EXISTS unaccent"
pg -d "$DB_NAME" -c "GRANT ALL ON SCHEMA public TO ${DB_USER}"
echo "Postgres $(pg -c 'SHOW server_version'), DB ${DB_NAME} sẵn sàng"

step "6/9 Thư mục app"
mkdir -p "$APP_DIR/logs"

step "7/9 nginx + SSL cho ${DOMAIN}"
SITE="/etc/nginx/sites-available/ogs-os"
if [ -f "$SITE" ] && grep -q 'managed by Certbot' "$SITE" && grep -qE "server_name ${DOMAIN//./\\.};" "$SITE"; then
  echo "Đã có cấu hình SSL của certbot cho ${DOMAIN} — giữ nguyên $SITE"
else
  [ -f "$SITE" ] && cp "$SITE" "$SITE.bak-$(date +%Y%m%d%H%M%S)" && echo "Đổi tên miền → dựng lại $SITE (bản cũ: $SITE.bak-*)"
  cat > "$SITE" <<NGINX
# Ogs OS — ${DOMAIN} → Next standalone 127.0.0.1:${APP_PORT}. Sinh bởi server/setup-server.sh.
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN};

    client_max_body_size 50M;

    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    # SSE realtime (chat + thông báo): KHÔNG buffer + giữ kết nối lâu, nếu không realtime sẽ đứng.
    location ~ ^/api/(chat|notifications)/sse {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host              \$host;
        proxy_set_header X-Real-IP         \$remote_addr;
        proxy_set_header X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Connection        "";
        proxy_buffering    off;
        proxy_cache        off;
        proxy_read_timeout 3600s;
        chunked_transfer_encoding on;
    }

    location /_next/static/ {
        proxy_pass http://127.0.0.1:${APP_PORT};
        expires 365d;
        add_header Cache-Control "public, immutable";
    }

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host              \$host;
        proxy_set_header X-Real-IP         \$remote_addr;
        proxy_set_header X-Forwarded-For   \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 90s;
    }
}
NGINX
fi
ln -sf "$SITE" /etc/nginx/sites-enabled/ogs-os
rm -f /etc/nginx/sites-enabled/default
# Server mặc định: tên miền KHÁC ${DOMAIN} trỏ về IP này (tên cũ, gõ IP…) → đóng kết nối (80) / từ chối bắt tay SSL (443).
# Không có khối này nginx dùng khối 443 của ${DOMAIN} cho MỌI tên miền → tên cũ vẫn vào được app (chỉ cảnh báo chứng chỉ).
cat > /etc/nginx/sites-available/00-default-deny <<'NGINX'
# Sinh bởi server/setup-server.sh — chỉ phục vụ đúng tên miền của Ogs OS.
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    return 444;
}
server {
    listen 443 ssl default_server;
    listen [::]:443 ssl default_server;
    server_name _;
    ssl_reject_handshake on;
}
NGINX
ln -sf /etc/nginx/sites-available/00-default-deny /etc/nginx/sites-enabled/00-default-deny

nginx -t
systemctl enable --now nginx >/dev/null
systemctl reload nginx

if [ -n "$EMAIL" ] || [ "${SSL_NO_EMAIL:-0}" = "1" ]; then
  if [ -n "$EMAIL" ]; then ACCOUNT=(-m "$EMAIL"); else ACCOUNT=(--register-unsafely-without-email); fi
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos "${ACCOUNT[@]}" --redirect \
    || echo "⚠️  Xin SSL lỗi — kiểm DNS của ${DOMAIN} đã trỏ về server chưa, rồi chạy lại script"
else
  echo "⏭️  Bỏ qua SSL (chưa có EMAIL) — chạy lại với EMAIL=... (hoặc SSL_NO_EMAIL=1) khi DNS đã trỏ về server"
fi

step "8/9 Tường lửa"
if [ "${SKIP_UFW:-0}" = "1" ]; then
  echo "⏭️  SKIP_UFW=1 — bỏ qua"
else
  SSH_PORT="$( (sshd -T 2>/dev/null || true) | awk '/^port / && !p {p=$2} END {print p}')"   # awk đọc hết (không exit sớm → không SIGPIPE với pipefail)
  ufw allow "${SSH_PORT:-22}/tcp" >/dev/null   # mở cổng SSH TRƯỚC khi bật, tránh tự khoá mình ngoài
  ufw allow 'Nginx Full' >/dev/null
  ufw --force enable >/dev/null
  ufw status
fi

step "9/9 Backup DB mỗi ngày"
cat > /usr/local/bin/ogs-os-backup.sh <<'BACKUP'
#!/usr/bin/env bash
# Backup DB Ogs OS (pg_dump -Fc) — giữ 14 ngày trên máy. Đẩy ra ngoài máy nếu có /etc/ogs-os-backup.conf:
#   BACKUP_REMOTE="r2:ogs-os-backup/db"   (remote rclone đã cấu hình bằng `rclone config`)
# Khôi phục: runuser -u postgres -- pg_restore -d ogs_os --clean --if-exists <file.dump>
set -euo pipefail
umask 077   # file dump chứa toàn bộ dữ liệu → chỉ root đọc được
DIR=/var/backups/ogs-os
install -d -m 700 -o root -g root "$DIR"
f="$DIR/ogs_os-$(date -u +%Y-%m-%dT%H-%M-%S).dump"
runuser -u postgres -- pg_dump -Fc ogs_os > "$f.tmp"
mv "$f.tmp" "$f"
find "$DIR" -name 'ogs_os-*.dump' -mtime +14 -delete
[ -f /etc/ogs-os-backup.conf ] && . /etc/ogs-os-backup.conf
if [ -n "${BACKUP_REMOTE:-}" ] && command -v rclone >/dev/null; then
  rclone copy "$f" "$BACKUP_REMOTE"
fi
echo "$(date -u +%FT%TZ) ok $f ($(du -h "$f" | cut -f1))"
BACKUP
chmod 755 /usr/local/bin/ogs-os-backup.sh
install -d -m 700 -o root -g root "$BACKUP_DIR"
chmod 600 "$BACKUP_DIR"/*.dump 2>/dev/null || true
# 19:30 UTC = 02:30 giờ Việt Nam.
echo '30 19 * * * root /usr/local/bin/ogs-os-backup.sh >> /var/log/ogs-os-backup.log 2>&1' > /etc/cron.d/ogs-os-backup
chmod 644 /etc/cron.d/ogs-os-backup
/usr/local/bin/ogs-os-backup.sh

echo
echo "✅ Server sẵn sàng cho Ogs OS (${DOMAIN})"
echo "   DB:     ${DB_NAME} (chỉ localhost) — chuỗi kết nối trong ${CRED_FILE} (chmod 600)"
echo "   App:    ${APP_DIR} — chưa có code, chạy deploy-prod.sh từ máy mình"
echo "   Backup: ${BACKUP_DIR}, 02:30 mỗi ngày (giờ VN), giữ ${BACKUP_KEEP_DAYS} ngày"
echo "   ⚠️  Backup mới chỉ nằm trên máy này — cấu hình rclone + /etc/ogs-os-backup.conf để đẩy ra ngoài"
