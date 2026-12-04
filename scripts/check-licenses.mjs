#!/usr/bin/env node
// KetKin — rà giấy phép của mọi gói trong package-lock.json (không cần mạng).
// F-Droid chỉ nhận app mà toàn bộ thư viện — cả công cụ build — là phần mềm tự do,
// và KetKin phát hành theo AGPL-3.0-only nên mọi thứ đóng vào app phải tương thích.
//
//   node scripts/check-licenses.mjs [package-lock.json ...]   (mặc định: app + server)
//
// Thoát 1 nếu có gói mang giấy phép ngoài danh sách cho phép hoặc không khai báo giấy phép.

import { readFileSync } from 'node:fs';

// Giấy phép tự do, tương thích một chiều với AGPL-3.0 (được phép đưa vào app AGPL).
const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Zlib',
  'OFL-1.1', 'CC0-1.0', 'CC-BY-4.0', 'Unlicense', 'BlueOak-1.0.0', 'Python-2.0', 'MPL-2.0',
  'AGPL-3.0-only', 'AGPL-3.0-or-later', 'GPL-3.0-or-later', 'LGPL-3.0-or-later',
]);

/** "(MIT OR Apache-2.0)" → được nếu một nhánh được; "A AND B" → mọi phần đều phải được. */
function ok(expr) {
  const e = expr.trim().replace(/^\((.*)\)$/, '$1');
  if (/ OR /.test(e)) return e.split(/ OR /).some(ok);
  if (/ AND /.test(e)) return e.split(/ AND /).every(ok);
  return ALLOWED.has(e);
}

const files = process.argv.slice(2);
if (!files.length) files.push('package-lock.json', 'server/package-lock.json');

let bad = 0;
for (const file of files) {
  const lock = JSON.parse(readFileSync(file, 'utf8'));
  const byLicense = new Map();
  let runtime = 0;
  let dev = 0;
  for (const [path, pkg] of Object.entries(lock.packages ?? {})) {
    if (!path) continue; // gói gốc (chính KetKin)
    const name = path.replace(/^.*node_modules\//, '');
    const lic = typeof pkg.license === 'string' ? pkg.license : '(không khai báo)';
    pkg.dev ? dev++ : runtime++;
    if (!byLicense.has(lic)) byLicense.set(lic, []);
    byLicense.get(lic).push(`${name}${pkg.dev ? ' [dev]' : ''}`);
  }
  console.log(`\n${file}: ${runtime} gói thuộc dependencies, ${dev} gói thuộc devDependencies (build/thử)`);
  for (const [lic, names] of [...byLicense].sort((a, b) => b[1].length - a[1].length)) {
    const fine = lic !== '(không khai báo)' && ok(lic);
    if (!fine) bad += names.length;
    console.log(`  ${fine ? 'ok ' : 'XEM'} ${lic.padEnd(28)} ${names.length}${fine ? '' : ': ' + names.join(', ')}`);
  }
}
console.log(bad ? `\n${bad} gói cần xem lại giấy phép.\n` : '\nMọi gói đều là phần mềm tự do, tương thích AGPL-3.0.\n');
process.exit(bad ? 1 : 0);
