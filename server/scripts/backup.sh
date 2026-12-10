#!/usr/bin/env bash
# KetKin: sao lưu thư mục dữ liệu sang Hetzner Storage Box bằng restic.
# Cài một lần bằng setup-backup.sh; sau đó ketkin-backup.timer gọi script này mỗi đêm.
#
#   backup.sh                 sao lưu + bỏ bản cũ + kiểm tra kho (việc của timer)
#   backup.sh snapshots       liệt kê các bản đã có
#   backup.sh restore-test    lấy bản mới nhất về thư mục tạm, so với dữ liệu đang chạy
#   backup.sh drill           diễn tập khôi phục đầy đủ: đọc hết kho, khôi phục vào thư mục tạm,
#                             so SHA-256 từng file, chạy thử 1 server phụ từ bản đó (không đụng
#                             server thật), đo thời gian, dọn sạch. Nên làm mỗi tháng / trước khi ra mắt.
#   backup.sh check-password  thử mở kho bằng mật khẩu bạn GÕ TAY (bản cất ngoài server) — chắc
#                             chắn bản cất ngoài còn đúng
#   backup.sh restic <lệnh>   chạy restic với đúng cấu hình (vd: backup.sh restic stats)
#
# Dữ liệu vốn đã là ciphertext (mã hóa trên máy người dùng). restic mã hóa thêm một lớp
# bằng /etc/ketkin/restic-password, nên Storage Box không thấy cả tên file lẫn kích thước.
#
# Giữ bản 7 ngày gần nhất + 4 tuần → két người dùng xóa sẽ biến khỏi bản sao lưu sau tối đa ~5 tuần.
#
# Tùy chọn: đặt một địa chỉ "báo về" (vd healthchecks.io) vào /etc/ketkin/backup-ping-url (chmod 600).
# Sao lưu xong thì gọi địa chỉ đó, hỏng thì gọi <địa chỉ>/fail; dịch vụ kia email cho bạn khi
# hỏng hoặc khi quá hạn mà không thấy báo về (vd VPS sập hẳn).

set -Eeuo pipefail  # -E: bẫy ERR (báo hỏng) chạy cả khi lỗi nằm trong hàm

DATA_DIR="${KETKIN_DATA_DIR:-/opt/ketkin/data}"
HERE="$(cd "$(dirname "$0")" && pwd)"
CONF_DIR="${KETKIN_CONF_DIR:-/etc/ketkin}"
SSH_CONFIG="$CONF_DIR/backup_ssh_config"
STAMP_DIR="${STATE_DIRECTORY:-/var/lib/ketkin-backup}"

# đường dẫn tương đối = nằm trong thư mục nhà của Storage Box (gốc / không ghi được)
export RESTIC_REPOSITORY="sftp:ketkin-backup:ketkin-restic"
export RESTIC_PASSWORD_FILE="$CONF_DIR/restic-password"
export RESTIC_CACHE_DIR="${CACHE_DIRECTORY:-/var/cache/ketkin-restic}"

