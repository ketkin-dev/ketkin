#!/usr/bin/env bash
# KetKin: kiểm tra nhanh độ an toàn của VPS chạy API. CHỈ ĐỌC, không sửa gì.
#
#   sudo bash /opt/ketkin/app/server/scripts/audit-vps.sh
#
# Không in bí mật nào: từ file môi trường chỉ đọc đúng 2 dòng TRUST_PROXY và API_ORIGIN;
# không in khóa SSH, chỉ đếm số khóa. Kết quả gửi cho người khác xem được.
#
# Đường dẫn mặc định khớp cách cài trong server/README.md; đổi bằng biến môi trường nếu khác.

SERVICE="${KETKIN_SERVICE:-ketkin-api}"
APP_DIR="${KETKIN_APP_DIR:-/opt/ketkin/app}"
DATA_DIR="${KETKIN_DATA_DIR:-/opt/ketkin/data}"
ENV_FILE="${KETKIN_ENV_FILE:-/etc/ketkin/server.env}"
SVC_USER="${KETKIN_USER:-ketkin}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Chạy bằng sudo: sudo bash $0"
  exit 2
fi

ok=0; warn=0; bad=0
OK()   { ok=$((ok+1));     printf '  [OK]   %s\n' "$*"; }
WARN() { warn=$((warn+1)); printf '  [NHẮC] %s\n' "$*"; }
BAD()  { bad=$((bad+1));   printf '  [SỬA]  %s\n' "$*"; }
INFO() { printf '         %s\n' "$*"; }
H()    { printf '\n== %s ==\n' "$*"; }
has()  { command -v "$1" >/dev/null 2>&1; }

echo "KetKin: kiểm tra VPS ($(hostname), $(date -u '+%Y-%m-%d %H:%M UTC'))"

# ---------------------------------------------------------------------------
H "Hệ điều hành và bản vá"
INFO "$(. /etc/os-release 2>/dev/null; echo "${PRETTY_NAME:-?}"), kernel $(uname -r)"
if [ -f /var/run/reboot-required ]; then
  WARN "có bản vá cần khởi động lại máy (sudo reboot vào lúc vắng người)"
else
  OK "không có bản vá nào đang chờ khởi động lại"
fi
if dpkg -s unattended-upgrades >/dev/null 2>&1; then
  if apt-config dump 2>/dev/null | grep -q 'APT::Periodic::Unattended-Upgrade "1"'; then
    OK "tự cài bản vá bảo mật (unattended-upgrades) đang bật"
  else
    BAD "unattended-upgrades đã cài nhưng chưa bật: sudo dpkg-reconfigure -plow unattended-upgrades"
  fi
else
  BAD "chưa tự cài bản vá bảo mật: sudo apt install unattended-upgrades"
fi
pending=$(apt-get -s -o Debug::NoLocking=1 upgrade 2>/dev/null | grep -c '^Inst')
if [ "${pending:-0}" -gt 0 ]; then
  WARN "$pending gói có bản mới chưa cài (sudo apt update && sudo apt upgrade)"
else
  OK "không có gói nào chờ nâng cấp (theo danh sách apt lần cuối tải về)"
fi
if has timedatectl && [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = "yes" ]; then
  OK "đồng hồ máy được đồng bộ NTP"
else
  WARN "đồng hồ chưa đồng bộ NTP (initData Telegram và chứng chỉ HTTPS cần giờ đúng)"
fi

