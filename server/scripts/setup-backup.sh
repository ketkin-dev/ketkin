#!/usr/bin/env bash
# KetKin: cài sao lưu tự động sang Hetzner Storage Box. Chạy MỘT lần, bằng root:
#
#   bash /opt/ketkin/app/server/scripts/setup-backup.sh u123456
#
# (u123456 = tên đăng nhập Storage Box, xem trên Hetzner console.) Chạy lại vẫn an toàn:
# cái gì đã có thì giữ nguyên.
#
# Script này:
#  1. cài restic
#  2. tạo khóa SSH riêng cho việc sao lưu (/etc/ketkin/backup_ed25519) và gắn lên Storage Box
#     (lúc này hỏi mật khẩu Storage Box MỘT lần — bạn tự gõ, script không lưu)
#  3. tạo mật khẩu mã hóa bản sao lưu (/etc/ketkin/restic-password), khởi tạo kho restic
#  4. cài ketkin-backup.timer: sao lưu mỗi đêm ~03:30 UTC, rồi chạy lần đầu ngay
#
# Không in bí mật nào ra màn hình.

set -euo pipefail

SB_USER="${1:-}"
if ! printf '%s' "$SB_USER" | grep -qE '^u[0-9]+(-sub[0-9]+)?$'; then
  echo "Dùng: bash $0 u123456   (tên đăng nhập Storage Box)"
  exit 2
fi
SB_HOST="${SB_HOST:-$SB_USER.your-storagebox.de}"
[ "$(id -u)" -eq 0 ] || { echo "Chạy bằng root."; exit 2; }

HERE="$(cd "$(dirname "$0")" && pwd)"
CONF_DIR=/etc/ketkin
KEY="$CONF_DIR/backup_ed25519"
KNOWN="$CONF_DIR/backup_known_hosts"
SSH_CONFIG="$CONF_DIR/backup_ssh_config"
PW="$CONF_DIR/restic-password"
step() { printf '\n== %s ==\n' "$*"; }

step "1. cài restic"
if ! command -v restic >/dev/null; then
  apt-get update -qq && apt-get install -y -qq restic
fi
restic version

step "2. khóa SSH cho sao lưu"
install -d -m 755 "$CONF_DIR"
if [ ! -f "$KEY" ]; then
  ssh-keygen -q -t ed25519 -N '' -C "ketkin-backup@$(hostname)" -f "$KEY"
  echo "đã tạo $KEY"
else
  echo "đã có $KEY, dùng lại"
fi
chmod 600 "$KEY"

if [ ! -s "$KNOWN" ]; then
  ssh-keyscan -p 23 "$SB_HOST" 2>/dev/null > "$KNOWN"
  [ -s "$KNOWN" ] || { echo "Không kết nối được $SB_HOST cổng 23. Bật 'SSH support' cho Storage Box trên Hetzner console rồi chạy lại."; exit 1; }
fi
echo "vân tay khóa của Storage Box (so với trang tài liệu Storage Box của Hetzner nếu muốn chắc):"
ssh-keygen -lf "$KNOWN" | sed 's/^/  /'

cat > "$SSH_CONFIG" <<EOF
# do setup-backup.sh tạo; dùng riêng cho sao lưu KetKin
Host ketkin-backup
  HostName $SB_HOST
  User $SB_USER
  Port 23
  IdentityFile $KEY
  IdentitiesOnly yes
  UserKnownHostsFile $KNOWN
  StrictHostKeyChecking yes
  BatchMode yes
  ServerAliveInterval 60
EOF
chmod 644 "$SSH_CONFIG"

if ssh -F "$SSH_CONFIG" ketkin-backup ls >/dev/null 2>&1; then
  echo "khóa đã được Storage Box chấp nhận"
