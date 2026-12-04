#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Ogs OS — cài phần nhận bản phát hành từ GitHub Actions (.github/workflows/release.yml) trên server. Chạy bằng root, chạy lại an toàn.
#   scp server/setup-cicd.sh server/ogs-os-release.sh root@IP:/root/
#   ssh root@IP 'bash /root/setup-cicd.sh /root/ogs-os-release.sh "ssh-ed25519 AAAA… github-actions-ogs-os"'
#
# Tạo:
#   - user ogsdeploy (không mật khẩu) — chỉ đăng nhập bằng khoá của GitHub Actions, khoá bị "restrict" (không pty / chuyển cổng / agent)
#   - /var/www/ogs-os-stage (chủ ogsdeploy) — GitHub Actions rsync bản build vào đây
#   - /usr/local/sbin/ogs-os-release (root 0755) + sudoers: ogsdeploy CHỈ được sudo đúng lệnh này
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

RELEASE_SRC="${1:?Thiếu đường dẫn ogs-os-release.sh}"
PUBKEY="${2:?Thiếu public key của GitHub Actions}"
USER_NAME=ogsdeploy
STAGE=/var/www/ogs-os-stage

[ "$(id -u)" = 0 ] || { echo "❌ Phải chạy bằng root"; exit 1; }
[[ "$PUBKEY" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ .*)?$ ]] || { echo "❌ Public key phải là ssh-ed25519"; exit 1; }
bash -n "$RELEASE_SRC"

id -u "$USER_NAME" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$USER_NAME" >/dev/null
passwd -l "$USER_NAME" >/dev/null 2>&1 || true
install -d -o "$USER_NAME" -g "$USER_NAME" -m 0700 "/home/$USER_NAME/.ssh"
printf 'restrict %s\n' "$PUBKEY" > "/home/$USER_NAME/.ssh/authorized_keys"
chown "$USER_NAME:$USER_NAME" "/home/$USER_NAME/.ssh/authorized_keys"
chmod 0600 "/home/$USER_NAME/.ssh/authorized_keys"

install -d -o "$USER_NAME" -g "$USER_NAME" -m 0755 "$STAGE"
install -o root -g root -m 0755 "$RELEASE_SRC" /usr/local/sbin/ogs-os-release

SUDOERS=/etc/sudoers.d/ogs-os-release
TMP="$(mktemp)"
echo "$USER_NAME ALL=(root) NOPASSWD: /usr/local/sbin/ogs-os-release" > "$TMP"
visudo -cf "$TMP" >/dev/null
install -o root -g root -m 0440 "$TMP" "$SUDOERS"
rm -f "$TMP"

echo "✅ CI/CD sẵn sàng: user $USER_NAME, thư mục chờ $STAGE, lệnh /usr/local/sbin/ogs-os-release"