# ---------------------------------------------------------------------------
H "SSH"
if has sshd; then
  sshcfg=$(sshd -T 2>/dev/null)
  v() { printf '%s\n' "$sshcfg" | awk -v k="$1" '$1==k {print $2; exit}'; }
  [ "$(v passwordauthentication)" = "no" ] && OK "không đăng nhập SSH bằng mật khẩu" \
    || BAD "SSH còn nhận mật khẩu: đặt PasswordAuthentication no"
  [ "$(v kbdinteractiveauthentication)" = "no" ] && OK "tắt đăng nhập kiểu bàn phím (keyboard-interactive)" \
    || BAD "SSH còn keyboard-interactive: đặt KbdInteractiveAuthentication no"
  case "$(v permitrootlogin)" in
    no) OK "root không đăng nhập SSH trực tiếp được" ;;
    prohibit-password|without-password) WARN "root đăng nhập SSH được bằng khóa (an toàn hơn nữa: dùng user riêng + sudo, rồi PermitRootLogin no)" ;;
    *) BAD "root đăng nhập SSH được bằng mật khẩu: đặt PermitRootLogin no hoặc prohibit-password" ;;
  esac
  [ "$(v pubkeyauthentication)" = "yes" ] && OK "đăng nhập bằng khóa đang bật" || WARN "PubkeyAuthentication không bật"
  [ "$(v x11forwarding)" = "no" ] && OK "tắt X11 forwarding" || WARN "X11Forwarding đang bật (không cần cho server)"
  INFO "cổng SSH: $(v port)"
else
  WARN "không tìm thấy sshd"
