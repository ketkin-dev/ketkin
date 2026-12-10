#!/usr/bin/env bash
# Tường lửa (ufw): cổng web 80/443 CHỈ nhận kết nối từ Cloudflare — ai biết IP của VPS cũng không gọi
# thẳng vào API được, mọi lưu lượng phải qua Cloudflare (lọc DDoS, giấu IP). SSH giữ nguyên.
#
# CHỈ chạy SAU KHI api.ketkin.app đã bật đám mây cam trên Cloudflare và gọi thử qua Cloudflare chạy
# bình thường — chạy trước thì app mất kết nối.
#
#   sudo bash scripts/firewall-cloudflare.sh --dry-run    # chỉ in các lệnh sẽ chạy
#   sudo bash scripts/firewall-cloudflare.sh              # áp dụng
#   sudo bash scripts/firewall-cloudflare.sh --undo       # mở lại 80/443 cho mọi nơi (khi tắt Cloudflare)
#
# Chạy lại bất cứ lúc nào (vd mỗi tháng) để cập nhật dải IP mới nhất của Cloudflare: thêm dải mới,
# bỏ dải không còn trong danh sách. Không bao giờ đụng tới luật SSH.
set -euo pipefail
# lệnh nào lỗi ngoài dự tính thì nói rõ dừng ở đâu, không thoát im lặng
trap 'echo "LỖI: script dừng ở dòng $LINENO (lệnh: $BASH_COMMAND) — chưa đổi gì thêm sau bước này" >&2' ERR

MODE=apply
case "${1:-}" in
  --dry-run) MODE=dry ;;
  --undo) MODE=undo ;;
  "") ;;
  *) echo "Dùng: $0 [--dry-run | --undo]"; exit 2 ;;
esac

TAG=cloudflare
APP_DIR="${KETKIN_APP_DIR:-/opt/ketkin/app}"

die() { echo "LỖI: $*" >&2; exit 1; }
run() {
  if [ "$MODE" = dry ]; then echo "  ufw $*"; else ufw "$@" >/dev/null; fi
}

[ "$(id -u)" = 0 ] || die "cần chạy bằng root (sudo)"
command -v ufw >/dev/null || die "không có ufw (apt install ufw)"
command -v curl >/dev/null || die "không có curl"

# cổng SSH đang dùng — luôn mở trước tiên, để không tự khóa mình ngoài. Lấy từ chính phiên SSH đang
# chạy script (SSH_CONNECTION: "ip_khách cổng_khách ip_máy cổng_máy"), không có thì hỏi sshd.
# Ubuntu mới mở SSH qua systemd (ssh.socket): `sshd -T` có thể báo lỗi → không được làm script dừng.
SSH_PORT=""
if [ -n "${SSH_CONNECTION:-}" ]; then SSH_PORT=$(echo "$SSH_CONNECTION" | awk '{print $4}'); fi
if ! [[ "$SSH_PORT" =~ ^[0-9]+$ ]]; then
  SSH_PORT=$({ sshd -T 2>/dev/null || true; } | awk '/^port /{print $2; exit}')
fi
[[ "$SSH_PORT" =~ ^[0-9]+$ ]] || SSH_PORT=22

if [ "$MODE" = undo ]; then
  echo "Mở lại 80/443 cho mọi nơi, bỏ các luật '$TAG'…"
  ufw allow "$SSH_PORT/tcp" >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw show added | grep -F "comment '$TAG'" | sed -e 's/^ufw //' -e "s/ comment '$TAG'//" | while read -r rule; do
    # shellcheck disable=SC2086 # tách từ có chủ ý: "allow from X to any port 80,443 proto tcp"
    ufw delete $rule >/dev/null || true
  done
  ufw status verbose
  exit 0
fi

