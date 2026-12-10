/**
 * Đặt / xem / gỡ webhook của bot (nhận thanh toán Stars). Chạy trên VPS, bằng root:
 *
 *   cd /opt/ketkin/app/server && node scripts/telegram-webhook.mjs set     # đặt webhook + lệnh bot
 *   node scripts/telegram-webhook.mjs info                                  # xem trạng thái
 *   node scripts/telegram-webhook.mjs delete                                # gỡ (ngừng nhận)
 *   node scripts/telegram-webhook.mjs profile                               # mô tả bot, tiếng Anh + tiếng Việt
 *
 * Đọc cấu hình từ /etc/ketkin/server.env (đổi bằng ENV_FILE=...). Không in token hay bí mật.
 * set cần trong env: PAYMENTS_ENABLED=1, TELEGRAM_WEBHOOK_SECRET, API_ORIGIN. profile chỉ cần BOT_TOKEN.
 */

import dotenv from 'dotenv';

dotenv.config({ path: process.env.ENV_FILE || '/etc/ketkin/server.env' });
const { config } = await import('../src/config.js');
const { callBot } = await import('../src/telegramBot.js');

const cmd = process.argv[2];

/**
 * Mô tả bot theo ngôn ngữ: bản tiếng Anh là mặc định (ai dùng Telegram ngôn ngữ khác cũng thấy),
 * bản tiếng Việt cho người dùng Telegram tiếng Việt.
 *   short: dòng giới thiệu trên trang hồ sơ bot (tối đa 120 ký tự)
 *   intro: "Bot này làm được gì?" — hiện khi mở chat với bot lần đầu (tối đa 512 ký tự)
 */
const PARA = '\n\n'; // giữa các đoạn

function profileTexts() {
  const gb = Math.round(config.maxVaultBytesPerUser / 1024 ** 3);
  return {
    en: {
      short: 'End-to-end encrypted vault: notes, passwords, files. Only you can open it. ketkin.app',
      intro: [
        'KetKin — a private vault inside Telegram.',
        'Notes, passwords, 2FA codes, photos, videos and documents are encrypted on your device before they are saved. ' +
          'The server only keeps ciphertext: nobody can read it, not even us. Only your 12 recovery words open the vault.',
        `Free ${gb}GB. Tap the app button next to the message box, or visit ketkin.app.`,
        'Open source: github.com/ketkin-dev/ketkin',
      ].join(PARA),
    },
    vi: {
      short: 'Két mã hóa đầu-cuối: ghi chú, mật khẩu, file. Chỉ bạn mở được. ketkin.app',
      intro: [
        'KetKin — két riêng tư trong Telegram.',
        'Ghi chú, mật khẩu, mã 2 lớp (2FA), ảnh, video, tài liệu được mã hóa ngay trên máy bạn trước khi lưu. ' +
          'Server chỉ giữ bản đã mã hóa: không ai đọc được, kể cả chúng tôi. Chỉ 12 từ khóa của bạn mở được két.',
        `Miễn phí ${gb}GB. Bấm nút mở app cạnh ô nhập tin, hoặc vào ketkin.app.`,
        'Mã nguồn mở: github.com/ketkin-dev/ketkin',
      ].join(PARA),
    },
  };
}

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
} else if (cmd === 'profile') {
  const texts = profileTexts();
  for (const [lang, t] of Object.entries(texts)) {
    if ([...t.short].length > 120) throw new Error(`Mô tả ngắn (${lang}) dài quá 120 ký tự.`);
    if ([...t.intro].length > 512) throw new Error(`Intro (${lang}) dài quá 512 ký tự.`);
  }
  // language_code rỗng = bản mặc định (tiếng Anh)
  for (const [lang, t] of Object.entries(texts)) {
    const language_code = lang === 'en' ? '' : lang;
    await callBot('setMyShortDescription', { short_description: t.short, language_code });
    await callBot('setMyDescription', { description: t.intro, language_code });
  }
  const check = await callBot('getMyShortDescription', { language_code: 'vi' });
  console.log('Đã đặt mô tả bot (mặc định tiếng Anh + tiếng Việt).');
  console.log(`Bản tiếng Việt trên Telegram: ${check.short_description}`);
} else {
  console.log('Dùng: node scripts/telegram-webhook.mjs set | info | delete | profile');
  process.exit(2);
}