r() { restic -o sftp.command="ssh -F $SSH_CONFIG ketkin-backup -s sftp" "$@"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "Chạy bằng root (sudo)."
  exit 2
fi
for f in "$SSH_CONFIG" "$RESTIC_PASSWORD_FILE"; do
  [ -f "$f" ] || { echo "Thiếu $f: chạy setup-backup.sh trước."; exit 2; }
done

PING_URL=""
if [ -s "$CONF_DIR/backup-ping-url" ]; then
  PING_URL=$(tr -d ' \r\n' < "$CONF_DIR/backup-ping-url")
fi
ping_url() { [ -n "$PING_URL" ] && curl -fsS -m 10 --retry 3 -o /dev/null "$PING_URL$1" || true; }

case "${1:-run}" in
  run)
    trap 'ping_url /fail' ERR
    echo "== sao lưu $DATA_DIR =="
    # mã 3 = có file biến mất giữa chừng (blob vừa bị dọn khỏi thùng rác…): bản vẫn được lưu
    rc=0
    r backup "$DATA_DIR" --host ketkin-api --tag ketkin --exclude '*.tmp' --one-file-system || rc=$?
    if [ "$rc" -eq 3 ]; then
      echo "lưu ý: vài file đổi/biến mất lúc đang sao lưu, bản vẫn được lưu"
    elif [ "$rc" -ne 0 ]; then
      ping_url /fail
      exit "$rc"
    fi
    echo "== bỏ bản cũ (giữ 7 ngày + 4 tuần) =="
    r forget --host ketkin-api --tag ketkin --keep-daily 7 --keep-weekly 4 --prune
    echo "== kiểm tra kho (đọc thử 2% dữ liệu) =="
    r check --read-data-subset=2%
    mkdir -p "$STAMP_DIR"
    date +%s > "$STAMP_DIR/last-success"
    trap - ERR
    ping_url ""
    echo "Xong."
    ;;
  snapshots)
    r snapshots
    ;;
  restore-test)
    tmp=$(mktemp -d /var/tmp/ketkin-restore-test.XXXXXX)
    trap 'rm -rf "$tmp"' EXIT
    echo "== lấy bản mới nhất về $tmp =="
    r restore latest --host ketkin-api --tag ketkin --target "$tmp"
    got=$(find "$tmp$DATA_DIR" -type f | wc -l)
    now=$(find "$DATA_DIR" -type f ! -name '*.tmp' | wc -l)
    echo "file trong bản sao lưu: $got, file đang có: $now"
    echo "== khác nhau (bình thường nếu có người dùng ghi sau lần sao lưu) =="
    diff -rq "$tmp$DATA_DIR" "$DATA_DIR" | grep -v '\.tmp' | head -n 20 || true
    if [ "$got" -gt 0 ]; then echo "KẾT QUẢ: khôi phục được."; else echo "KẾT QUẢ: bản sao lưu rỗng!"; exit 1; fi
    ;;
  drill)
    T0=$(date +%s)
    echo "== 1. các bản sao lưu =="
    r snapshots --host ketkin-api --tag ketkin --compact
    snap=$(r snapshots --host ketkin-api --tag ketkin --latest 1 --json | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const a = JSON.parse(s); if (!a.length) process.exit(1);
        const x = a[a.length - 1]; console.log(x.short_id || x.id.slice(0, 8), Date.parse(x.time));
      });') || { echo "KẾT QUẢ: KHÔNG CÓ BẢN SAO LƯU NÀO!"; exit 1; }
    SNAP_ID=${snap%% *}
    SNAP_MS=${snap##* }
    AGE_H=$(( ( $(date +%s) - SNAP_MS / 1000 ) / 3600 ))
    echo "bản mới nhất: $SNAP_ID, cách đây ${AGE_H} giờ"
    [ "$AGE_H" -le 30 ] || echo "!!! bản mới nhất đã quá 30 giờ — sao lưu hằng đêm có chạy không? (journalctl -u ketkin-backup)"

    echo; echo "== 2. đọc kiểm TOÀN BỘ dữ liệu trên Storage Box =="
    s=$(date +%s)
    r check --read-data
    echo "(đọc kiểm mất $(( $(date +%s) - s )) giây)"

    echo; echo "== 3. khôi phục $SNAP_ID vào thư mục tạm =="
    need=$(du -sb "$DATA_DIR" | cut -f1)
    free=$(df --output=avail -B1 /var/tmp | tail -n 1)
    if [ "$free" -lt $(( need + need / 5 + 200 * 1024 * 1024 )) ]; then
      echo "KẾT QUẢ: không đủ chỗ trống ở /var/tmp (cần ~$(( need / 1048576 )) MB + dư) — dọn bớt hoặc khôi phục sang ổ khác."
      exit 1
    fi
    tmp=$(mktemp -d /var/tmp/ketkin-drill.XXXXXX)
    SRV_PID=""
    cleanup() { [ -n "$SRV_PID" ] && kill "$SRV_PID" 2>/dev/null; rm -rf "$tmp"; }
    trap cleanup EXIT
    s=$(date +%s)
    r restore "$SNAP_ID" --target "$tmp"
    RESTORE_S=$(( $(date +%s) - s ))
    echo "(khôi phục mất $RESTORE_S giây, $(du -sh "$tmp" | cut -f1))"

    echo; echo "== 4. so với dữ liệu đang chạy =="
    node "$HERE/drill-check.mjs" "$tmp$DATA_DIR" "$DATA_DIR" "$SNAP_MS" || { echo "KẾT QUẢ: BẢN SAO LƯU KHÔNG KHỚP — xem trên."; exit 1; }

    echo; echo "== 5. chạy thử server từ bản khôi phục (127.0.0.1:8898) =="
    # khóa bot GIẢ: server phụ không gọi được Telegram (không đụng webhook / không nhắn ai);
    # chỉ nghe 127.0.0.1, dữ liệu là bản tạm — server thật không bị ảnh hưởng
    env -i PATH="$PATH" HOME=/tmp NODE_ENV=production HOST=127.0.0.1 PORT=8898       DATA_DIR="$tmp$DATA_DIR" BOT_TOKEN=0:drill SESSION_SECRET="$(head -c 32 /dev/urandom | base64)"       ALLOWED_ORIGIN=https://ketkin.app API_ORIGIN=https://api.ketkin.app ALERT_CHAT_ID=       node "$HERE/../src/index.js" > "$tmp/drill-server.log" 2>&1 &
    SRV_PID=$!
    up=0
    for _ in $(seq 1 30); do
      if curl -fsS -m 2 http://127.0.0.1:8898/healthz >/dev/null 2>&1; then up=1; break; fi
      sleep 0.5
    done
    if [ "$up" != 1 ]; then
      echo "server phụ không chạy lên được. Log:"; tail -n 20 "$tmp/drill-server.log"
      echo "KẾT QUẢ: KHÔNG ĐẠT"; exit 1
    fi
    echo "healthz: $(curl -fsS -m 2 http://127.0.0.1:8898/healthz)"
    code=$(curl -s -o /dev/null -w '%{http_code}' -m 2 http://127.0.0.1:8898/api/vault)
    echo "GET /api/vault không đăng nhập: $code (mong đợi 401)"
    kill "$SRV_PID" 2>/dev/null; wait "$SRV_PID" 2>/dev/null || true; SRV_PID=""
    [ "$code" = 401 ] || { echo "KẾT QUẢ: KHÔNG ĐẠT (server phụ trả $code)"; exit 1; }

    echo
    echo "KẾT QUẢ: ĐẠT — bản $SNAP_ID (${AGE_H} giờ trước) khôi phục được, khớp dữ liệu, server chạy được."
    echo "Khôi phục mất $RESTORE_S giây; cả diễn tập $(( $(date +%s) - T0 )) giây. Thư mục tạm đã xóa."
    echo "Còn nên làm: bash $0 check-password  (thử mật khẩu bản cất ngoài server)"
    ;;
  check-password)
    # KHÔNG dùng file mật khẩu trên server: restic hỏi, bạn gõ bản đã cất (trình quản lý mật khẩu)
    unset RESTIC_PASSWORD_FILE
    echo "Gõ mật khẩu sao lưu bạn đã CẤT NGOÀI SERVER (không hiện khi gõ):"
    if r cat config >/dev/null; then
      echo "KẾT QUẢ: ĐÚNG — mật khẩu cất ngoài server mở được kho. Mất server vẫn khôi phục được."
    else
      echo "KẾT QUẢ: SAI hoặc không mở được kho — cất lại mật khẩu từ $CONF_DIR/restic-password NGAY."
      exit 1
    fi
    ;;
  restic)
    shift
    r "$@"
    ;;
  *)
    echo "Dùng: $0 [run|snapshots|restore-test|drill|check-password|restic <lệnh>]"
    exit 2
    ;;
esac
