#!/usr/bin/env bash
# OGS-263 — Khôi phục thử 1 bản sao DB Ogs OS vào DB THỬ riêng (mặc định ogs_restore_test), so số dòng với DB thật, rồi xoá DB thử.
# KHÔNG đụng DB thật: chỉ đọc (đếm dòng) trong phiên READ ONLY. Từ chối nếu DB đích là ogs_os.
#
# Chạy bằng root:
#   sudo bash khoi-phuc-thu.sh 2>&1 | tee khoi-phuc-thu-$(date +%F).txt            # bản sao mới nhất
#   sudo bash khoi-phuc-thu.sh /var/backups/ogs-os/ogs_os-2026-12-24T19-30-01.dump  # bản chỉ định
# Tuỳ chọn (biến môi trường): TARGET_DB (mặc định ogs_restore_test), KEEP_TEST_DB=1 (giữ DB thử để xem tay),
#   BACKUP_DIR (mặc định /var/backups/ogs-os), SOURCE_DB (DB thật để so, mặc định ogs_os).
# Quyền vào DB: chạy psql / pg_restore bằng user hệ thống postgres (peer, không cần mật khẩu). Dùng biến PG* thay vào: PG_RUN_AS="".
# Hướng dẫn đầy đủ: scripts/ops/kiem-sao-luu.md
set -euo pipefail

TARGET_DB="${TARGET_DB:-ogs_restore_test}"
SOURCE_DB="${SOURCE_DB:-ogs_os}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/ogs-os}"
PG_RUN_AS="${PG_RUN_AS-postgres}"
KEEP_TEST_DB="${KEEP_TEST_DB:-0}"
SPACE_FACTOR_PCT="${SPACE_FACTOR_PCT:-130}"   # cần chỗ trống ≥ 130% dung lượng DB thật (dư cho index + WAL)
# Bảng chính để so: tài khoản, space, việc, bình luận, chat, khách, hoá đơn, chấm công, lịch.
TABLES=(user space work_item comment chat_message crm_customer fin_invoice attendance_logs time_block)

VN_TZ="Asia/Ho_Chi_Minh"
die()  { echo "❌ DỪNG: $*" >&2; exit 1; }
step() { echo; echo "== $* =="; }
vn_time() { TZ="$VN_TZ" date -d "@$1" '+%d/%m/%Y %H:%M:%S (giờ VN)'; }

# ---- 1. Chặn DB đích nguy hiểm — làm TRƯỚC mọi việc khác ----
lower_target="$(printf '%s' "$TARGET_DB" | tr '[:upper:]' '[:lower:]')"
lower_source="$(printf '%s' "$SOURCE_DB" | tr '[:upper:]' '[:lower:]')"
case "$lower_target" in
  ogs_os) die "Từ chối: DB đích là ogs_os (DB thật). Khôi phục thử chỉ vào DB riêng, vd ogs_restore_test" ;;
  postgres|template0|template1) die "Từ chối: DB đích '$TARGET_DB' là DB hệ thống của PostgreSQL" ;;
