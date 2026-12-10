import { config } from './config.js';
import { ipKey } from './ipKey.js';

/**
 * Hạn mức tải lên mỗi ngày (giờ UTC) cho tài khoản gói miễn phí: một mức chung cho cả server
 * và một mức cho mỗi IP (IPv6 tính theo /64). Đếm trong RAM, sang ngày mới thì đặt lại.
 * Lượt tải hỏng / bị từ chối được trả lại phần đã tính.
 */
let day = '';
let all = 0;
let byIp = new Map();

function today(now = Date.now()) {
  const d = new Date(now).toISOString().slice(0, 10);
  if (d !== day) {
    day = d;
    all = 0;
    byIp = new Map();
  }
}

/** Một lượt tải: charge(n) tính thêm n byte, → null nếu còn trong hạn mức, hoặc [status, body] để từ chối. */
export function uploadBudget(req, plan) {
  const ip = ipKey(req.ip);
  const exempt = plan !== 'free';
  let charged = 0;
  let chargedDay = '';
  const capAll = config.uploadDailyBytes;
  const capIp = config.uploadDailyBytesPerIp;

  return {
    /** Còn đủ chỗ cho thêm `n` byte hay không (không tính vào hạn mức). */
    fits(n) {
      if (exempt) return null;
      today();
      if (capAll > 0 && all + n > capAll) return [507, { error: 'server tam het cho', code: 'SERVER_FULL' }];
      if (capIp > 0 && (byIp.get(ip) ?? 0) + n > capIp) {
        return [429, { error: 'qua han muc tai len trong ngay', code: 'DAILY_LIMIT' }];
      }
      return null;
    },
    charge(n) {
      if (exempt || n <= 0) return null;
      const why = this.fits(n);
      if (why) return why;
      if (chargedDay !== day) {
        chargedDay = day;
        charged = 0;
      }
      all += n;
      byIp.set(ip, (byIp.get(ip) ?? 0) + n);
      charged += n;
      return null;
    },
    /** Trả lại toàn bộ phần đã tính của lượt này (tải hỏng / bị từ chối). */
    refund() {
      if (!charged || chargedDay !== day) return;
      all = Math.max(0, all - charged);
      const left = (byIp.get(ip) ?? 0) - charged;
      if (left > 0) byIp.set(ip, left);
      else byIp.delete(ip);
      charged = 0;
    },
  };
}

/** Chỉ cho test. */
export function _resetUploadBudget() {
  day = '';
  today();
}
