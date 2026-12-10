import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import vaultRoutes from './routes/vault.js';
import blobRoutes from './routes/blobs.js';
import { accountRouter, billingRouter } from './routes/billing.js';
import telegramRoutes from './routes/telegram.js';
import handoffRoutes, { sweepHandoff } from './routes/handoff.js';
import statsRoutes from './routes/stats.js';
import { sweepTrash } from './blobStore.js';
import { sweepOrders } from './plans.js';
import { startDiskAlert } from './diskAlert.js';
import { cloudflareClientIp, CLOUDFLARE_RANGES } from './cloudflare.js';

const app = express();
app.disable('x-powered-by');

// Chạy sau nginx/Cloudflare thì bật TRUST_PROXY=1 để rate-limit đọc đúng IP khách,
// không phải IP của proxy (không thì mọi request trông như từ 1 IP, rate-limit vô nghĩa).
if (config.trustProxy) app.set('trust proxy', 1);
// Sau Cloudflare: IP thật lấy từ CF-Connecting-IP, chỉ tin khi request tới từ dải IP của Cloudflare
if (config.trustCloudflare) {
  app.use(cloudflareClientIp(config.cloudflareIps.length ? config.cloudflareIps : CLOUDFLARE_RANGES));
}

app.use(
  cors({
    origin: config.allowedOrigin, // CHỈ (các) domain Mini App thật — không để "*"
    methods: ['GET', 'PUT', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Ketkin-Proof', 'X-Ketkin-Base-Rev'],
    maxAge: 86400,
  })
);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // không proxy, trình duyệt hay tiện ích nào được giữ lại bản sao phản hồi API (chỉ mục két,
  // ciphertext, mã lỗi) — app vốn gọi với cache: 'no-store', header này chặn cả phía khác
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/vault', vaultRoutes);
app.use('/api/blobs', blobRoutes);
app.use('/api/account', accountRouter);
app.use('/api/billing', billingRouter);
// chuyển file (bản mã hóa, khóa dùng 1 lần) sang trình duyệt ngoài — Telegram điện thoại không tải được file
app.use('/api/handoff', handoffRoutes);
// đếm lượt mở theo link nguồn (quảng cáo) — chỉ con số, không biết là ai
app.use('/api/stats', statsRoutes);
// Telegram gọi thẳng (không qua trình duyệt, không cần CORS); tự kiểm bí mật webhook
app.use('/api/telegram', telegramRoutes);

app.use((req, res) => res.status(404).json({ error: 'not found' }));

// Express chỉ coi là middleware xử lý lỗi khi có đủ 4 tham số, kể cả next không dùng
app.use((err, req, res, next) => {
  // lỗi của người gửi (JSON hỏng, quá lớn): trả 4xx, không ghi cả lỗi (có thể kèm mẩu nội dung) ra log
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad json' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'too large' });
  console.error(err);
  if (!res.headersSent) res.status(500).json({ error: 'internal error' });
});

// dọn thùng rác blob quá hạn: 1 lần lúc khởi động, sau đó mỗi giờ
const sweep = () => {
  sweepTrash().catch((e) => console.error('sweepTrash', e));
  sweepOrders().catch((e) => console.error('sweepOrders', e));
};
sweep();
setInterval(sweep, 3600_000).unref();
// bản chuyển file chỉ sống vài phút: dọn mỗi phút
setInterval(() => sweepHandoff().catch((e) => console.error('sweepHandoff', e)), 60_000).unref();

// ổ đĩa sắp đầy → bot nhắn cho chủ server (ALERT_CHAT_ID)
startDiskAlert();

app.listen(config.port, config.host, () => {
  console.log(`Két Kín backend đang chạy ở ${config.host}:${config.port}`);
});
