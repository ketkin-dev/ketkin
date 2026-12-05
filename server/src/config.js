import 'dotenv/config';

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Thiếu biến môi trường ${name} — xem .env.example`);
  return v;
}

export const config = {
  port: Number(process.env.PORT || 8787),
  // Mặc định chỉ nghe 127.0.0.1: proxy HTTPS (Caddy/nginx) cùng máy là cửa vào duy nhất,
  // tường lửa có sơ hở cũng không ai gọi thẳng cổng này được. Chạy trong container thì đặt HOST=0.0.0.0.
  host: process.env.HOST || '127.0.0.1',

  // Token bot THẬT, chỉ nằm ở server — không bao giờ gửi về client. Chỉ dùng để kiểm
  // initData lúc tạo tài khoản mới.
  botToken: required('BOT_TOKEN'),

  sessionSecret: required('SESSION_SECRET'),
  sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS || 86400),
  // initData CHỈ dùng lúc tạo tài khoản mới (chống tạo tài khoản rác) — không cần sống lâu.
  initDataMaxAgeSeconds: Number(process.env.INIT_DATA_MAX_AGE_SECONDS || 3600),
  // Mỗi người Telegram tạo tối đa bấy nhiêu tài khoản/ngày (đếm trong RAM, không lưu ID).
  registrationsPerTelegramUserPerDay: Number(process.env.REGISTRATIONS_PER_TELEGRAM_USER_PER_DAY || 3),

  // Origin công khai của API này, vd https://api.example.org — nằm trong chuỗi client ký,
  // nên chữ ký xin cho server khác không dùng lại được ở đây. Thiếu thì lấy theo request.
  apiOrigin: process.env.API_ORIGIN || null,
  // Thử thách đăng nhập (nonce) sống bao lâu (giây), dùng 1 lần.
  challengeTtlSeconds: Number(process.env.CHALLENGE_TTL_SECONDS || 120),

  // Domain Mini App được gọi API (CORS). Nhiều domain (vd bản web + bản Telegram) thì ngăn bằng dấu phẩy.
  // Không bao giờ để '*'.
  allowedOrigin: required('ALLOWED_ORIGIN')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  dataDir: process.env.DATA_DIR || './data',
  maxBlobBytes: Number(process.env.MAX_BLOB_BYTES || 300 * 1024 * 1024),
  maxVaultBytesPerUser: Number(process.env.MAX_VAULT_BYTES_PER_USER || 2 * 1024 * 1024 * 1024),

  // Bản sao lưu vault JSON: tối đa 1 bản / khoảng thời gian, giữ N bản gần nhất.
  // Giới hạn theo THỜI GIAN (không theo số lần ghi) để kẻ có token không ghi liên tục
  // mà đẩy hết bản tốt ra ngoài: N × khoảng phải dài hơn hẳn SESSION_TTL_SECONDS.
  vaultBackupIntervalSeconds: Number(process.env.VAULT_BACKUP_INTERVAL_SECONDS || 3600),
  vaultBackupKeep: Number(process.env.VAULT_BACKUP_KEEP || 48),
  // Blob bị xóa nằm trong thùng rác bao lâu trước khi xóa hẳn (vẫn tính vào hạn mức).
  blobTrashSeconds: Number(process.env.BLOB_TRASH_SECONDS || 3 * 86400),

  trustProxy: process.env.TRUST_PROXY === '1',
};

if (config.sessionSecret.length < 16) {
  throw new Error('SESSION_SECRET quá ngắn — dùng chuỗi ngẫu nhiên dài ít nhất 32 ký tự.');
}

if (!config.apiOrigin) {
  console.warn('[cảnh báo] Chưa đặt API_ORIGIN — chữ ký đăng nhập sẽ so với origin lấy từ request. Đặt rõ khi deploy.');
}

if (config.vaultBackupKeep * config.vaultBackupIntervalSeconds <= config.sessionTtlSeconds) {
  console.warn(
    '[cảnh báo] VAULT_BACKUP_KEEP × VAULT_BACKUP_INTERVAL_SECONDS không dài hơn SESSION_TTL_SECONDS — ' +
      'token bị lộ có thể ghi đè hết các bản sao lưu trong thời gian còn hiệu lực.'
  );
}
