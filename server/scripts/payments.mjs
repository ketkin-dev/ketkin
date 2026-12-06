/**
 * Xem giao dịch Stars và hoàn tiền. Chạy trên VPS, bằng root:
 *
 *   cd /opt/ketkin/app/server && node scripts/payments.mjs list           # 30 giao dịch gần nhất
 *   node scripts/payments.mjs refund <mã giao dịch>                       # hoàn tiền 1 giao dịch
 *
 * Danh sách KHÔNG in ID Telegram người trả hay mã tài khoản — chỉ mã giao dịch, gói, số Stars,
 * ngày. Hoàn tiền: Telegram trả Stars lại cho người mua, server trừ lại thời hạn lần đó đã cộng.
 * Đọc cấu hình từ /etc/ketkin/server.env (đổi bằng ENV_FILE=...).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: process.env.ENV_FILE || '/etc/ketkin/server.env' });
// server.env trên VPS thường không ghi DATA_DIR (systemd đặt riêng cho dịch vụ) → mặc định đúng chỗ
// dịch vụ ghi, giống backup.sh / audit-vps.sh; KHÔNG để rơi về ./data (thư mục khác, số sai).
if (!process.env.DATA_DIR) process.env.DATA_DIR = process.env.KETKIN_DATA_DIR || '/opt/ketkin/data';
const { config } = await import('../src/config.js');
const { callBot } = await import('../src/telegramBot.js');
const { getPayment, recordRefund } = await import('../src/plans.js');

const [cmd, arg] = process.argv.slice(2);

if (cmd === 'list') {
  const dir = path.join(config.dataDir, 'payments');
  let names = [];
  try {
    names = (await fs.readdir(dir)).filter((n) => n.endsWith('.json'));
  } catch {
    /* chưa có giao dịch */
  }
  const rows = [];
  for (const n of names) {
    try {
      rows.push(JSON.parse(await fs.readFile(path.join(dir, n), 'utf8')));
    } catch {
      /* file hỏng: bỏ qua */
    }
  }
  rows.sort((a, b) => b.at - a.at);
  let total = 0;
  for (const p of rows.slice(0, 30)) {
    const state = p.refunded ? 'ĐÃ HOÀN' : p.orphan ? 'KHÔNG KHỚP ĐƠN' : '';
    console.log(`${new Date(p.at).toISOString().slice(0, 16)}  ${String(p.product ?? '?').padEnd(10)} ${String(p.stars).padStart(5)} ⭐  ${p.charge}  ${state}`);
  }
  for (const p of rows) if (!p.refunded) total += Number(p.stars) || 0;
  console.log(`\n${rows.length} giao dịch, chưa hoàn: ${total} ⭐`);
} else if (cmd === 'refund' && arg) {
  const pay = await getPayment(arg);
  if (!pay) throw new Error('Không thấy giao dịch này (xem: node scripts/payments.mjs list).');
  if (pay.refunded) {
    console.log('Giao dịch này đã hoàn trước đó.');
  } else {
    if (!pay.user) throw new Error('Giao dịch không có ID người trả — không hoàn qua Bot API được.');
    await callBot('refundStarPayment', { user_id: pay.user, telegram_payment_charge_id: pay.charge });
    const r = await recordRefund(pay.charge);
    console.log(`Đã hoàn ${pay.stars} ⭐ (${pay.product}). Server: ${r.status}.`);
  }
} else {
  console.log('Dùng: node scripts/payments.mjs list | refund <mã giao dịch>');
  process.exit(2);
}
