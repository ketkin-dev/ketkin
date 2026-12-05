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

  // Ổ đĩa còn trống ít hơn ngần này thì từ chối file mới (ghi chú / chỉ mục két vẫn lưu được):
  // "trần chung" để một vài tài khoản không làm đầy ổ của mọi người.
  minFreeDiskBytes: Number(process.env.MIN_FREE_DISK_BYTES || 2 * 1024 ** 3),

  // Gói trả phí bằng Telegram Stars (docs/KE-HOACH-THUONG-MAI.md). Tắt mặc định: chưa bật thì
  // không có hóa đơn, không nhận webhook, mọi tài khoản dùng hạn mức miễn phí ở trên.
  billing: {
    enabled: process.env.PAYMENTS_ENABLED === '1',
    // chuỗi ngẫu nhiên (openssl rand -hex 32), đặt lúc setWebhook — Telegram gửi lại trong header
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || '',
    telegramApiBase: (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, ''),
    plusBytes: Number(process.env.PLAN_PLUS_BYTES || 100 * 1024 ** 3),
    proBytes: Number(process.env.PLAN_PRO_BYTES || 500 * 1024 ** 3),
    // giá bằng Stars; 0 = không bán sản phẩm đó
    prices: {
      plusMonth: Number(process.env.PRICE_PLUS_MONTH ?? 200),
      plusYear: Number(process.env.PRICE_PLUS_YEAR ?? 2000),
      proMonth: Number(process.env.PRICE_PRO_MONTH ?? 700),
      proYear: Number(process.env.PRICE_PRO_YEAR ?? 7000),
    },
    // gói thử 1 Star / 1 ngày Plus: để chủ dự án tự mua rồi hoàn tiền, kiểm tra cả luồng
    testProduct: process.env.PAY_TEST_PRODUCT === '1',
    supportContact: process.env.SUPPORT_CONTACT || '',
    termsUrl: process.env.TERMS_URL || 'https://github.com/ketkin-dev/ketkin/blob/main/docs/DIEU-KHOAN.md',
  },
};

if (config.billing.enabled && config.billing.webhookSecret.length < 32) {
  throw new Error('PAYMENTS_ENABLED=1 cần TELEGRAM_WEBHOOK_SECRET ngẫu nhiên dài ít nhất 32 ký tự.');
}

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
