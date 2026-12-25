#!/usr/bin/env bash
# OGS-263 — Kiểm sao lưu tự động DB Ogs OS trên máy chủ. CHỈ ĐỌC: không ghi, không xoá, không đổi gì trên máy.
# Chạy bằng root:  sudo bash kiem-sao-luu.sh 2>&1 | tee kiem-sao-luu-$(date +%F).txt
# Hướng dẫn đầy đủ: scripts/ops/kiem-sao-luu.md
#
# Không in nội dung /etc/ogs-os-backup.conf hay cấu hình rclone (có thể chứa khoá) — chỉ báo có hay không.
# Quyền vào DB: chạy psql bằng user hệ thống postgres (peer, không cần mật khẩu). Muốn dùng biến PG* thay vào: PG_RUN_AS="".
set -uo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/ogs-os}"
CRON_FILE="${CRON_FILE:-/etc/cron.d/ogs-os-backup}"
BACKUP_SCRIPT="${BACKUP_SCRIPT:-/usr/local/bin/ogs-os-backup.sh}"
BACKUP_LOG="${BACKUP_LOG:-/var/log/ogs-os-backup.log}"
BACKUP_CONF="${BACKUP_CONF:-/etc/ogs-os-backup.conf}"
SOURCE_DB="${SOURCE_DB:-ogs_os}"
PG_RUN_AS="${PG_RUN_AS-postgres}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-26}"   # lịch chạy mỗi 24 giờ + 2 giờ dư

