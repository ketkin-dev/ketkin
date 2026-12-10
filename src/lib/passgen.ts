/**
 * Tạo mật khẩu ngay trên máy (crypto.getRandomValues, chọn đều — bỏ mẫu lệch), không gửi đi đâu.
 *
 * 2 kiểu:
 *   - cụm từ dễ nhớ: từ bốc ngẫu nhiên + 2 chữ số, theo ngôn ngữ đang dùng — tiếng Việt không dấu
 *     (vd "Meo-tra-sua-may-bay-47") hoặc tiếng Anh (bộ 2048 từ BIP39 — cùng bộ với 12 từ khóa,
 *     vd "Orbit-candle-jazz-river-47")
 *     (viết hoa chữ đầu + số + dấu "-" → qua được luật "có chữ hoa / số / ký tự đặc biệt" của đa số
 *     trang). Mạnh vì TỪ ĐƯỢC BỐC NGẪU NHIÊN, không phải vì từ lạ.
 *   - ký tự ngẫu nhiên: bỏ ký tự dễ nhầm (0 O o 1 l I), mỗi loại đã chọn có ít nhất 1 ký tự.
 *
 * Không có DOM: chạy được cả trong Node (scripts/test-passgen.mjs).
 */

import { wordlist as BIP39_EN } from '@scure/bip39/wordlists/english';

export type PhraseLang = 'vi' | 'en';

/**
 * Âm tiết tiếng Việt thông dụng, viết không dấu, chữ thường. Đã bỏ các từ không dấu dễ đọc thành
 * từ tục / khó nghe. Thêm / bớt từ là đổi độ mạnh: entropy tính theo đúng số từ thực có.
 */
const WORDS_RAW = `
a ai am an ang anh ao au ay ac ach ap at em en eo et ech im in inh it ich iu oi om on ong op ot oc oan oanh ui um un ung up ut uc uong uoc uyen uyet yen yeu oa oai
ba bac bach bai ban bang banh bao bat bay bap be bem ben beo bep bet bi bia bien binh bit bich bo boc boi bon bong bot bua bui bun bung buom buon buong buc but buoc
ca cai cam can cang canh cao cat cau cay cap co coc coi con cong cot cua cuc cui cum cung cuoc cuoi cuon cuong cuu
cha chac chai cham chan chang chanh chao chat chau chay chap che chen cheo chi chia chiec chien chin chinh chit chiu cho choi chon chong chot chu chua chuc chui chum chun chung chuoi chuong chuot chut chuyen
da dan dang danh dao dat dau day de dem den dep det dia dich diem dieu dinh do doc doi don dong dua duc dung duoc duong duoi duyen
ga gac gai gan gang ganh gao gat gau gap ghe ghen ghi gia giac giai gian giang gianh giao giay gio gioi gion gieo giua giu giun giuong go goc goi gom gon gong gu gui guong
ha hac hai ham han hang hanh hao hat hau hay hap he hen heo hep hi hien hieu hinh hit ho hoa hoai hoan hoang hoc hoi hom hon hong hop hot hu hua hui hung huong huu huyen huynh
ke kem ken keo ket keu ki kia kich kiem kien kieu kim kinh ky
kha khac khai kham khan khang khanh khao khat khau khay khe khen kheo khi khia khiem khien khinh kho khoa khoai khoan khoang khoe khoi khom khong khu khung khuon khuya
la lac lai lam lan lang lanh lao lat lau lay lap le lem len leo lech li lia lich lien lieu lim linh lo loa loai loan loang loc loi lom long lop lot lu lua luc lui lun lung luoi luon luong luot luu ly
ma mac mai mam man mang manh mao mat mau may me mem men meo met mi mia mien mieng mieu min minh mit mo moc moi mon mong mot mu mua muc mui mun mung muoi muon muong muop muot my
na nai nam nan nang nao nap nau nay ne nem nen neo net ni niem nien ninh no noi nom non nong nu nua nui nuoc nuoi nut
nga ngai ngan ngang ngao ngay nghe nghi nghia nghiem nghien nghieng ngo ngoai ngoan ngoc ngoi ngon ngong ngot ngua nguoi nguon nguyen
nha nhac nhai nhan nhang nhanh nhat nhau nhay nhe nhen nheo nhi nhieu nhin nhip nho nhom nhon nhuom nhu
pha phai pham phan phang phao phat phap phe phen phia phim phong pho phoi phu phuc phung phuong phut
qua quai quan quang quanh quat quay que quen queo quoc quy quyen quyet
ra rac rai ram ran rang ranh rao rau ray re rem ren reo ret ri rieng rinh ro roi rom rong rot ru rua rung ruoc ruoi ruong ruot ruou
sa sac sach sai sam san sang sanh sao sat sau say sap se sen set so soi son song sot su sua suc sui suoi suong suot
ta tac tai tam tan tang tanh tao tat tau tay tap te tem ten teo tet ti tia tich tiec tiem tien tieu tim tin tinh tit to toa toan toc toi tom ton tong tot tu tua tuc tui tum tung tuoi tuong tuot tuyen tuyet ty
tha thac thai tham than thang thanh thao that thau thay thap the them then theo thep thi thia thich thiem thien thieu thim thinh tho thoa thoai thoang thoc thoi thom thon thong thot thu thua thuc thui thung thuoc thuong thuy thuyen
tra trac trai tram tran trang tranh trao trat trau tray tre trem tren treo tri trich trieu trinh tro troi tron trong tru trua truc trui trung truoc truong truyen
va vac vai van vang vanh vao vat vay ve vem ven veo vet vi via vien viet vinh vit vo voi von vong vot vua vui vung vuon vuong vuot
xa xac xach xai xam xan xanh xao xay xe xem xen xeo xep xi xich xiem xin xinh xiu xo xoa xoai xoan xoay xoc xoi xom xong xu xuan xuat xuc xui xuong xuyen
`;