# ---------------- danh sách dải IP mới nhất của Cloudflare ----------------
fetch() {
  curl -fsS --max-time 20 "$1" | tr -d '\r' | grep -v '^[[:space:]]*$' || true
}
V4=$(fetch https://www.cloudflare.com/ips-v4)
V6=$(fetch https://www.cloudflare.com/ips-v6)
echo "$V4" | grep -Evq '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' && die "danh sách IPv4 tải về không đúng dạng — dừng, không đổi gì"
echo "$V6" | grep -Evq '^[0-9a-fA-F:]+::?[0-9a-fA-F:]*/[0-9]{1,3}$' && die "danh sách IPv6 tải về không đúng dạng — dừng, không đổi gì"
N4=$(echo "$V4" | grep -c . || true)
N6=$(echo "$V6" | grep -c . || true)
[ "$N4" -ge 10 ] && [ "$N6" -ge 5 ] || die "danh sách Cloudflare quá ngắn ($N4 IPv4, $N6 IPv6) — dừng, không đổi gì"
WANT=$(printf '%s\n%s\n' "$V4" "$V6" | sort -u)
echo "Cloudflare: $N4 dải IPv4, $N6 dải IPv6. SSH: cổng $SSH_PORT (giữ mở cho mọi nơi)."
if [ "$MODE" = dry ]; then echo "Sẽ chạy:"; fi

# 1) SSH riêng một luật (luật cũ kiểu "22,80,443/tcp" sắp bị xóa)
run allow "$SSH_PORT/tcp"

# 2) mỗi dải Cloudflare được vào 80, 443 (tcp; Cloudflare tới máy chủ gốc không dùng HTTP/3)
HAVE=$(ufw show added | grep -F "comment '$TAG'" | grep -Eo 'from [^ ]+' | awk '{print $2}' | sort -u || true)
for cidr in $WANT; do
  if ! grep -qxF "$cidr" <<<"$HAVE"; then
    run allow proto tcp from "$cidr" to any port 80,443 comment "$TAG"
  fi
done

# 3) bỏ dải Cloudflare cũ không còn trong danh sách
for cidr in $HAVE; do
  if ! grep -qxF "$cidr" <<<"$WANT"; then
    run delete allow proto tcp from "$cidr" to any port 80,443
  fi
done

# 4) bỏ các luật mở 80/443 cho mọi nơi
SPECS=(80 443 80/tcp 443/tcp 443/udp 80/udp 80,443/tcp 80,443/udp "22,80,443/tcp" http https "WWW" "WWW Full" "WWW Secure" "Caddy" "Nginx Full" "Nginx HTTP" "Nginx HTTPS")
[ "$SSH_PORT" = 22 ] || SPECS+=("$SSH_PORT,80,443/tcp")
for spec in "${SPECS[@]}"; do
  if [ "$MODE" = dry ]; then
    if ufw show added | grep -qxF "ufw allow $spec"; then echo "  ufw delete allow $spec"; fi
  else
    ufw delete allow "$spec" >/dev/null 2>&1 || true
  fi
done

# luật nào còn mở 80/443 cho mọi nơi thì báo (dạng lạ, script không tự xóa)
LEFT=""
if [ "$MODE" = apply ]; then
  LEFT=$(ufw show added | grep -vF "comment '$TAG'" | grep -E '(^| )(80|443)([/, ]|$)|(port|,)(80|443)' || true)
fi

if [ "$MODE" = apply ]; then
  ufw status | grep -q 'Status: active' || { echo "ufw đang tắt — bật…"; ufw --force enable >/dev/null; }
  ufw reload >/dev/null
  echo "Xong. Cổng 80/443 chỉ nhận từ Cloudflare."
fi
if [ -n "$LEFT" ]; then
  echo
  echo "CẢNH BÁO: còn luật có thể mở 80/443 cho mọi nơi, tự xem và xóa:"
  echo "$LEFT"
fi

# danh sách trong server (src/cloudflare.js) khác bản mới nhất → in dòng cần thêm vào server.env
if [ -f "$APP_DIR/server/src/cloudflare.js" ] && command -v node >/dev/null; then
  BUILTIN=$(cd "$APP_DIR/server" && node --input-type=module -e "import('./src/cloudflare.js').then(m=>console.log(m.CLOUDFLARE_RANGES.join('\n')))" | sort -u)
  if [ "$BUILTIN" != "$WANT" ]; then
    echo
    echo "Dải IP Cloudflare đã đổi so với danh sách có sẵn trong server. Thêm dòng sau vào /etc/ketkin/server.env"
    echo "rồi: systemctl restart ketkin-api"
    echo "CLOUDFLARE_IPS=$(echo "$WANT" | paste -sd, -)"
  fi
fi

echo
echo "Lưu ý: nếu dùng thêm Hetzner Cloud Firewall, đặt 80/443 ở đó cũng chỉ cho dải Cloudflare (hoặc để ufw lo)."
if [ "$MODE" = apply ]; then ufw status; fi
exit 0