esac
[ "$lower_target" != "$lower_source" ] || die "Từ chối: DB đích trùng DB thật ($SOURCE_DB)"
[[ "$TARGET_DB" =~ ^[a-z_][a-z0-9_]*$ ]] || die "Tên DB thử '$TARGET_DB' không hợp lệ — chỉ dùng chữ thường, số, dấu _"
[[ "$SOURCE_DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "Tên DB thật '$SOURCE_DB' không hợp lệ"

as_pg() {
  if [ -n "$PG_RUN_AS" ]; then runuser -u "$PG_RUN_AS" -- "$@"; else "$@"; fi
}
psql_q()  { as_pg psql -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }
psql_ro() { PGOPTIONS="-c default_transaction_read_only=on" as_pg psql -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }

echo "Khôi phục thử DB Ogs OS — $(hostname) — $(TZ="$VN_TZ" date '+%d/%m/%Y %H:%M:%S') (giờ VN)"
echo "DB thử: $TARGET_DB · DB thật để so: $SOURCE_DB (chỉ đọc)"

# ---- 2. Chọn bản sao ----
step "1/5 Chọn bản sao"
if [ $# -ge 1 ]; then
  DUMP="$1"
  [ -f "$DUMP" ] || die "Không có file bản sao: $DUMP"
else
  [ -d "$BACKUP_DIR" ] || die "Không có thư mục bản sao $BACKUP_DIR — máy chủ chưa từng sao lưu. Chạy kiem-sao-luu.sh để xem"
  DUMP="$(find "$BACKUP_DIR" -maxdepth 1 -type f -name '*.dump' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n 1 | cut -d' ' -f2-)"
  [ -n "$DUMP" ] || die "Không có bản sao nào (*.dump) trong $BACKUP_DIR — chưa có gì để khôi phục. Chạy kiem-sao-luu.sh để xem"
fi
[ -r "$DUMP" ] || die "Không đọc được $DUMP — chạy bằng root (sudo)"
[ -s "$DUMP" ] || die "Bản sao $DUMP rỗng (0 byte) — bản sao hỏng"
DUMP_MTIME="$(stat -c %Y "$DUMP")"
# Tên do ogs-os-backup.sh đặt: ogs_os-YYYY-MM-DDTHH-MM-SS.dump (giờ UTC) → lấy giờ tạo từ tên, không có thì lấy giờ sửa file.
DUMP_TS="$DUMP_MTIME"
if [[ "$(basename "$DUMP")" =~ ([0-9]{4}-[0-9]{2}-[0-9]{2})T([0-9]{2})-([0-9]{2})-([0-9]{2}) ]]; then
  DUMP_TS="$(date -u -d "${BASH_REMATCH[1]} ${BASH_REMATCH[2]}:${BASH_REMATCH[3]}:${BASH_REMATCH[4]}" +%s 2>/dev/null || echo "$DUMP_MTIME")"
fi
DUMP_SIZE="$(du -h "$DUMP" | cut -f1)"
echo "  Bản sao: $DUMP"
echo "  Tạo lúc: $(vn_time "$DUMP_TS") · dung lượng $DUMP_SIZE"
# Bản sao chỉ root đọc được (700/600) → pg_restore (chạy bằng postgres) đọc qua đầu vào chuẩn do root mở.
pg_restore -l < "$DUMP" > /dev/null 2>&1 || die "pg_restore không đọc được mục lục của bản sao — file hỏng hoặc không phải dạng pg_dump -Fc"
echo "  ✅ Đọc được mục lục bản sao"

# ---- 3. Kiểm DB và chỗ trống ----
step "2/5 Kiểm PostgreSQL và chỗ trống ổ đĩa"
if [ -n "$PG_RUN_AS" ] && [ "$(id -u)" -ne 0 ]; then die "Cần chạy bằng root (sudo) để vào DB bằng user $PG_RUN_AS"; fi
psql_q postgres "SELECT 1" > /dev/null 2>&1 || die "Không vào được PostgreSQL (psql bằng ${PG_RUN_AS:-biến PG*}) — PostgreSQL có đang chạy không?"
exists="$(psql_q postgres "SELECT 1 FROM pg_database WHERE datname = '$TARGET_DB'")"
[ -z "$exists" ] || die "DB thử '$TARGET_DB' đã có sẵn (có thể do lần chạy trước bị ngắt). Script không tự xoá DB có sẵn. Kiểm rồi xoá tay: sudo -u postgres dropdb $TARGET_DB — hoặc chạy với TARGET_DB=tên_khác"
source_ok="$(psql_q postgres "SELECT 1 FROM pg_database WHERE datname = '$SOURCE_DB'")"
if [ -n "$source_ok" ]; then
  need_bytes="$(psql_q postgres "SELECT pg_database_size('$SOURCE_DB')")"
  echo "  DB thật $SOURCE_DB: $(psql_q postgres "SELECT pg_size_pretty(pg_database_size('$SOURCE_DB'))")"
else
  # Không có DB thật để so → ước theo bản sao (pg_dump -Fc nén, DB khôi phục thường lớn gấp vài lần).
  need_bytes=$(( $(stat -c %s "$DUMP") * 5 ))
  echo "  ⚠️  Không có DB $SOURCE_DB để so — ước chỗ cần = 5 × dung lượng bản sao"
fi
need_bytes=$(( need_bytes * SPACE_FACTOR_PCT / 100 ))
data_dir="$(psql_q postgres "SHOW data_directory" 2>/dev/null || true)"
[ -n "$data_dir" ] && [ -d "$data_dir" ] || data_dir=/var/lib/postgresql
[ -d "$data_dir" ] || data_dir=/
avail_bytes=$(( $(df -P -k "$data_dir" | awk 'NR==2 {print $4}') * 1024 ))
echo "  Chỗ trống ổ chứa dữ liệu PostgreSQL ($data_dir): $(numfmt --to=iec "$avail_bytes" 2>/dev/null || echo "$avail_bytes byte")"
echo "  Cần tối thiểu: $(numfmt --to=iec "$need_bytes" 2>/dev/null || echo "$need_bytes byte")"
[ "$avail_bytes" -ge "$need_bytes" ] || die "Không đủ chỗ trống để khôi phục thử — cần $(numfmt --to=iec "$need_bytes" 2>/dev/null || echo "$need_bytes byte"), còn $(numfmt --to=iec "$avail_bytes" 2>/dev/null || echo "$avail_bytes byte"). Dọn ổ đĩa hoặc khôi phục trên máy khác"
echo "  ✅ Đủ chỗ trống"

# ---- 4. Tạo DB thử + khôi phục ----
step "3/5 Tạo DB thử $TARGET_DB và khôi phục"
CREATED=0
cleanup() {
  local code=$?
  if [ "$CREATED" -eq 1 ]; then
    case "$(printf '%s' "$TARGET_DB" | tr '[:upper:]' '[:lower:]')" in ogs_os|"$lower_source") exit 99 ;; esac   # chặn lần 2, không bao giờ xoá DB thật
    if [ "$KEEP_TEST_DB" = "1" ]; then
      echo "  KEEP_TEST_DB=1 → giữ DB thử $TARGET_DB. Xem xong nhớ xoá: sudo -u postgres dropdb $TARGET_DB"
    else
      echo; echo "== Dọn: xoá DB thử $TARGET_DB =="
      if as_pg dropdb --if-exists "$TARGET_DB"; then echo "  ✅ Đã xoá DB thử"; else echo "  ⚠️  Xoá DB thử lỗi — xoá tay: sudo -u postgres dropdb $TARGET_DB"; fi
    fi
  fi
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
as_pg createdb "$TARGET_DB" || die "Không tạo được DB thử $TARGET_DB"
CREATED=1
echo "  ✅ Đã tạo DB thử"
t0="$(date +%s)"
restore_log="$(mktemp)"
# --no-owner --no-privileges: DB thử thuộc postgres, không cấp quyền cho user của app. --exit-on-error: lỗi đầu tiên là dừng.
if ! as_pg pg_restore --no-owner --no-privileges --exit-on-error -d "$TARGET_DB" < "$DUMP" 2> "$restore_log"; then
  echo "  Lỗi pg_restore (20 dòng cuối):" >&2
  tail -n 20 "$restore_log" | sed 's/^/      /' >&2
  rm -f "$restore_log"
  die "Khôi phục thử THẤT BẠI — bản sao $(basename "$DUMP") không khôi phục được"
fi
rm -f "$restore_log"
echo "  ✅ pg_restore xong trong $(( $(date +%s) - t0 )) giây"

# ---- 5. So số dòng ----
step "4/5 So số dòng các bảng chính (DB thử ↔ DB thật)"
n_tables_test="$(psql_q "$TARGET_DB" "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
[ "$n_tables_test" -gt 0 ] || die "DB thử không có bảng nào sau khi khôi phục — bản sao rỗng"
if [ -n "$source_ok" ]; then
  n_tables_src="$(psql_ro "$SOURCE_DB" "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")"
  echo "  Số bảng: DB thử $n_tables_test · DB thật $n_tables_src"
else
  echo "  Số bảng trong DB thử: $n_tables_test"
fi
echo "  Bảng                    Bản sao      DB thật  Ghi chú"   # căn tay: printf đếm byte, chữ có dấu lệch cột
mismatch=0; restored_rows=0
for t in "${TABLES[@]}"; do
  has_t="$(psql_q "$TARGET_DB" "SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = '$t'")"
  if [ -z "$has_t" ]; then printf '  %-18s %12s %12s  %s\n' "$t" "-" "-" "không có trong bản sao"; continue; fi
  c_test="$(psql_q "$TARGET_DB" "SELECT count(*) FROM public.\"$t\"")"
  restored_rows=$((restored_rows + c_test))
  c_src="-"; note=""
  if [ -n "$source_ok" ]; then
    c_src="$(psql_ro "$SOURCE_DB" "SELECT count(*) FROM public.\"$t\"" 2>/dev/null || echo "-")"
    if [ "$c_src" = "-" ]; then note="DB thật không có bảng này"
    elif [ "$c_test" -eq "$c_src" ]; then note="khớp"
    elif [ "$c_test" -lt "$c_src" ]; then note="DB thật có thêm $((c_src - c_test)) dòng từ sau lúc sao lưu"
    else note="⚠️ bản sao NHIỀU hơn DB thật $((c_test - c_src)) dòng (đã xoá sau lúc sao lưu?)"; mismatch=$((mismatch + 1)); fi
  fi
  printf '  %-18s %12s %12s  %s\n' "$t" "$c_test" "$c_src" "$note"
done
[ "$restored_rows" -gt 0 ] || echo "  ⚠️  Các bảng chính trong bản sao đều 0 dòng — kiểm lại xem đúng DB chưa"

step "5/5 KẾT QUẢ"
echo "  ✅ KHÔI PHỤC THỬ THÀNH CÔNG vào DB thử $TARGET_DB"
echo "  Bản sao đã dùng: $(basename "$DUMP") — tạo lúc $(vn_time "$DUMP_TS"), $DUMP_SIZE"
echo "  Chạy lúc: $(TZ="$VN_TZ" date '+%d/%m/%Y %H:%M:%S') (giờ VN) trên $(hostname)"
[ "$mismatch" -eq 0 ] || echo "  ⚠️  $mismatch bảng có số dòng trong bản sao nhiều hơn DB thật — báo Anna xem có ai xoá dữ liệu không"
echo "  Gửi toàn bộ nội dung trên cho Anna."