export const WORDS_VI: readonly string[] = [...new Set(WORDS_RAW.split(/\s+/).filter(Boolean))];
export const WORDS_EN: readonly string[] = BIP39_EN;

function wordsOf(lang: PhraseLang): readonly string[] {
  return lang === 'en' ? WORDS_EN : WORDS_VI;
}

/** Số nguyên đều trong [0, n) — loại các giá trị rơi vào phần dư để không lệch. */
export function randomInt(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new Error('bad range');
  const limit = Math.floor(2 ** 32 / n) * n;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a);
  while (a[0] >= limit);
  return a[0] % n;
}

export interface PhraseOptions {
  words: number; // 3–8
  capitalize: boolean; // viết hoa chữ đầu
  digits: boolean; // thêm 2 chữ số cuối
}

/** Mặc định: đủ số từ để ≥ 50 bit — tiếng Việt 5 từ (757 từ), tiếng Anh 4 từ (2048 từ). */
export function phraseDefault(lang: PhraseLang): PhraseOptions {
  return { words: lang === 'en' ? 4 : 5, capitalize: true, digits: true };
}

export function generatePhrase(o: PhraseOptions, lang: PhraseLang): string {
  const words = wordsOf(lang);
  const n = Math.min(8, Math.max(3, Math.round(o.words)));
  const parts = Array.from({ length: n }, () => words[randomInt(words.length)]);
  if (o.capitalize) parts[0] = parts[0][0].toUpperCase() + parts[0].slice(1);
  if (o.digits) parts.push(String(randomInt(100)).padStart(2, '0'));
  return parts.join('-');
}

export function phraseBits(o: PhraseOptions, lang: PhraseLang): number {
  const n = Math.min(8, Math.max(3, Math.round(o.words)));
  return n * Math.log2(wordsOf(lang).length) + (o.digits ? Math.log2(100) : 0);
}

const LOWER = 'abcdefghijkmnpqrstuvwxyz'; // không có l, o
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // không có I, O
const DIGITS = '23456789'; // không có 0, 1
const SYMBOLS = '!@#$%^&*-_=+?';

export interface RandomOptions {
  length: number; // 8–64
  upper: boolean;
  digits: boolean;
  symbols: boolean;
}

export const RANDOM_DEFAULT: RandomOptions = { length: 16, upper: true, digits: true, symbols: true };

function classes(o: RandomOptions): string[] {
  return [LOWER, ...(o.upper ? [UPPER] : []), ...(o.digits ? [DIGITS] : []), ...(o.symbols ? [SYMBOLS] : [])];
}

export function generateRandom(o: RandomOptions): string {
  const len = Math.min(64, Math.max(8, Math.round(o.length)));
  const sets = classes(o);
  const all = sets.join('');
  // bốc đều trên cả bộ ký tự; thiếu loại nào thì bốc lại cả chuỗi (vẫn đều trên các chuỗi hợp lệ)
  for (;;) {
    let s = '';
    for (let i = 0; i < len; i++) s += all[randomInt(all.length)];
    if (sets.every((set) => [...s].some((ch) => set.includes(ch)))) return s;
  }
}

export function randomBits(o: RandomOptions): number {
  const len = Math.min(64, Math.max(8, Math.round(o.length)));
  return len * Math.log2(classes(o).join('').length);
}

/** Nhãn độ mạnh theo số bit (ngưỡng thận trọng: mật khẩu web có thể bị dò offline nếu trang bị lộ). */
export function strengthLevel(bits: number): 'fair' | 'strong' | 'very-strong' {
  return bits >= 70 ? 'very-strong' : bits >= 50 ? 'strong' : 'fair';
}
