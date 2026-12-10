/**
 * Gói dung lượng (miễn phí / Plus / Pro), đơn mua và thanh toán Telegram Stars.
 *
 * Lưu trên đĩa, mỗi thứ 1 file JSON nhỏ (giống store.js — không thêm DB):
 *   data/plans/<acct>.json       { plus: { until }, pro: { until } }     (epoch ms)
 *   data/orders/<payload>.json   { acct, product, stars, at, sub, paid }  — payload ngẫu nhiên,
 *                                gửi kèm hóa đơn; gói tháng (định kỳ) giữ lại để gia hạn tìm được
 *                                tài khoản, gói một lần xóa ngay khi trả xong.
 *   data/payments/<sha256(charge)>.json  { charge, user, acct, product, stars, at, refunded }
 *
 * Quyền riêng tư: chỉ tài khoản ĐÃ TRẢ TIỀN mới có bản ghi nối tài khoản ↔ ID Telegram người
 * trả (payments/) — Telegram cần đúng ID + mã giao dịch để hoàn tiền. Tài khoản miễn phí không
 * có gì mới. Nội dung két vẫn mã hóa, không liên quan tới gói. Xóa két thì bản ghi thanh toán
 * được giữ (để hoàn tiền) nhưng gỡ mã tài khoản ra (deletePlanData).
 *
 * Mỗi lần trả tiền CỘNG THÊM thời hạn cho đúng gói đó (tháng 30 ngày, năm 365 ngày). Có cả Plus
 * lẫn Pro thì dùng gói cao hơn; gói kia vẫn đếm ngược, không mất.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { isValidAccountId } from './identity.js';
import { listBlobs } from './blobStore.js';
import { withAccountLock } from './store.js';

const DAY = 86_400_000;
export const PERIOD_MS = { day: DAY, month: 30 * DAY, year: 365 * DAY };
/** Telegram chỉ cho chu kỳ định kỳ 30 ngày. */
export const SUBSCRIPTION_PERIOD_SECONDS = 30 * 86400;
/** Đơn chưa trả quá hạn này thì bỏ (link hóa đơn cũ không trả được nữa). */
export const ORDER_TTL_MS = 7 * DAY;
/** File nhỏ hơn ngần này không bao giờ bị khóa: ảnh thu nhỏ, ghi chú đính kèm… chiếm không đáng kể. */
export const LOCK_MIN_BYTES = 256 * 1024;

const PLAN_RANK = { free: 0, plus: 1, pro: 2 };
const PAYLOAD_RE = /^[0-9a-f]{32}$/;

/* ------------------------------ sản phẩm ------------------------------ */

export function products() {
  const p = config.billing.prices;
  const list = [
    { id: 'plus-month', plan: 'plus', period: 'month', stars: p.plusMonth },
    { id: 'plus-year', plan: 'plus', period: 'year', stars: p.plusYear },
    { id: 'pro-month', plan: 'pro', period: 'month', stars: p.proMonth },
    { id: 'pro-year', plan: 'pro', period: 'year', stars: p.proYear },
  ];
  if (config.billing.testProduct) list.push({ id: 'test-day', plan: 'plus', period: 'day', stars: 1 });
  return list.filter((x) => Number.isSafeInteger(x.stars) && x.stars > 0);
}

export function productById(id) {
  return products().find((x) => x.id === id) ?? null;
}

export function planBytes(plan) {
  if (plan === 'pro') return config.billing.proBytes;
  if (plan === 'plus') return config.billing.plusBytes;
  return config.maxVaultBytesPerUser;
}

/** Gói đang có hiệu lực: gói cao nhất còn hạn. */
export function effectivePlan(record, now = Date.now()) {
  let best = { plan: 'free', until: 0 };
  for (const plan of ['plus', 'pro']) {
    const until = Number(record?.[plan]?.until) || 0;
    if (until > now && PLAN_RANK[plan] > PLAN_RANK[best.plan]) best = { plan, until };
  }
  return best;
}

/* ------------------------------ lưu trữ ------------------------------ */

function dir(name) {
  return path.join(config.dataDir, name);
}

function planPath(acct) {
  if (!isValidAccountId(acct)) throw new Error('account_id khong hop le');
  return path.join(dir('plans'), `${acct}.json`);
}

function orderPath(payload) {
  if (!PAYLOAD_RE.test(payload)) throw new Error('payload khong hop le');
  return path.join(dir('orders'), `${payload}.json`);
}