else
  echo
  echo ">>> Gắn khóa lên Storage Box: nhập MẬT KHẨU STORAGE BOX khi được hỏi (chỉ lần này)."
  ssh -p 23 -o UserKnownHostsFile="$KNOWN" -o StrictHostKeyChecking=yes -o PubkeyAuthentication=no \
    "$SB_USER@$SB_HOST" install-ssh-key < "$KEY.pub"
  ssh -F "$SSH_CONFIG" ketkin-backup ls >/dev/null 2>&1 \
    || { echo "Đăng nhập bằng khóa vẫn chưa được. Kiểm tra 'SSH support' trên Hetzner console."; exit 1; }
  echo "khóa đã được Storage Box chấp nhận"
fi

REPO_EXISTED=0
DATA_DIR="${KETKIN_DATA_DIR:-/opt/ketkin/data}"
step "3. mật khẩu mã hóa bản sao lưu + kho restic"
if [ ! -s "$PW" ]; then
  (umask 077; head -c 32 /dev/urandom | base64 | tr -d '\n' > "$PW")
  echo "đã tạo $PW"
  NEW_PW=1
else
  echo "đã có $PW, dùng lại"
  NEW_PW=0
fi
chmod 600 "$PW"
if bash "$HERE/backup.sh" restic cat config >/dev/null 2>&1; then
  echo "kho restic đã có trên Storage Box"
  REPO_EXISTED=1
else
  bash "$HERE/backup.sh" restic init
fi

step "4. hẹn giờ sao lưu mỗi đêm"
cat > /etc/systemd/system/ketkin-backup.service <<EOF
[Unit]
Description=KetKin: sao lưu dữ liệu sang Storage Box
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/bash $HERE/backup.sh run
Nice=10
IOSchedulingClass=idle
CacheDirectory=ketkin-restic
StateDirectory=ketkin-backup
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
NoNewPrivileges=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
LockPersonality=yes
EOF
cat > /etc/systemd/system/ketkin-backup.timer <<'EOF'
[Unit]
Description=KetKin: sao lưu mỗi đêm

[Timer]
OnCalendar=*-*-* 03:30:00 UTC
RandomizedDelaySec=30m
Persistent=true

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
# server mới, dữ liệu trống, kho đã có bản cũ = đang khôi phục: KHÔNG sao lưu bản trống đè lên
if [ "$REPO_EXISTED" = 1 ] && [ -z "$(find "$DATA_DIR" -type f 2>/dev/null | head -n 1)" ]; then
  echo
  echo "Dữ liệu trên máy này đang trống mà kho đã có bản sao lưu: có vẻ bạn đang khôi phục."
  echo "Chưa bật hẹn giờ, chưa sao lưu (để không lưu bản trống). Các bản hiện có:"
  bash "$HERE/backup.sh" snapshots || true
  echo
  echo "Khôi phục: systemctl stop ketkin-api; bash $HERE/backup.sh restic restore latest --target /"
  echo "           chown -R ketkin:ketkin $DATA_DIR; systemctl start ketkin-api"
  echo "Rồi bật sao lưu: systemctl enable --now ketkin-backup.timer"
  exit 0
fi
systemctl enable --now ketkin-backup.timer
echo "lần chạy tới: $(systemctl show -p NextElapseUSecRealtime --value ketkin-backup.timer)"

step "5. sao lưu lần đầu"
systemctl start ketkin-backup.service || echo "LỖI: lần sao lưu đầu thất bại, xem log bên dưới"
journalctl -u ketkin-backup.service -n 15 --no-pager -o cat
bash "$HERE/backup.sh" snapshots || true

echo
echo "XONG. Sao lưu tự chạy mỗi đêm."
if [ "$NEW_PW" = 1 ]; then
  echo
  echo "!!! VIỆC BẮT BUỘC: cất mật khẩu mã hóa bản sao lưu ra NGOÀI server."
  echo "    Server hỏng/mất thì không có mật khẩu này = bản sao lưu vô dụng."
  echo "    Xem bằng lệnh:  cat $PW"
  echo "    Chép vào trình quản lý mật khẩu của bạn. ĐỪNG chụp màn hình hay gửi cho ai."
fi