fi
for home in /root /home/*; do
  f="$home/.ssh/authorized_keys"
  [ -f "$f" ] || continue
  n=$(grep -cE '^(ssh-|ecdsa-|sk-)' "$f")
  INFO "$f: $n khóa (xóa khóa nào bạn không nhận ra)"
done

# ---------------------------------------------------------------------------
H "Tường lửa và cổng mở"
if has ufw; then
  st=$(ufw status verbose 2>/dev/null)
  if printf '%s' "$st" | grep -q 'Status: active'; then
    OK "ufw đang bật"
    printf '%s' "$st" | grep -q 'deny (incoming)' && OK "mặc định chặn kết nối vào" || BAD "ufw chưa mặc định chặn kết nối vào: sudo ufw default deny incoming"
    INFO "luật đang cho phép:"
    printf '%s\n' "$st" | grep -E 'ALLOW' | sed 's/^/           /'
    if ufw show added 2>/dev/null | grep -qF "comment 'cloudflare'"; then
      OK "80/443 chỉ mở cho Cloudflare (scripts/firewall-cloudflare.sh — chạy lại mỗi tháng để cập nhật dải IP)"
    else
      INFO "80/443 đang mở cho mọi nơi: sau khi đưa API ra sau Cloudflare, chạy scripts/firewall-cloudflare.sh"
    fi
  else
    BAD "ufw chưa bật (sudo ufw allow 22,80,443/tcp; sudo ufw allow 443/udp; sudo ufw enable)"
  fi
else
  WARN "không có ufw: nhớ bật Hetzner Cloud Firewall hoặc nftables"
fi
INFO "(Hetzner Cloud Firewall nằm ngoài máy, script không thấy được: kiểm tra trên console Hetzner)"
pubports() { awk '{print $4}' | grep -vE '^(127\.|\[::1\]|::1|\[::ffff:127\.)' | sed -E 's/.*:([0-9]+)$/\1/'; }
# UDP 68 / 546 = máy tự xin địa chỉ IP (DHCP) từ Hetzner: chuyện bình thường, không tính
dhcp=$(ss -H -uln 2>/dev/null | pubports | grep -xE '68|546' | sort -un | tr '\n' ' ')
public=$( (ss -H -tln 2>/dev/null | pubports; ss -H -uln 2>/dev/null | pubports | grep -vxE '68|546') | sort -un | tr '\n' ' ')
[ -n "${dhcp// /}" ] && INFO "UDP ${dhcp}là DHCP (máy tự xin IP), bình thường"
INFO "cổng đang nghe trên địa chỉ công khai: ${public:-không có}"
extra=$(printf '%s\n' $public | grep -vxE '22|80|443' | tr '\n' ' ')
sshport=$( [ -n "${sshcfg:-}" ] && v port )
extra=$(printf '%s\n' $extra | grep -vx "${sshport:-22}" | tr '\n' ' ')
if [ -n "${extra// /}" ]; then
  WARN "có cổng ngoài 22/80/443 đang nghe công khai: $extra(tường lửa phải chặn, hoặc tắt dịch vụ đó)"
else
  OK "chỉ SSH, 80 và 443 nghe trên địa chỉ công khai"
fi
if (ss -H -tln 2>/dev/null | awk '{print $4}' | grep -E ':8787$' | grep -vqE '^(127\.|\[::1\])'); then
  BAD "API (cổng 8787) nghe trên mọi địa chỉ: nên chỉ nghe 127.0.0.1, để Caddy là cửa duy nhất"
fi
if has fail2ban-client; then
  OK "fail2ban đã cài"
else
  INFO "chưa có fail2ban (không bắt buộc khi SSH chỉ nhận khóa; có thì giảm rác trong log)"
fi

# ---------------------------------------------------------------------------
H "Dịch vụ $SERVICE"
if systemctl cat "$SERVICE" >/dev/null 2>&1; then
  [ "$(systemctl is-active "$SERVICE")" = "active" ] && OK "đang chạy" || BAD "không chạy: sudo systemctl status $SERVICE"
  [ "$(systemctl is-enabled "$SERVICE" 2>/dev/null)" = "enabled" ] && OK "tự chạy khi khởi động máy" || WARN "chưa enable"
  pid=$(systemctl show -p MainPID --value "$SERVICE")
  if [ -n "$pid" ] && [ "$pid" != "0" ]; then
    u=$(ps -o user= -p "$pid" | tr -d ' ')
    [ "$u" = "root" ] && BAD "tiến trình chạy bằng root" || OK "tiến trình chạy bằng user '$u', không phải root"
  fi
  p() { systemctl show -p "$1" --value "$SERVICE"; }
  [ "$(p NoNewPrivileges)" = "yes" ] && OK "NoNewPrivileges" || BAD "thiếu NoNewPrivileges=yes"
  [ "$(p ProtectSystem)" = "strict" ] && OK "ProtectSystem=strict (chỉ ghi được: $(p ReadWritePaths))" || BAD "thiếu ProtectSystem=strict"
  [ "$(p PrivateTmp)" = "yes" ] && OK "PrivateTmp" || WARN "thiếu PrivateTmp=yes"
  [ -z "$(p CapabilityBoundingSet)" ] && OK "không giữ quyền đặc biệt nào (CapabilityBoundingSet rỗng)" || WARN "CapabilityBoundingSet chưa rỗng"
  if has systemd-analyze; then
    INFO "điểm phơi nhiễm của systemd: $(systemd-analyze security "$SERVICE" --no-pager 2>/dev/null | tail -n 1 | sed 's/^→ //')"
  fi
else
  BAD "không thấy dịch vụ $SERVICE (đặt KETKIN_SERVICE=tên nếu bạn đặt tên khác)"
fi

# ---------------------------------------------------------------------------
H "File cấu hình và dữ liệu"
if [ -f "$ENV_FILE" ]; then
  mode=$(stat -c '%a' "$ENV_FILE"); own=$(stat -c '%U:%G' "$ENV_FILE")
  case "$mode" in
    600|640|400|440) OK "$ENV_FILE chỉ chủ file đọc được ($mode $own)" ;;
    *) BAD "$ENV_FILE quyền $mode ($own): người khác đọc được BOT_TOKEN. Sửa: sudo chmod 640 $ENV_FILE" ;;
  esac
  tp=$(grep -E '^[[:space:]]*TRUST_PROXY=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d ' "\r')
  if [ "$tp" = "1" ]; then
    OK "TRUST_PROXY=1: rate-limit thấy đúng IP người dùng (qua Caddy)"
  else
    BAD "TRUST_PROXY chưa bằng 1 (đang: '${tp:-không đặt}'): sau Caddy mọi người trông như cùng 1 IP, một người spam là chặn tất cả. Thêm dòng TRUST_PROXY=1 rồi sudo systemctl restart $SERVICE"
  fi
  tc=$(grep -E '^[[:space:]]*TRUST_CLOUDFLARE=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d ' "\r')
  if has ufw && ufw show added 2>/dev/null | grep -qF "comment 'cloudflare'"; then
    if [ "$tc" = "1" ]; then
      OK "TRUST_CLOUDFLARE=1: rate-limit thấy đúng IP người dùng sau Cloudflare"
    else
      BAD "API sau Cloudflare nhưng TRUST_CLOUDFLARE chưa bằng 1: mọi người trông như vài IP của Cloudflare, một người spam là chặn cả loạt. Thêm dòng TRUST_CLOUDFLARE=1 rồi sudo systemctl restart $SERVICE"
    fi
  elif [ "$tc" = "1" ]; then
    INFO "TRUST_CLOUDFLARE=1 (chỉ tin IP do Cloudflare báo khi request đúng là từ Cloudflare)"
  fi
  ao=$(grep -E '^[[:space:]]*API_ORIGIN=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d ' "\r')
  [ "$ao" = "https://api.ketkin.app" ] && OK "API_ORIGIN=$ao" || WARN "API_ORIGIN đang là '${ao:-không đặt}' (mong đợi https://api.ketkin.app)"
else
  BAD "không thấy $ENV_FILE"
fi
if [ -d "$DATA_DIR" ]; then
  mode=$(stat -c '%a' "$DATA_DIR"); own=$(stat -c '%U' "$DATA_DIR")
  [ "$own" = "$SVC_USER" ] && OK "thư mục dữ liệu thuộc '$own'" || WARN "thư mục dữ liệu thuộc '$own' (mong đợi $SVC_USER)"
  [ "$mode" = "700" ] && OK "thư mục dữ liệu chỉ chủ vào được (700)" || WARN "thư mục dữ liệu quyền $mode (nên 700)"
  use=$(df -P "$DATA_DIR" | awk 'NR==2 {gsub("%","",$5); print $5}')
  if [ "${use:-0}" -ge 85 ]; then BAD "ổ đĩa đã dùng $use%"; elif [ "${use:-0}" -ge 70 ]; then WARN "ổ đĩa đã dùng $use%"; else OK "ổ đĩa đã dùng $use%"; fi
else
  BAD "không thấy $DATA_DIR"
fi
if [ -d "$APP_DIR" ]; then
  if id "$SVC_USER" >/dev/null 2>&1 && runuser -u "$SVC_USER" -- test -w "$APP_DIR/server/src"; then
    msg="user '$SVC_USER' là chủ thư mục mã server. Sửa: sudo chown -R root:root $APP_DIR"
    if [ "$(systemctl show -p ProtectSystem --value "$SERVICE" 2>/dev/null)" = "strict" ] \
       && ! systemctl show -p ReadWritePaths --value "$SERVICE" 2>/dev/null | tr ' ' '\n' | grep -q "^$APP_DIR"; then
      WARN "$msg (systemd đang chặn ghi nên chưa nguy hiểm; chown để có thêm một lớp)"
    else
      BAD "$msg (kẻ chiếm được tiến trình sẽ sửa được mã)"
    fi
  else
    OK "user '$SVC_USER' không sửa được mã server"
  fi
  g() { git -c safe.directory="$APP_DIR" -C "$APP_DIR" "$@"; }
  if g rev-parse --git-dir >/dev/null 2>&1; then
    INFO "mã server đang ở commit $(g log -1 --format='%h %ad' --date=short)"
    changed=$(g status --porcelain --untracked-files=no | wc -l)
    [ "$changed" -eq 0 ] && OK "mã server không bị sửa so với kho công khai" \
      || BAD "$changed file mã server khác với kho (xem: sudo git -C $APP_DIR status)"
  fi
fi

# ---------------------------------------------------------------------------
H "Caddy (HTTPS)"
if systemctl is-active caddy >/dev/null 2>&1; then
  OK "caddy đang chạy"
  cf=/etc/caddy/Caddyfile
  if [ -f "$cf" ]; then
    if grep -qE '^[[:space:]]*log([[:space:]]|\{|$)' "$cf"; then
      WARN "Caddyfile có khối 'log': access log lưu IP người dùng (trang giới thiệu hứa không lưu IP)"
    else
      OK "Caddyfile không bật access log (không lưu IP)"
    fi
  fi
else
  BAD "caddy không chạy"
fi

# ---------------------------------------------------------------------------
H "Thư viện của server"
if has npm && [ -f "$APP_DIR/server/package-lock.json" ]; then
  au=$(cd "$APP_DIR/server" && timeout 60 npm audit --omit=dev --json 2>/dev/null)
  if [ -n "$au" ]; then
    counts=$(printf '%s' "$au" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s).metadata.vulnerabilities;console.log(`${v.critical} ${v.high} ${v.moderate} ${v.low}`)}catch{console.log("? ? ? ?")}})')
    set -- $counts
    if [ "$1" = "?" ]; then WARN "không đọc được kết quả npm audit"
    elif [ "$1" -gt 0 ] || [ "$2" -gt 0 ]; then BAD "npm audit: $1 nghiêm trọng, $2 cao, $3 trung bình, $4 thấp"
    else OK "npm audit: 0 nghiêm trọng, 0 cao ($3 trung bình, $4 thấp)"; fi
  else
    WARN "npm audit không chạy được (mạng?)"
  fi
fi

# ---------------------------------------------------------------------------
H "Sao lưu"
if systemctl is-enabled ketkin-backup.timer >/dev/null 2>&1; then
  OK "ketkin-backup.timer đang bật"
  stamp=/var/lib/ketkin-backup/last-success
  if [ -f "$stamp" ]; then
    age=$(( ($(date +%s) - $(cat "$stamp")) / 3600 ))
    if [ "$age" -le 30 ]; then OK "lần sao lưu thành công gần nhất: $age giờ trước"
    elif [ "$age" -le 72 ]; then WARN "lần sao lưu thành công gần nhất: $age giờ trước (xem: journalctl -u ketkin-backup -n 50)"
    else BAD "đã $age giờ không sao lưu thành công (xem: journalctl -u ketkin-backup -n 50)"; fi
  else
    BAD "chưa có lần sao lưu nào thành công (xem: journalctl -u ketkin-backup -n 50)"
  fi
  if [ -f /etc/ketkin/restic-password ]; then
    [ "$(stat -c '%a' /etc/ketkin/restic-password)" = "600" ] && OK "mật khẩu sao lưu chỉ root đọc được" \
      || BAD "sửa quyền: chmod 600 /etc/ketkin/restic-password"
  fi
else
  BAD "chưa sao lưu tự động: bash $APP_DIR/server/scripts/setup-backup.sh <tên Storage Box>"
fi

# ---------------------------------------------------------------------------
H "Ngoài tầm script, tự kiểm tra"
INFO "- 2FA cho Hetzner, Cloudflare, GitHub và email của các tài khoản đó"
INFO "- Hetzner Cloud Firewall: chỉ mở 22, 80, 443 (tcp) và 443 (udp)"
INFO "- mật khẩu sao lưu (/etc/ketkin/restic-password) đã cất ở ngoài server"
INFO "- Storage Box: bật Snapshots tự động (server bị chiếm cũng không xóa được snapshot)"

printf '\nTỔNG: %d OK, %d nhắc, %d cần sửa\n' "$ok" "$warn" "$bad"
[ "$bad" -eq 0 ]