[[ "$SOURCE_DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || { echo "SOURCE_DB không hợp lệ: $SOURCE_DB" >&2; exit 2; }

VN_TZ="Asia/Ho_Chi_Minh"
ok_count=0; warn_count=0; bad_count=0
ok()   { echo "  ✅ $*"; ok_count=$((ok_count + 1)); }
warn() { echo "  ⚠️  $*"; warn_count=$((warn_count + 1)); }
bad()  { echo "  ❌ $*"; bad_count=$((bad_count + 1)); }
info() { echo "  · $*"; }
step() { echo; echo "== $* =="; }
vn_time() { TZ="$VN_TZ" date -d "@$1" '+%d/%m/%Y %H:%M:%S (giờ VN)'; }

as_pg() {
  if [ -n "$PG_RUN_AS" ]; then runuser -u "$PG_RUN_AS" -- "$@"; else "$@"; fi
}
psql_ro() {   # psql chỉ đọc: phiên mặc định READ ONLY
  PGOPTIONS="-c default_transaction_read_only=on" as_pg psql -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2" 2>/dev/null
}

echo "Kiểm sao lưu DB Ogs OS — $(hostname) — $(TZ="$VN_TZ" date '+%d/%m/%Y %H:%M:%S') (giờ VN)"
if [ "$(id -u)" -ne 0 ]; then
  echo "⚠️  Đang chạy không phải root — nhiều mục sẽ không đọc được. Chạy lại bằng: sudo bash $0"
fi

step "1. Lịch chạy sao lưu (cron)"
has_schedule=0
if [ -f "$CRON_FILE" ]; then
  ok "Có file lịch $CRON_FILE:"
  grep -v '^[[:space:]]*#' "$CRON_FILE" | sed '/^[[:space:]]*$/d; s/^/      /'
  grep -v '^[[:space:]]*#' "$CRON_FILE" | grep -q 'ogs-os-backup' && has_schedule=1
else
  bad "Không có file lịch $CRON_FILE"
fi
other_cron="$( { crontab -l -u root 2>/dev/null; cat /etc/crontab 2>/dev/null; } | grep -v '^[[:space:]]*#' | grep -Ei 'pg_dump|backup' )"
if [ -n "$other_cron" ]; then
  info "Dòng sao lưu khác trong crontab root / /etc/crontab:"
  printf '%s\n' "$other_cron" | sed 's/^/      /'
  has_schedule=1
else
  info "crontab root và /etc/crontab: không có dòng sao lưu nào khác"
fi
if command -v systemctl >/dev/null; then
  cron_state="$(systemctl is-active cron 2>/dev/null || systemctl is-active crond 2>/dev/null || true)"
  if [ "$cron_state" = "active" ]; then ok "Dịch vụ cron đang chạy"; else bad "Dịch vụ cron không chạy (trạng thái: ${cron_state:-không rõ}) — lịch sẽ không tự chạy"; fi
  timers="$(systemctl list-timers --all --no-pager 2>/dev/null | grep -Ei 'backup|pg_dump' || true)"
  [ -n "$timers" ] && { info "Timer systemd liên quan sao lưu:"; printf '%s\n' "$timers" | sed 's/^/      /'; }
fi
if command -v journalctl >/dev/null; then
  runs="$(journalctl --since '-3 days' --no-pager -q 2>/dev/null | grep -E 'CRON.*ogs-os-backup' | tail -n 5)"
  if [ -n "$runs" ]; then info "Cron đã gọi sao lưu (3 ngày gần nhất, tối đa 5 dòng):"; printf '%s\n' "$runs" | sed 's/^/      /'; fi
fi

step "2. Script sao lưu"
if [ -x "$BACKUP_SCRIPT" ]; then
  ok "Có $BACKUP_SCRIPT (sửa lần cuối $(vn_time "$(stat -c %Y "$BACKUP_SCRIPT")"))"
  info "Các dòng chính (không có khoá trong script này):"
  grep -nE 'pg_dump|-mtime|DIR=|rclone|BACKUP_REMOTE' "$BACKUP_SCRIPT" | grep -v '^[0-9]*:#' | sed 's/^/      /'
elif [ -f "$BACKUP_SCRIPT" ]; then
  bad "Có $BACKUP_SCRIPT nhưng không chạy được (thiếu quyền chạy)"
else
  bad "Không có $BACKUP_SCRIPT"
fi

step "3. Bản sao trong $BACKUP_DIR"
newest=""; newest_ts=0; newest_ok=0; count=0
if [ -d "$BACKUP_DIR" ]; then
  mapfile -t dumps < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.dump' -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-)
  count=${#dumps[@]}
  if [ "$count" -eq 0 ]; then
    bad "Thư mục có nhưng không có bản sao nào (*.dump)"
  else
    ok "Có $count bản sao. Danh sách (mới nhất trước):"
    for f in "${dumps[@]}"; do
      printf '      %s  %6s  %s\n' "$(TZ="$VN_TZ" date -d "@$(stat -c %Y "$f")" '+%d/%m/%Y %H:%M')" "$(du -h "$f" | cut -f1)" "$(basename "$f")"
    done
    newest="${dumps[0]}"; newest_ts="$(stat -c %Y "$newest")"
    age_h=$(( ($(date +%s) - newest_ts) / 3600 ))
    info "Bản mới nhất: $(basename "$newest") — tạo lúc $(vn_time "$newest_ts"), cách đây $age_h giờ, $(du -h "$newest" | cut -f1)"
    if [ "$age_h" -le "$MAX_AGE_HOURS" ]; then ok "Bản mới nhất còn mới (≤ $MAX_AGE_HOURS giờ)"; else bad "Bản mới nhất đã cũ hơn $MAX_AGE_HOURS giờ — sao lưu hằng ngày có thể đã ngừng"; fi
    if [ ! -s "$newest" ]; then
      bad "Bản mới nhất rỗng (0 byte)"
    elif command -v pg_restore >/dev/null && pg_restore -l < "$newest" >/dev/null 2>&1; then
      ok "Bản mới nhất đọc được (pg_restore -l, chỉ đọc mục lục)"
      newest_ok=1
    else
      bad "Bản mới nhất không đọc được bằng pg_restore — có thể hỏng"
    fi
    oldest_ts="$(stat -c %Y "${dumps[$((count - 1))]}")"
    info "Bản cũ nhất: $(vn_time "$oldest_ts") — giữ được $(( ($(date +%s) - oldest_ts) / 86400 )) ngày"
    days="$(for f in "${dumps[@]}"; do TZ="$VN_TZ" date -d "@$(stat -c %Y "$f")" +%F; done | sort -u | wc -l)"
    info "Số ngày khác nhau có bản sao: $days"
    tmp_left="$(find "$BACKUP_DIR" -maxdepth 1 -name '*.tmp' 2>/dev/null | wc -l)"
    [ "$tmp_left" -gt 0 ] && warn "Có $tmp_left file .tmp sót lại — một lần sao lưu từng bị ngắt giữa chừng"
  fi
  perm="$(stat -c '%a %U' "$BACKUP_DIR")"
  if [ "$perm" = "700 root" ]; then ok "Quyền thư mục: $perm (chỉ root đọc)"; else warn "Quyền thư mục: $perm — nên là 700 root vì bản sao chứa toàn bộ dữ liệu"; fi
else
  bad "Không có thư mục $BACKUP_DIR"
fi

step "4. Dung lượng"
if [ -d "$BACKUP_DIR" ]; then info "Tổng dung lượng bản sao: $(du -sh "$BACKUP_DIR" 2>/dev/null | cut -f1)"; fi
df_target="$BACKUP_DIR"; [ -d "$df_target" ] || df_target=/var
df -h "$df_target" | sed 's/^/      /'
use_pct="$(df -P "$df_target" | awk 'NR==2 {gsub("%","",$5); print $5}')"
if [ -n "$use_pct" ] && [ "$use_pct" -ge 90 ]; then bad "Ổ đĩa đã dùng ${use_pct}% — sắp hết chỗ cho bản sao"
elif [ -n "$use_pct" ] && [ "$use_pct" -ge 80 ]; then warn "Ổ đĩa đã dùng ${use_pct}%"
else ok "Ổ đĩa còn chỗ (đã dùng ${use_pct:-?}%)"; fi
db_size="$(psql_ro postgres "SELECT pg_size_pretty(pg_database_size('$SOURCE_DB'))")"
if [ -n "$db_size" ]; then info "Dung lượng DB $SOURCE_DB đang chạy: $db_size (khôi phục thử cần chỗ trống cỡ này)"
else warn "Không đọc được dung lượng DB $SOURCE_DB (psql không vào được hoặc DB không tên $SOURCE_DB)"; fi

step "5. Log sao lưu $BACKUP_LOG (20 dòng cuối)"
if [ -f "$BACKUP_LOG" ]; then
  info "Dung lượng log: $(du -h "$BACKUP_LOG" | cut -f1)"
  tail -n 20 "$BACKUP_LOG" | sed 's/^/      /'
  last_line="$(tail -n 1 "$BACKUP_LOG")"
  if printf '%s' "$last_line" | grep -q ' ok '; then ok "Dòng cuối của log là lần sao lưu thành công"; else warn "Dòng cuối của log không phải 'ok' — xem các dòng trên"; fi
else
  warn "Không có file log $BACKUP_LOG (cron chưa chạy lần nào, hoặc log ghi chỗ khác)"
fi

step "6. Bản sao ngoài máy chủ"
has_remote=0
if command -v rclone >/dev/null; then
  ok "Có rclone: $(command -v rclone) ($(rclone version 2>/dev/null | head -n 1))"
  case "$(command -v rclone)" in /usr/bin/*|/bin/*) ;; *) warn "rclone không nằm trong /usr/bin hoặc /bin — cron (PATH=/usr/bin:/bin) có thể không thấy";; esac
  n_remote="$(rclone listremotes 2>/dev/null | wc -l)"
  info "Số remote rclone đã cấu hình cho root: $n_remote (không in tên / khoá)"
else
  info "Chưa cài rclone"
fi
if [ -f "$BACKUP_CONF" ]; then
  ok "Có $BACKUP_CONF (không in nội dung)"
  if grep -qE '^[[:space:]]*(export[[:space:]]+)?BACKUP_REMOTE=["'"'"']?[^"'"'"'[:space:]]' "$BACKUP_CONF"; then
    info "File có khai BACKUP_REMOTE (có giá trị)"
    command -v rclone >/dev/null && has_remote=1
  else
    warn "File không khai BACKUP_REMOTE — sẽ không đẩy bản sao ra ngoài"
  fi
else
  info "Không có $BACKUP_CONF"
fi
if [ "$has_remote" -eq 1 ]; then ok "Đã cấu hình đẩy bản sao ra ngoài máy chủ (xem log mục 5 có lỗi rclone không)"
else warn "Bản sao CHỈ nằm trên máy chủ này — máy chủ hỏng / mất là mất cả bản sao"; fi

step "KẾT LUẬN"
if [ "$has_schedule" -eq 1 ] && [ "$newest_ok" -eq 1 ] && [ $(( ($(date +%s) - newest_ts) / 3600 )) -le "$MAX_AGE_HOURS" ]; then
  if [ "$has_remote" -eq 1 ]; then
    echo "  ✅ CÓ sao lưu tự động hằng ngày, bản mới nhất $(vn_time "$newest_ts"), có đẩy ra ngoài máy chủ."
  else
    echo "  🟡 CÓ sao lưu tự động hằng ngày (bản mới nhất $(vn_time "$newest_ts")), nhưng CHƯA ĐỦ: bản sao chỉ nằm trên máy chủ này."
  fi
else
  echo "  ❌ CHƯA CÓ sao lưu tự động chạy đều — xem các dòng ❌ ở trên."
fi
echo "  Tổng: $ok_count mục ổn, $warn_count cảnh báo, $bad_count lỗi."
echo "  Gửi toàn bộ nội dung trên cho Anna. Bước tiếp: chạy khoi-phuc-thu.sh để thử khôi phục."
