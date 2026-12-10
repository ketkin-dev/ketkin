/**
 * Danh tính tài khoản sinh từ 12 từ: một cặp khóa Ed25519.
 *
 * Server nhận diện tài khoản bằng KHÓA CÔNG KHAI, không bằng số ID Telegram. Đăng nhập
 * = ký một chuỗi thử thách (nonce) do server cấp. Server chỉ giữ khóa công khai, nên:
 *   - server không biết két nào của người Telegram nào;
 *   - Telegram (hay ai ép được Telegram) giả initData cũng không đăng nhập được vào két;
 *   - chỉ người có 12 từ (hoặc máy đã mở két bằng 12 từ) mới ký được.
 *
 * Cách dẫn khóa (cố định, mọi bản app — web, Android — phải ra đúng cùng một khóa):
 *   bip39Seed  = BIP39 mnemonicToSeed(12 từ đã chuẩn hóa, passphrase rỗng)   // PBKDF2-SHA512, 2048 vòng
 *   authSecret = HKDF-SHA256(ikm = bip39Seed, salt = "ketkin", info = "ketkin/auth-ed25519/v1", 32 byte)
 *   publicKey  = Ed25519(authSecret)
 *   accountId  = hex(SHA-256(publicKey))
 * Khóa này KHÔNG liên quan tới khóa mở két (Argon2id + salt riêng): lộ khóa đăng nhập
 * không mở được két, và ngược lại.
 *
 * Chuỗi được ký (UTF-8, phân cách bằng "\n"):
 *   ketkin-auth/1
 *   purpose: <login | register | delete>
 *   audience: <origin của API, vd https://api.example.org>
 *   nonce: <nonce base64url do server cấp>
 *   pub: <khóa công khai base64url>
 * `audience` chặn kiểu chuyển tiếp: chữ ký xin cho một server khác không dùng được ở đây.
 */

import { ed25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { mnemonicToSeed } from '@scure/bip39';
import { bytesToHex, normalizeSeedPhrase } from './crypto';

const enc = new TextEncoder();

export const AUTH_PROTOCOL = 'ketkin-auth/1';
export type AuthPurpose = 'login' | 'register' | 'delete';

export function b64url(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 32 byte bí mật đăng nhập, dẫn từ 12 từ. Giữ trong RAM, xóa khi khóa két. */
export async function deriveAuthSecret(seedPhrase: string): Promise<Uint8Array> {
  const bip39Seed = await mnemonicToSeed(normalizeSeedPhrase(seedPhrase), '');
  try {
    return hkdf(sha256, bip39Seed, enc.encode('ketkin'), enc.encode('ketkin/auth-ed25519/v1'), 32);
  } finally {
    bip39Seed.fill(0);
  }
}

export function authPublicKey(secret: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(secret);
}

export function accountIdOf(publicKey: Uint8Array): string {
  return bytesToHex(sha256(publicKey));
}

/** Dạng ngắn để người dùng đối chiếu bằng mắt: 4 nhóm × 4 ký tự đầu của mã tài khoản. */
export function accountFingerprint(accountId: string): string {
  return (accountId.slice(0, 16).match(/.{4}/g) ?? []).join(' ');
}

export function authMessage(purpose: AuthPurpose, audience: string, nonce: string, pubB64: string): Uint8Array {
  return enc.encode(
    [AUTH_PROTOCOL, `purpose: ${purpose}`, `audience: ${audience}`, `nonce: ${nonce}`, `pub: ${pubB64}`].join('\n')
  );
}

/** Ký thử thách của server. Trả khóa công khai + chữ ký (base64url) để gửi lên. */
export function signAuthChallenge(
  secret: Uint8Array,
  purpose: AuthPurpose,
  audience: string,
  nonce: string
): { pub: string; sig: string } {
  const pub = b64url(authPublicKey(secret));
  const sig = ed25519.sign(authMessage(purpose, audience, nonce, pub), secret);
  return { pub, sig: b64url(sig) };
}
