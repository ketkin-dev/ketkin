#!/usr/bin/env node
/**
 * In sẵn tin công bố bản phát hành để dán lên kênh Telegram của KetKin (nơi thứ hai, nằm
 * ngoài Cloudflare và GitHub — xem RELEASE.md mục 2). Chỉ đọc file, không gửi gì đi đâu.
 *
 *   node scripts/release-note.mjs            (sau khi commit + đẩy bản mới)
 *   node scripts/release-note.mjs <commit>   (commit khác HEAD)
 *
 * Chỉ cần đăng khi root ĐỔI so với tin trước (đổi header, sửa server… không đổi root).
 * KHÔNG để GitHub Action tự đăng: ai chiếm được GitHub thì cũng đăng được tin giả.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'release', 'release-manifest.json'), 'utf8'));
const commit = execFileSync('git', ['rev-parse', process.argv[2] || 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const sha = (p) => createHash('sha256').update(readFileSync(join(root, p))).digest('hex');
const day = new Date().toISOString().slice(0, 10);

console.log(`KetKin — bản phát hành ${day}

Mã băm gốc (root): ${manifest.root}
Số file: ${manifest.files.length}
Commit: ${commit}

Tự kiểm tra ketkin.app đang phát đúng bản này:
git clone https://github.com/ketkin-dev/ketkin && cd ketkin && git checkout ${commit.slice(0, 12)}
node scripts/verify-release.mjs --manifest release/release-manifest.json --root ${manifest.root} --url https://ketkin.app

Mã băm công cụ kiểm tra (verify-release.mjs): ${sha('scripts/verify-release.mjs')}`);
