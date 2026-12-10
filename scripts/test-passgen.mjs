/**
 * Kiểm thử tạo mật khẩu (src/lib/passgen.ts). Chạy:  node scripts/test-passgen.mjs   (Node ≥ 23)
 */
import {
  WORDS_VI as WORDS, WORDS_EN, randomInt, generatePhrase, phraseBits, phraseDefault, generateRandom, randomBits, strengthLevel, RANDOM_DEFAULT,
} from '../src/lib/passgen.ts';
const PHRASE_DEFAULT = phraseDefault('vi');

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}

// ---------------- danh sách từ ----------------
check('đủ nhiều từ (≥ 700)', WORDS.length >= 700, String(WORDS.length));
check('chỉ chữ thường a–z, dài 1–7', WORDS.every((w) => /^[a-z]{1,7}$/.test(w)));
check('không trùng', new Set(WORDS).size === WORDS.length);
const BANNED = ['cac', 'lon', 'deo', 'du', 'dit', 'buoi', 'cu', 'dai', 'di', 'dam', 'chim', 'vu', 'ngu', 'nung', 'bim', 'ia', 'cut', 'gay', 'bu'];
check('không có từ tục / khó nghe', BANNED.every((b) => !WORDS.includes(b)), BANNED.filter((b) => WORDS.includes(b)).join(','));

// ---------------- chọn đều ----------------
check('randomInt trong khoảng', Array.from({ length: 2000 }, () => randomInt(7)).every((x) => x >= 0 && x < 7));
const counts = new Array(10).fill(0);
for (let i = 0; i < 100000; i++) counts[randomInt(10)]++;
check('randomInt gần đều (mỗi số 9–11 %)', counts.every((c) => c > 9000 && c < 11000), counts.join(' '));
let threw = false;
try { randomInt(0); } catch { threw = true; }
check('randomInt(0) báo lỗi', threw);

// ---------------- cụm từ ----------------
const p = generatePhrase(PHRASE_DEFAULT, 'vi');
const parts = p.split('-');
check('mặc định: 5 từ + 2 số', parts.length === 6 && /^\d\d$/.test(parts[5]), p);
check('viết hoa chữ đầu', /^[A-Z]/.test(p));
check('các từ lấy từ danh sách', parts.slice(0, 5).every((w) => WORDS.includes(w.toLowerCase())));
check('có chữ hoa + số + ký tự đặc biệt (qua luật của đa số trang)', /[A-Z]/.test(p) && /\d/.test(p) && /-/.test(p));
const p3 = generatePhrase({ words: 3, capitalize: false, digits: false }, 'vi');
check('3 từ, không hoa, không số', p3.split('-').length === 3 && p3 === p3.toLowerCase() && !/\d/.test(p3), p3);
check('giới hạn 3–8 từ', generatePhrase({ words: 20, capitalize: false, digits: false }, 'vi').split('-').length === 8 && generatePhrase({ words: 1, capitalize: false, digits: false }, 'vi').split('-').length === 3);
const many = new Set(Array.from({ length: 500 }, () => generatePhrase(PHRASE_DEFAULT, 'vi')));
check('500 lần không trùng', many.size === 500);
const bitsP = phraseBits(PHRASE_DEFAULT, 'vi');
check('mặc định ≥ 50 bit', bitsP >= 50, bitsP.toFixed(1));

// ---------------- tiếng Anh ----------------
const EN_DEFAULT = phraseDefault('en');
const pe = generatePhrase(EN_DEFAULT, 'en');
const pep = pe.split('-');
check('tiếng Anh: bộ 2048 từ BIP39', WORDS_EN.length === 2048 && WORDS_EN.every((w) => /^[a-z]{3,8}$/.test(w)));
check('tiếng Anh mặc định: 4 từ + 2 số, từ trong bộ BIP39', pep.length === 5 && /^\d\d$/.test(pep[4]) && pep.slice(0, 4).every((w) => WORDS_EN.includes(w.toLowerCase())), pe);
check('tiếng Anh mặc định ≥ 50 bit', phraseBits(EN_DEFAULT, 'en') >= 50, phraseBits(EN_DEFAULT, 'en').toFixed(1));
check('tiếng Việt không lẫn từ tiếng Anh', generatePhrase(PHRASE_DEFAULT, 'vi').split('-').slice(0, 5).every((w) => WORDS.includes(w.toLowerCase())));

// ---------------- ký tự ngẫu nhiên ----------------
const r = generateRandom(RANDOM_DEFAULT);
check('mặc định dài 16', r.length === 16, r);
for (let i = 0; i < 300; i++) {
  const s = generateRandom(RANDOM_DEFAULT);
  if (!(/[a-z]/.test(s) && /[A-Z]/.test(s) && /[2-9]/.test(s) && /[!@#$%^&*\-_=+?]/.test(s))) { check('đủ 4 loại ký tự', false, s); break; }
  if (/[0O1lIo]/.test(s)) { check('không có ký tự dễ nhầm', false, s); break; }
  if (i === 299) check('300 lần: đủ 4 loại, không ký tự dễ nhầm (0 O o 1 l I)', true);
}
const onlyLower = generateRandom({ length: 12, upper: false, digits: false, symbols: false });
check('chỉ chữ thường', /^[a-z]{12}$/.test(onlyLower), onlyLower);
check('giới hạn 8–64', generateRandom({ ...RANDOM_DEFAULT, length: 3 }).length === 8 && generateRandom({ ...RANDOM_DEFAULT, length: 999 }).length === 64);
const bitsR = randomBits(RANDOM_DEFAULT);
check('16 ký tự ≈ 95 bit', bitsR > 90 && bitsR < 100, bitsR.toFixed(1));

// ---------------- nhãn ----------------
check('nhãn độ mạnh', strengthLevel(45) === 'fair' && strengthLevel(55) === 'strong' && strengthLevel(80) === 'very-strong');

console.log(`\nVí dụ: ${generatePhrase(EN_DEFAULT, 'en')}  ${generatePhrase(PHRASE_DEFAULT, 'vi')}  (${bitsP.toFixed(0)} bit, ${WORDS.length} từ)   ${generateRandom(RANDOM_DEFAULT)}`);
console.log(failed ? `\n${failed} bước SAI` : 'Tất cả đều đúng.');
process.exit(failed ? 1 : 0);
