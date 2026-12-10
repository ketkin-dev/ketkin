/**
 * Kiểm thử nhập mật khẩu từ CSV (src/lib/csvImport.ts) với file mẫu theo đúng dạng các trình duyệt /
 * app xuất ra. Chạy:  node scripts/test-csv-import.mjs   (Node ≥ 23)
 */
import { parseCsv, detectDelimiter, importCsv, credKey, CsvImportError } from '../src/lib/csvImport.ts';

let failed = 0;
function check(name, cond, extra = '') {
  console.log(`${cond ? 'OK  ' : 'SAI '} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed++;
}
const one = (r) => JSON.stringify(r.creds[0]);

// ---------------- tách CSV ----------------
const tricky = '﻿a,b,c\r\n"x, y","dòng 1\ndòng 2","có ""ngoặc"""\r\n1,,3\n\n';
const rows = parseCsv(tricky);
check('BOM, CRLF, phẩy / xuống dòng / "" trong ô, bỏ dòng trống', rows.length === 3 && rows[1][0] === 'x, y' && rows[1][1] === 'dòng 1\ndòng 2' && rows[1][2] === 'có "ngoặc"' && rows[2][1] === '', JSON.stringify(rows));
check('dòng cuối không có xuống dòng', parseCsv('a,b\n1,2').length === 2);
check('nhận dấu chấm phẩy', detectDelimiter('name;url;username;password\n') === ';');
check('nhận tab', detectDelimiter('name\turl\tpassword\n') === '\t');
check('phẩy trong ngoặc kép không tính', detectDelimiter('"a;b",c,d\n') === ',');

// ---------------- các định dạng ----------------
const chrome = 'name,url,username,password,note\nfacebook.com,https://www.facebook.com/,an@example.test,Mk!123,\n,https://shopee.vn/login,0901234567,abc xyz ,ghi chú\n';
let r = importCsv(chrome);
check('Chrome: nhận định dạng', r.source === 'Chrome');
check('Chrome: 2 mục, có trang trong ghi chú', r.creds.length === 2 && r.creds[0].title === 'facebook.com' && r.creds[0].note === 'Trang: https://www.facebook.com/', one(r));
check('Chrome: thiếu tên → lấy tên miền', r.creds[1].title === 'shopee.vn' && r.creds[1].note === 'Trang: https://shopee.vn/login\nghi chú');
check('mật khẩu giữ nguyên dấu cách cuối', r.creds[1].pass === 'abc xyz ');

const firefox = '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://accounts.google.com","b@example.test","p@ss","","https://accounts.google.com","{x}","1","2","3"\n';
r = importCsv(firefox);
check('Firefox: nhận định dạng + tên từ tên miền', r.source === 'Firefox' && r.creds[0].title === 'accounts.google.com' && r.creds[0].user === 'b@example.test', one(r));

const safari = 'Title,URL,Username,Password,Notes,OTPAuth\nGitHub,https://github.com,c@example.test,gh-pass,,otpauth://totp/GitHub:c?secret=JBSWY3DPEHPK3PXP&issuer=GitHub\n';
r = importCsv(safari);
check('Safari: nhận định dạng + mã 2 lớp', r.source === 'Safari' && r.creds[0].totp.startsWith('otpauth://totp/') && r.creds[0].totp.includes('JBSWY3DPEHPK3PXP'), one(r));

const bitwarden = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nCông việc,,login,Email công ty,ghi chú,,0,https://mail.example.test,d@example.test,bw-pass,JBSWY3DPEHPK3PXP\n,,note,Ghi chú riêng,nội dung,,0,,,,\n,,card,Thẻ,,,0,,,,\n';
r = importCsv(bitwarden);
check('Bitwarden: nhận định dạng, bỏ ghi chú / thẻ', r.source === 'Bitwarden' && r.creds.length === 1 && r.skipped === 2);
check('Bitwarden: đúng cột (name, login_username, login_password, khóa base32)', r.creds[0].title === 'Email công ty' && r.creds[0].user === 'd@example.test' && r.creds[0].pass === 'bw-pass' && r.creds[0].totp.includes('JBSWY3DPEHPK3PXP') && r.creds[0].totp.startsWith('otpauth://totp/Email%20c'), one(r));

const onepw = '"Title","Url","Username","Password","OTPAuth","Favorite","Archived","Tags","Notes"\n"Zalo","https://zalo.me","e@example.test","1p-pass","","false","false","","ghi chú 1p"\n';
r = importCsv(onepw);
check('1Password: nhận định dạng', r.source === '1Password' && r.creds[0].title === 'Zalo' && r.creds[0].note.endsWith('ghi chú 1p'), one(r));

const lastpass = 'url,username,password,totp,extra,name,grouping,fav\nhttps://x.example.test,f@example.test,lp-pass,,ghi chú lp,Trang X,Nhóm,0\n';
r = importCsv(lastpass);
check('LastPass: nhận định dạng', r.source === 'LastPass' && r.creds[0].title === 'Trang X' && r.creds[0].note.includes('ghi chú lp'), one(r));

const keepass = '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"\n"Root","Ngân hàng","g@example.test","kp-pass","https://bank.example.test","","","0","2026-01-01","2026-01-01"\n';
r = importCsv(keepass);
check('KeePass: nhận định dạng', r.source === 'KeePass' && r.creds[0].title === 'Ngân hàng' && r.creds[0].pass === 'kp-pass', one(r));

const dashlane = 'username,username2,username3,title,password,note,url,category,otpSecret\n,h2@example.test,,Tiki,dl-pass,,https://tiki.vn,,\n';
r = importCsv(dashlane);
check('Dashlane: nhận định dạng, lấy username2 khi username trống', r.source === 'Dashlane' && r.creds[0].user === 'h2@example.test', one(r));

const viet = 'Tên;Trang web;Tài khoản;Mật khẩu;Ghi chú\nMomo;momo.vn;0909;mm-pass;\n';
r = importCsv(viet);
check('file tự làm, cột tiếng Việt, chấm phẩy', r.source === 'CSV' && r.creds[0].title === 'Momo' && r.creds[0].user === '0909' && r.creds[0].pass === 'mm-pass' && r.creds[0].note === 'Trang: momo.vn', one(r));

// ---------------- trùng, bỏ qua, lỗi ----------------
r = importCsv('name,url,username,password\nA,,u,p\na,,u,p\nA,,u,p2\n,,,\nB,https://b.test,,\n');
check('trùng trong file chỉ giữ 1 (không phân biệt hoa thường tên)', r.creds.length === 2 && r.duplicatesInFile === 1);
check('dòng không có tên đăng nhập lẫn mật khẩu bị bỏ', r.skipped === 1);
check('credKey khớp cách so trùng', credKey(' A ', 'u', 'p') === credKey('a', 'u', 'p'));

r = importCsv('Title,Username,Password,OTPAuth\nX,u,p,không phải khóa\n');
check('mã 2 lớp hỏng → giữ trong ghi chú, không mất', r.creds[0].totp === '' && r.creds[0].note.includes('không phải khóa'));

function errKind(text) {
  try {
    importCsv(text);
    return null;
  } catch (e) {
    return e instanceof CsvImportError ? e.kind : 'other';
  }
}
check('file trống → empty', errKind('   ') === 'empty' && errKind('name,url\n') === 'empty');
check('không có cột mật khẩu → no-columns', errKind('a,b,c\n1,2,3\n') === 'no-columns');
check('quá 10 000 dòng → too-big', errKind('name,username,password\n' + 'a,b,c\n'.repeat(10001)) === 'too-big');

console.log(failed ? `\n${failed} bước SAI` : '\nTất cả đều đúng.');
process.exit(failed ? 1 : 0);
