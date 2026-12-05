#!/usr/bin/env bash
# KetKin: sao lưu thư mục dữ liệu sang Hetzner Storage Box bằng restic.
# Cài một lần bằng setup-backup.sh; sau đó ketkin-backup.timer gọi script này mỗi đêm.
#
#   backup.sh                 sao lưu + bỏ bản cũ + kiểm tra kho (việc của timer)
#   backup.sh snapshots       liệt kê các bản đã có
#   backup.sh restore-test    lấy bản mới nhất về thư mục tạm, so với dữ liệu đang chạy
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
  restic)
    shift
    r "$@"
    ;;
  *)
    echo "Dùng: $0 [run|snapshots|restore-test|restic <lệnh>]"
    exit 2
    ;;
esac
