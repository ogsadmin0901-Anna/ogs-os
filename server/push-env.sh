#!/usr/bin/env bash
# Ogs OS — đẩy .env.production (máy mình) lên server rồi khởi động lại app. Dùng khi chỉ đổi biến môi trường (không đổi code).
#   OGS_SERVER=root@IP bash server/push-env.sh
# Trên server env nằm ở /etc/ogs-os/env.production (root:ogsapp 0640); app chạy bằng user ogsapp (pm2 riêng).
set -euo pipefail
cd "$(dirname "$0")/.."

SERVER="${OGS_SERVER:?Thiếu OGS_SERVER, vd OGS_SERVER=root@1.2.3.4}"
[ -f .env.production ] || { echo "❌ Thiếu .env.production"; exit 1; }
grep -qE '^DATABASE_URL=.+' .env.production || { echo "❌ .env.production thiếu DATABASE_URL"; exit 1; }

scp -q .env.production "$SERVER:/etc/ogs-os/env.production.new"
ssh "$SERVER" 'set -e
  install -o root -g ogsapp -m 0640 /etc/ogs-os/env.production.new /etc/ogs-os/env.production
  rm -f /etc/ogs-os/env.production.new
  cd /var/www/ogs-os && runuser -u ogsapp -- env HOME=/home/ogsapp PM2_HOME=/home/ogsapp/.pm2 pm2 restart ogs-os --update-env >/dev/null
  for i in $(seq 1 30); do curl -fsS -o /dev/null --max-time 5 http://127.0.0.1:3000/login && { echo "✅ Đã đẩy env + khởi động lại, app chạy"; exit 0; }; sleep 2; done
  echo "❌ App không lên sau khi đổi env — xem: sudo -u ogsapp pm2 logs ogs-os"; exit 1'