function paymentPath(charge) {
  if (typeof charge !== 'string' || !charge || charge.length > 256) throw new Error('charge id khong hop le');
  return path.join(dir('payments'), `${crypto.createHash('sha256').update(charge).digest('hex')}.json`);
}

async function readJson(p) {
  try {
    return JSON.parse(await fs.readFile(p, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

async function writeJson(p, value) {
  await fs.mkdir(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value));
  await fs.rename(tmp, p);
}

export const getPlanRecord = async (acct) => (await readJson(planPath(acct))) ?? {};
export const getOrder = async (payload) => (PAYLOAD_RE.test(String(payload)) ? readJson(orderPath(payload)) : null);
export const getPayment = (charge) => readJson(paymentPath(charge));

async function readDirJson(name) {
  let names;
  try {
    names = await fs.readdir(dir(name));
  } catch {
    return [];
  }
  const out = [];
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const p = path.join(dir(name), n);
    const value = await readJson(p).catch(() => null);
    if (value) out.push({ p, value });
  }
  return out;
}

/**
 * Xóa tài khoản: bỏ bản ghi gói và mọi đơn của tài khoản (gói tháng gia hạn về sau chỉ còn là
 * giao dịch lạ, không tạo lại gì). Bản ghi thanh toán GIỮ LẠI vì Telegram cần mã giao dịch + ID
 * người trả để hoàn tiền / xử lý khiếu nại, nhưng XÓA liên kết tới tài khoản.
 * Trả về các gói tháng còn đang tự gia hạn ({user, charge}) để gọi Telegram hủy.
 */
export async function deletePlanData(acct) {
  const subs = new Map();
  for (const { p, value } of await readDirJson('orders')) {
    if (value.acct === acct) await fs.rm(p, { force: true });
  }
  for (const { p, value } of await readDirJson('payments')) {
    if (value.acct !== acct) continue;
    const product = productFromId(value.product);
    if (product?.period === 'month' && !value.refunded && value.user && value.charge) {
      const prev = subs.get(product.id);
      if (!prev || value.at > prev.at) subs.set(product.id, { user: value.user, charge: value.charge, at: value.at });
    }
    await writeJson(p, { ...value, acct: null });
  }
  await fs.rm(planPath(acct), { force: true });
  return [...subs.values()].map(({ user, charge }) => ({ user, charge }));
}

/* ------------------------- hạn mức + khóa phần vượt ------------------------- */

/**
 * Trạng thái dung lượng. File (blob) xếp theo lúc tải lên, cũ trước: cộng dồn tới hạn mức của
 * gói đang có thì mở được; phần sau đó bị KHÓA (vẫn nằm nguyên, chỉ không tải về được) — trừ
 * file nhỏ (LOCK_MIN_BYTES). Xóa bớt hoặc gia hạn thì tự mở lại; không bao giờ tự xóa.
 */
export async function storageState(acct, now = Date.now()) {
  const record = await getPlanRecord(acct);
  const eff = effectivePlan(record, now);
  const quota = planBytes(eff.plan);
  const blobs = (await listBlobs(acct)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  let used = 0;
  let lockedBytes = 0;
  const locked = new Set();
  for (const b of blobs) {
    used += b.size;
    if (used > quota && b.size > LOCK_MIN_BYTES) {
      locked.add(b.id);
      lockedBytes += b.size;
    }
  }
  return { record, plan: eff.plan, until: eff.until, quota, used, locked, lockedBytes };
}

/* ------------------------------ đơn mua ------------------------------ */

export async function createOrder(acct, product) {
  const payload = crypto.randomBytes(16).toString('hex');
  const order = {
    acct,
    product: product.id,
    stars: product.stars,
    sub: product.period === 'month',
    at: Date.now(),
    paid: false,
  };
  await writeJson(orderPath(payload), order);
  return { payload, order };
}

/** Kiểm đơn lúc Telegram hỏi trước khi trừ Stars. Trả '' nếu được, hoặc lý do từ chối. */
export async function checkOrder(payload, currency, amount, now = Date.now()) {
  const order = await getOrder(payload);
  if (!order) return 'order not found';
  if (order.paid) return 'order already paid';
  if (now - order.at > ORDER_TTL_MS) return 'order expired';
  if (currency !== 'XTR' || amount !== order.stars) return 'amount mismatch';
  if (!productById(order.product)) return 'product unavailable';
  try {
    await fs.access(path.join(config.dataDir, 'accounts', `${order.acct}.json`));
  } catch {
    return 'account gone';
  }
  return '';
}

/**
 * Ghi nhận 1 lần trả tiền (kể cả lần gia hạn tự động của gói tháng). Gọi lại với cùng mã
 * giao dịch thì không cộng lần nữa (Telegram có thể gửi lại webhook).
 * Trả { status: 'applied' | 'duplicate' | 'orphan', plan?, until? }.
 */
export async function recordPayment({ payload, charge, user, currency, amount, now = Date.now() }) {
  if (await getPayment(charge)) return { status: 'duplicate' };
  const order = await getOrder(payload);
  const base = { charge, user, product: order?.product ?? null, stars: amount, currency, at: now, refunded: false };
  // gói / thời hạn lấy theo mã sản phẩm trong đơn (và số Stars đã chốt lúc tạo đơn) — bảng giá
  // có đổi hay sản phẩm bị tắt sau đó thì lần gia hạn vẫn đúng thứ người mua đã chọn
  const product = order ? productFromId(order.product) : null;
  if (!order || !product?.plan || currency !== 'XTR' || amount !== order.stars) {
    // không khớp đơn nào: vẫn lưu để chủ dự án thấy và hoàn tiền
    await writeJson(paymentPath(charge), { ...base, acct: order?.acct ?? null, orphan: true });
    return { status: 'orphan' };
  }
  return withAccountLock(order.acct, async () => {
    if (await getPayment(charge)) return { status: 'duplicate' };
    const record = await getPlanRecord(order.acct);
    const cur = Number(record[product.plan]?.until) || 0;
    const until = Math.max(now, cur) + PERIOD_MS[product.period];
    record[product.plan] = { until };
    await writeJson(planPath(order.acct), record);
    await writeJson(paymentPath(charge), { ...base, acct: order.acct });
    if (order.sub) {
      if (!order.paid) await writeJson(orderPath(payload), { ...order, paid: true });
    } else {
      await fs.rm(orderPath(payload), { force: true });
    }
    return { status: 'applied', plan: product.plan, until, acct: order.acct };
  });
}

/** Sản phẩm suy ra từ mã (khi giá đã bị tắt trong cấu hình nhưng đơn cũ vẫn còn). */
function productFromId(id) {
  const m = /^(plus|pro)-(month|year)$/.exec(String(id));
  if (m) return { id, plan: m[1], period: m[2] };
  if (id === 'test-day') return { id, plan: 'plus', period: 'day' };
  return null;
}

/** Hoàn tiền: trừ lại đúng thời hạn lần trả đó đã cộng (không xuống dưới "bây giờ"). */
export async function recordRefund(charge, now = Date.now()) {
  const pay = await getPayment(charge);
  if (!pay) return { status: 'unknown' };
  if (pay.refunded) return { status: 'duplicate' };
  const product = productFromId(pay.product);
  if (!pay.acct || !product) {
    await writeJson(paymentPath(charge), { ...pay, refunded: now });
    return { status: 'marked' };
  }
  return withAccountLock(pay.acct, async () => {
    const record = await getPlanRecord(pay.acct);
    const cur = Number(record[product.plan]?.until) || 0;
    if (cur > now) {
      record[product.plan] = { until: Math.max(now, cur - PERIOD_MS[product.period]) };
      try {
        await writeJson(planPath(pay.acct), record);
      } catch {
        /* tài khoản đã xóa */
      }
    }
    await writeJson(paymentPath(charge), { ...pay, refunded: now });
    return { status: 'applied', acct: pay.acct };
  });
}

/** Dọn đơn chưa trả quá hạn và đơn định kỳ đã hết hạn lâu. Gọi định kỳ. */
export async function sweepOrders(now = Date.now()) {
  let names;
  try {
    names = await fs.readdir(dir('orders'));
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const p = path.join(dir('orders'), name);
    const order = await readJson(p).catch(() => null);
    if (!order) continue;
    let stale = !order.paid && now - order.at > ORDER_TTL_MS;
    if (order.paid && order.sub) {
      // gói tháng: còn giữ để gia hạn tìm được tài khoản; hết hạn quá 60 ngày thì coi như đã hủy
      const rec = isValidAccountId(order.acct) ? await getPlanRecord(order.acct).catch(() => ({})) : {};
      const plan = productFromId(order.product)?.plan;
      const until = Number(rec?.[plan]?.until) || 0;
      stale = now - Math.max(until, order.at) > 60 * DAY;
    }
    if (stale) {
      await fs.rm(p, { force: true });
      removed++;
    }
  }
  return removed;
}
