/**
 * Đặt / xem / gỡ webhook của bot (nhận thanh toán Stars). Chạy trên VPS, bằng root:
 *
 *   cd /opt/ketkin/app/server && node scripts/telegram-webhook.mjs set     # đặt webhook + lệnh bot
 *   node scripts/telegram-webhook.mjs info                                  # xem trạng thái
 *   node scripts/telegram-webhook.mjs delete                                # gỡ (ngừng nhận)
 *
 * Đọc cấu hình từ /etc/ketkin/server.env (đổi bằng ENV_FILE=...). Không in token hay bí mật.
 * Cần trong env: PAYMENTS_ENABLED=1, TELEGRAM_WEBHOOK_SECRET, API_ORIGIN.
 */

import dotenv from 'dotenv';

dotenv.config({ path: process.env.ENV_FILE || '/etc/ketkin/server.env' });
const { config } = await import('../src/config.js');
const { callBot } = await import('../src/telegramBot.js');

const cmd = process.argv[2];

if (cmd === 'set') {
  if (!config.billing.enabled) throw new Error('Chưa bật PAYMENTS_ENABLED=1 trong file env.');
  if (!config.apiOrigin?.startsWith('https://')) throw new Error('API_ORIGIN phải là https://… (vd https://api.ketkin.app).');
  const url = `${config.apiOrigin}/api/telegram/webhook`;
  await callBot('setWebhook', {
    url,
    secret_token: config.billing.webhookSecret,
    allowed_updates: ['message', 'pre_checkout_query'],
    max_connections: 10,
  });
  const cmds = (vi) => [
    { command: 'start', description: vi ? 'Mở KetKin' : 'Open KetKin' },
    { command: 'terms', description: vi ? 'Điều khoản và hoàn tiền' : 'Terms and refunds' },
    { command: 'paysupport', description: vi ? 'Hỗ trợ thanh toán' : 'Payment support' },
  ];
  await callBot('setMyCommands', { commands: cmds(false) });
  await callBot('setMyCommands', { commands: cmds(true), language_code: 'vi' });
  console.log(`Đã đặt webhook: ${url}`);
} else if (cmd === 'info') {
  const i = await callBot('getWebhookInfo');
  console.log(`url: ${i.url || '(chưa đặt)'}`);
  console.log(`đang chờ: ${i.pending_update_count}`);
  if (i.last_error_date) {
    console.log(`lỗi gần nhất: ${new Date(i.last_error_date * 1000).toISOString()} — ${i.last_error_message}`);
  }
} else if (cmd === 'delete') {
  await callBot('deleteWebhook', {});
  console.log('Đã gỡ webhook — bot ngừng nhận thanh toán.');
} else {
  console.log('Dùng: node scripts/telegram-webhook.mjs set | info | delete');
  process.exit(2);
}
