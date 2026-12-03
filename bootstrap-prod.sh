#!/bin/bash
# ── Bootstrap DỮ LIỆU go-live cho PRODUCTION (chạy 1 lần, sau deploy-prod.sh) ──
# Tạo: 1 admin + RBAC (permissions + role) + 4 quy trình agent mẫu.
#   OGS_SERVER=root@IP bash bootstrap-prod.sh
# KHÔNG có sample data (goal/kpi/product/space/chat), KHÔNG wipe gì → an toàn chạy lại.
set -e

ENV_FILE=".env.production"
SERVER="${OGS_SERVER:?Thiếu OGS_SERVER, vd OGS_SERVER=root@1.2.3.4}"
[ -f "$ENV_FILE" ] || { echo "❌ Thiếu $ENV_FILE"; exit 1; }
. server/db-tunnel.sh

# Đọc DATABASE_URL literal (không 'source' để tránh shell expand ký tự $ trong password)
DB_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -1 | sed -E 's/^DATABASE_URL=//; s/^"(.*)"$/\1/')"
[ -n "$DB_URL" ] || { echo "❌ Không đọc được DATABASE_URL trong $ENV_FILE"; exit 1; }

# Hàng rào: tuyệt đối không lỡ tay chạy vào DB dev
case "$DB_URL" in
  *ogs_os_dev*) echo "❌ DATABASE_URL đang trỏ DB dev — dừng (script này chỉ dành cho prod)."; exit 1;;
esac

open_db_tunnel "$SERVER" "$DB_URL"
DB_URL="$TUNNEL_DB_URL"
echo "🗄️  DB prod: $(printf '%s' "${DB_URL%%\?*}" | sed -E 's#//[^@]*@#//***@#')"
# Truyền sẵn qua biến ADMIN_USER / ADMIN_PASS (chạy không tương tác), không có thì hỏi.
[ -n "${ADMIN_USER:-}" ] || read -r -p "👤 Tên đăng nhập admin: " ADMIN_USER
[ -n "${ADMIN_PASS:-}" ] || { read -r -s -p "🔑 Mật khẩu admin (mạnh): " ADMIN_PASS; echo; }
[ -n "$ADMIN_USER" ] && [ -n "$ADMIN_PASS" ] || { echo "❌ Thiếu user/mật khẩu."; exit 1; }

echo "👤 1/3 Tạo admin (idempotent — giữ mật khẩu cũ nếu user đã có)..."
DATABASE_URL="$DB_URL" BOOTSTRAP_ADMIN_USERNAME="$ADMIN_USER" BOOTSTRAP_ADMIN_PASSWORD="$ADMIN_PASS" \
  npx tsx prisma/bootstrap-admin.ts

echo "🔐 2/3 Seed RBAC (permissions + role + gán role cho admin)..."
DATABASE_URL="$DB_URL" ALLOW_RBAC_ANY_DB=true \
  npx tsx prisma/bootstrap-rbac.ts

echo "🧩 3/3 Quy trình agent mẫu..."
run_bootstrap_sql "$SERVER"

echo "✅ Xong: prod có 1 admin ($ADMIN_USER) + RBAC + quy trình agent mẫu. DB sạch, không sample data."
echo "   → Đăng nhập, đổi mật khẩu, rồi tạo space / sản phẩm thật."
