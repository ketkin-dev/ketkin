/**
 * Kiểm thử thử thách đăng nhập (src/challenges.js) và khóa IP cho giới hạn số lần gọi (src/ipKey.js).
 * Không cần server chạy. Chạy:
 *   BOT_TOKEN=x SESSION_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx ALLOWED_ORIGIN=http://x node scripts/test-challenges.mjs
 */

import { issueChallenge, useChallenge } from '../src/challenges.js';
import { ipKey } from '../src/ipKey.js';
import { rateLimit } from '../src/rateLimit.js';
import { config } from '../src/config.js';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}
const yes = () => true;
const no = () => false;

/* ---- nonce ---- */
{
  const c = issueChallenge('login');
  check('cấp nonce: 50 ký tự base64url, không có dấu chấm', /^[A-Za-z0-9_-]{50}$/.test(c.nonce) && c.expiresIn === config.challengeTtlSeconds);
  check('mục đích lạ → lỗi', issueChallenge('admin').error === 'purpose');
  check('dùng lần đầu, chữ ký đúng → được', useChallenge(c.nonce, 'login', yes));
  check('dùng lại → không', !useChallenge(c.nonce, 'login', yes));
}
{
  const c = issueChallenge('login');
  let called = 0;
  check('chữ ký sai → không', !useChallenge(c.nonce, 'login', () => (called++, false)));
  check('… và nonce vẫn còn dùng được với chữ ký đúng', useChallenge(c.nonce, 'login', yes));
  check('hàm kiểm chữ ký được gọi đúng 1 lần ở lần sai', called === 1);
}
{
  const c = issueChallenge('delete');
  let called = 0;
  check('nonce "delete" dùng để đăng nhập → không, không cần kiểm chữ ký', !useChallenge(c.nonce, 'login', () => (called++, true)) && called === 0);
  check('nonce "delete" dùng để xóa → được', useChallenge(c.nonce, 'delete', yes));
}
{
  const c = issueChallenge('register');
  const flip = (s, i) => s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
  const bad = [0, 1, 3, 8, 20, 30, 49].map((i) => flip(c.nonce, i));
  check('sửa 1 ký tự ở bất kỳ đâu → không', bad.every((n) => !useChallenge(n, 'register', yes)));
  check('chuỗi bịa / sai kiểu → không', [undefined, null, 42, '', 'khong-co', 'A'.repeat(50), c.nonce + 'A'].every((n) => !useChallenge(n, 'register', yes)));
  check('nonce gốc vẫn dùng được', useChallenge(c.nonce, 'register', yes));
}
{
  // hết hạn: giả đồng hồ chạy tới sau hạn
  const c = issueChallenge('login');
  const realNow = Date.now;
  Date.now = () => realNow() + (config.challengeTtlSeconds + 2) * 1000;
  const expired = !useChallenge(c.nonce, 'login', yes);
  Date.now = realNow;
  check('quá hạn → không', expired);
  check('… còn hạn thì được', useChallenge(c.nonce, 'login', yes));
}
{
  // cấp thật nhiều nonce không làm đầy gì: sau 200.000 lần vẫn cấp và dùng bình thường
  const before = process.memoryUsage().heapUsed;
  let last;
  const P = ['login', 'register', 'delete'];
  for (let i = 0; i < 200_000; i++) last = { p: P[i % 3], ...issueChallenge(P[i % 3]) };
  const grew = (process.memoryUsage().heapUsed - before) / 1024 / 1024;
  check('cấp 200.000 nonce rồi vẫn cấp / dùng được', !issueChallenge('login').error && useChallenge(last.nonce, last.p, yes), `heap +${grew.toFixed(1)} MB (rác chưa dọn)`);
}

/* ---- khóa IP ---- */
const cases = [
  ['1.2.3.4', '1.2.3.4'],
  ['::ffff:1.2.3.4', '1.2.3.4'],
  ['2001:db8:abcd:12:1:2:3:4', '2001:db8:abcd:12::/64'],
  ['2001:db8:abcd:12::99', '2001:db8:abcd:12::/64'],
  ['2001:DB8:ABCD:0012:ffff:ffff:ffff:ffff', '2001:db8:abcd:12::/64'],
  ['2001:db8:abcd:13::1', '2001:db8:abcd:13::/64'],
  ['2001:db8::', '2001:db8:0:0::/64'],
  ['fe80::1%eth0', 'fe80:0:0:0::/64'],
];
const wrong = cases.filter(([ip, want]) => ipKey(ip) !== want);
check('IPv4 giữ nguyên, IPv6 gộp theo /64', wrong.length === 0, wrong.map(([ip]) => `${ip} → ${ipKey(ip)}`).join(', '));
check('cùng /64 → cùng khóa, khác /64 → khác khóa', ipKey('2a01:4f9:c010:1::1') === ipKey('2a01:4f9:c010:1:dead:beef::7') && ipKey('2a01:4f9:c010:1::1') !== ipKey('2a01:4f9:c010:2::1'));
{
  // giới hạn số lần gọi: đổi địa chỉ trong cùng /64 không lách được, /64 khác thì đếm riêng
  const mw = rateLimit({ windowMs: 60_000, max: 5 });
  const call = (ip) => {
    let status = 200;
    const res = { setHeader() {}, status(s) { status = s; return { json() {} }; } };
    mw({ ip, method: 'POST', baseUrl: '/api/auth', route: { path: '/challenge' } }, res, () => {});
    return status;
  };
  const same = Array.from({ length: 6 }, (_, i) => call(`2a01:4f9:c010:7::${(i + 1).toString(16)}`));
  check('6 địa chỉ khác nhau cùng 1 dải /64, mức 5 → lần 6 bị 429', same.slice(0, 5).every((s) => s === 200) && same[5] === 429, same.join(','));
  check('dải /64 khác vẫn gọi được', call('2a01:4f9:c010:8::1') === 200);
}
check('rỗng / thiếu → chuỗi rỗng', ipKey('') === '' && ipKey(undefined) === '');

console.log(failed ? `\n${failed} kiểm tra SAI` : '\nTất cả đúng.');
process.exit(failed ? 1 : 0);
