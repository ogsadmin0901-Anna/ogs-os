#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Ogs OS — cài phần nhận bản phát hành (GitHub Actions .github/workflows/release.yml / deploy-prod.sh) trên server.
# Chạy bằng root, chạy lại an toàn.
#   scp server/setup-cicd.sh server/ogs-os-release.sh root@IP:/root/
#   ssh root@IP 'bash /root/setup-cicd.sh /root/ogs-os-release.sh "ssh-ed25519 AAAA… github-actions-ogs-os"'
#   (bỏ trống public key = giữ khoá đang có của ogsdeploy)
#
# Tạo / đảm bảo:
#   - user ogsapp (không đăng nhập) — CHẠY APP (pm2 riêng + service pm2-ogsapp). Lần đầu: chuyển app từ pm2 của root sang ogsapp.
#     Thư mục app /var/www/ogs-os thuộc root (ogsapp chỉ ghi .next/cache); env ở /etc/ogs-os/env.production (root:ogsapp 0640).
#   - user ogsdeploy — chỉ đăng nhập bằng khoá của GitHub Actions (restrict), ghi vào /var/www/ogs-os-stage
#   - /usr/local/sbin/ogs-os-release (root 0755) + sudoers: ogsdeploy CHỈ được sudo đúng lệnh này
#   - /opt/ogs-os-tools (root) — Prisma CLI cố định theo phiên bản; /var/lib/ogs-os (root 0700) — ảnh chụp bản phát hành
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

RELEASE_SRC="${1:?Thiếu đường dẫn ogs-os-release.sh}"
PUBKEY="${2:-}"
DEPLOY_USER=ogsdeploy
APP_USER=ogsapp
APP=ogs-os
STAGE=/var/www/ogs-os-stage
LIVE=/var/www/ogs-os

[ "$(id -u)" = 0 ] || { echo "❌ Phải chạy bằng root"; exit 1; }
bash -n "$RELEASE_SRC"
cd /

# ── user chạy app ────────────────────────────────────────────────────────────
id -u "$APP_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" --shell /usr/sbin/nologin "$APP_USER" >/dev/null
passwd -l "$APP_USER" >/dev/null 2>&1 || true
chmod 0750 "/home/$APP_USER"
app_pm2() { ( cd "$LIVE" && runuser -u "$APP_USER" -- env HOME="/home/$APP_USER" PM2_HOME="/home/$APP_USER/.pm2" pm2 "$@" ); }

# Thư mục app thuộc ROOT (ogsapp chỉ đọc); ogsapp chỉ ghi .next/cache. Env ra /etc/ogs-os (root:ogsapp 0640) — ngoài thư mục app.
ENV_DIR=/etc/ogs-os
ENV_FILE=$ENV_DIR/env.production
install -d -o root -g root -m 0755 "$ENV_DIR"
if [ ! -f "$ENV_FILE" ] && [ -f "$LIVE/.env.production" ] && [ ! -L "$LIVE/.env.production" ]; then
  install -o root -g "$APP_USER" -m 0640 "$LIVE/.env.production" "$ENV_FILE"
  echo "Đã chuyển env sang $ENV_FILE"
fi
if [ -f "$ENV_FILE" ]; then
  [ ! -L "$ENV_FILE" ] || { echo "❌ $ENV_FILE là symlink"; exit 1; }
  chown root:"$APP_USER" "$ENV_FILE" && chmod 0640 "$ENV_FILE"
else
  echo "⚠️  Chưa có $ENV_FILE — đẩy lên bằng: OGS_SERVER=root@IP bash server/push-env.sh (sau lần phát hành đầu)"
fi
rm -f "$LIVE/.env.production"
install -d -o root -g root -m 0755 "$LIVE"
chown -R -h root:root "$LIVE"
install -d -o "$APP_USER" -g "$APP_USER" -m 0755 "$LIVE/.next/cache"

if [ -f "$LIVE/server.js" ] && [ -f "$ENV_FILE" ]; then
  if pm2 describe "$APP" >/dev/null 2>&1; then
    echo "Chuyển app từ pm2 của root sang $APP_USER…"
    pm2 delete "$APP" >/dev/null && pm2 save --force >/dev/null
  fi
  if ! app_pm2 describe "$APP" >/dev/null 2>&1; then
    app_pm2 start server.js --name "$APP" --node-args="--env-file=$ENV_FILE" --log-date-format 'YYYY-MM-DD HH:mm:ss' --time >/dev/null
  fi
  app_pm2 save >/dev/null
  env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$APP_USER" --hp "/home/$APP_USER" >/dev/null
  app_pm2 describe pm2-logrotate >/dev/null 2>&1 || app_pm2 install pm2-logrotate >/dev/null 2>&1 || echo "⚠️  chưa cài được pm2-logrotate cho $APP_USER"
  for i in $(seq 1 30); do curl -fsS -o /dev/null --max-time 5 http://127.0.0.1:3000/login && break; sleep 2; done
  curl -fsS -o /dev/null --max-time 5 http://127.0.0.1:3000/login && echo "App chạy bằng $APP_USER: OK" || { echo "❌ App không lên sau khi chuyển sang $APP_USER"; exit 1; }
else
  echo "⏭️  Chưa có bản build / env — bỏ qua khởi động app (lần phát hành đầu sẽ khởi động bằng $APP_USER)"
fi

# ── user nhận bản phát hành ──────────────────────────────────────────────────
id -u "$DEPLOY_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$DEPLOY_USER" >/dev/null
passwd -l "$DEPLOY_USER" >/dev/null 2>&1 || true
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0700 "/home/$DEPLOY_USER/.ssh"
if [ -n "$PUBKEY" ]; then
  [[ "$PUBKEY" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ .*)?$ ]] || { echo "❌ Public key phải là ssh-ed25519"; exit 1; }
  printf 'restrict %s\n' "$PUBKEY" > "/home/$DEPLOY_USER/.ssh/authorized_keys"
fi
[ -f "/home/$DEPLOY_USER/.ssh/authorized_keys" ] || { echo "❌ ogsdeploy chưa có khoá — truyền public key"; exit 1; }
chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"
chmod 0600 "/home/$DEPLOY_USER/.ssh/authorized_keys"
install -d -o "$DEPLOY_USER" -g "$DEPLOY_USER" -m 0755 "$STAGE"

# ── lệnh phát hành + sudoers + thư mục của root ──────────────────────────────
install -d -o root -g root -m 0755 /opt/ogs-os-tools
install -d -o root -g root -m 0700 /var/lib/ogs-os
install -o root -g root -m 0755 "$RELEASE_SRC" /usr/local/sbin/ogs-os-release
SUDOERS=/etc/sudoers.d/ogs-os-release
TMP="$(mktemp)"
echo "$DEPLOY_USER ALL=(root) NOPASSWD: /usr/local/sbin/ogs-os-release" > "$TMP"
visudo -cf "$TMP" >/dev/null
install -o root -g root -m 0440 "$TMP" "$SUDOERS"
rm -f "$TMP"

echo "✅ CI/CD sẵn sàng: app chạy bằng $APP_USER, $DEPLOY_USER chỉ sudo được /usr/local/sbin/ogs-os-release"
