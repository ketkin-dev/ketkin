import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, ShieldX, Pencil, RotateCcw, KeyRound, Fingerprint } from 'lucide-react';
import {
  DEMO_BOT_TOKEN,
  buildDataCheckString,
  buildInitDataString,
  signInitData,
  verifyInitData,
  hmacHex,
  shortHex,
  type InitFields,
} from '../lib/crypto';
import { INIT_USER } from '../lib/demoData';

const FAKE_ID = 999999999;
const FAKE_TOKEN = '999999:token_do_ke_tan_cong_tu_bia_ra';

function HashDiff({ a, b, lang = 'vi' }: { a: string; b: string; lang?: 'vi' | 'en' }) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const same = a === b;
  return (
    <div className="mono break-all text-[0.7rem] leading-relaxed">
      <span className="text-primary-light">{a.slice(0, same ? a.length : i)}</span>
      {!same && <span className="rounded bg-danger/20 px-0.5 text-danger">{a.slice(i)}</span>}
      <div className="mt-1 text-[0.68rem] text-text-dark">
        {same
          ? lang === 'en' ? '100% match' : 'khớp 100%'
          : lang === 'en' ? `diverges from character ${i + 1}` : `lệch từ ký tự thứ ${i + 1}`}
      </div>
    </div>
  );
}

export default function InitDataDemo({ lang = 'vi' }: { lang?: 'vi' | 'en' }) {
  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);
  const [tampered, setTampered] = useState(false);

  const fields: InitFields = useMemo(() => {
    const user = { ...INIT_USER, id: tampered ? FAKE_ID : INIT_USER.id };
    return {
      auth_date: '1796282241',
      chat_instance: '-4823910562384910',
      chat_type: 'private',
      query_id: 'AAH9x7K2demoQueryId',
      user: JSON.stringify(user),
    };
  }, [tampered]);

  const [originalHash, setOriginalHash] = useState('');
  const [check, setCheck] = useState<{ ok: boolean; expected: string; received: string } | null>(null);
  const [secretKey, setSecretKey] = useState('');
  const [attackerHash, setAttackerHash] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!originalHash) {
        const h = await signInitData(
          {
            auth_date: '1796282241',
            chat_instance: '-4823910562384910',
            chat_type: 'private',
            query_id: 'AAH9x7K2demoQueryId',
            user: JSON.stringify(INIT_USER),
          },
          DEMO_BOT_TOKEN
        );
        if (alive) setOriginalHash(h);
        return;
      }
      const r = await verifyInitData(fields, originalHash, DEMO_BOT_TOKEN);
      const sk = await hmacHex('WebAppData', DEMO_BOT_TOKEN);
      const fake = await signInitData(fields, FAKE_TOKEN);
      if (!alive) return;
      setCheck(r);
      setSecretKey(sk);
      setAttackerHash(fake);
    })();
    return () => {
      alive = false;
    };
  }, [fields, originalHash]);

  const initDataString = originalHash ? buildInitDataString(fields, originalHash) : '…';
  const dataCheck = buildDataCheckString(fields);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* ---------------- initData ---------------- */}
      <div className="panel panel-glow p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <Fingerprint size={16} className="text-primary-main" />
          <h3 className="fs-subheading font-semibold">{t('initData Telegram gửi lên', 'initData Telegram sends')}</h3>
        </div>
        <p className="fs-small mb-3 text-text-dark">
          {t('Đây là chuỗi Mini App nhận được mỗi lần mở app. Chú ý phần', 'This is the string the Mini App receives every time it opens. Pay attention to the')}{' '}
          <span className="mono text-primary-light">user</span> {t('và', 'and')} <span className="mono">hash</span>{t('.', ' parts.')}
        </p>
        <div className="max-h-48 overflow-auto rounded-lg border border-line bg-black/45 p-3">
          <div className="mono break-all text-[0.7rem] leading-relaxed text-text-main">
            {initDataString.split('&').map((chunk, idx) => {
              const isUser = chunk.startsWith('user=');
              const isHash = chunk.startsWith('hash=');
              const isTampered = tampered && isUser;
              return (
                <div
                  key={idx}
                  className={
                    isTampered
                      ? 'rounded bg-danger/15 px-1 text-danger'
                      : isHash
                        ? 'rounded px-1 text-accent-main'
                        : isUser
                          ? 'rounded bg-primary/10 px-1 text-primary-light'
                          : ''
                  }
                >
                  {chunk}
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => setTampered((v) => !v)}
            className={`btn ${tampered ? 'btn-ghost' : 'btn-danger'}`}
          >
            {tampered ? <RotateCcw size={15} /> : <Pencil size={15} />}
            {tampered ? t('Khôi phục user_id thật', 'Restore the real user_id') : t(`Sửa user_id → ${FAKE_ID}`, `Tamper user_id → ${FAKE_ID}`)}
          </button>
          <span className="tag">
            <span className="blink-dot" />
            {tampered ? t('initData đã bị sửa', 'initData has been tampered') : t('initData nguyên bản', 'initData unchanged')}
          </span>
        </div>

        <div className="mt-4 rounded-lg border border-line bg-well-soft p-3">
          <div className="mb-1 text-[0.7rem] uppercase tracking-widest text-text-dark">
            {t('data_check_string (server dựng lại)', 'data_check_string (rebuilt by server)')}
          </div>
          <pre className="mono whitespace-pre-wrap break-all text-[0.68rem] leading-relaxed text-text-dark">
            {dataCheck}
          </pre>
        </div>
      </div>

      {/* ---------------- verify ---------------- */}
      <div className={`panel p-4 sm:p-5 ${check && !check.ok ? 'panel-danger' : 'panel-glow'}`}>
        <div className="mb-3 flex items-center gap-2">
          {check?.ok ? (
            <ShieldCheck size={16} className="text-primary-main" />
          ) : (
            <ShieldX size={16} className="text-danger" />
          )}
          <h3 className="fs-subheading font-semibold">{t('Server kiểm tra (3 bước)', 'Server verifies (3 steps)')}</h3>
        </div>

        <ol className="space-y-3">
          <li className="rounded-lg border border-line bg-well-soft p-3">
            <div className="mb-1 flex items-center gap-2 text-[0.72rem] uppercase tracking-widest text-text-dark">
              <KeyRound size={12} /> 1. secret_key
            </div>
            <div className="mono break-all text-[0.7rem] text-text-dark">
              HMAC_SHA256("WebAppData", bot_token) ={' '}
              <span className="text-primary-light">{secretKey ? shortHex(secretKey, 16, 8) : '…'}</span>
            </div>
            <p className="mt-1 text-[0.7rem] text-text-dark">
              {t('bot_token nằm trong tay bot, không bao giờ gửi xuống client.', 'bot_token stays with the bot — it is never sent down to the client.')}
            </p>
          </li>

          <li className="rounded-lg border border-line bg-well-soft p-3">
            <div className="mb-1 text-[0.72rem] uppercase tracking-widest text-text-dark">
              {t('2. hash server tính lại', '2. hash recomputed by the server')}
            </div>
            {check ? <HashDiff a={check.expected} b={check.received} lang={lang} /> : <span className="mono text-[0.7rem]">…</span>}
          </li>

          <li className="rounded-lg border border-line bg-well-soft p-3">
            <div className="mb-1 text-[0.72rem] uppercase tracking-widest text-text-dark">
              {t('3. hash nhận được trong initData', '3. hash received in initData')}
            </div>
            <div className="mono break-all text-[0.7rem] text-accent-main">{check?.received ?? '…'}</div>
          </li>
        </ol>

        <motion.div
          key={String(check?.ok)}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className={`mt-4 rounded-lg border p-3 text-sm ${
            check?.ok
              ? 'border-primary/40 bg-primary/10 text-primary-light'
              : 'border-danger/40 bg-danger/10 text-danger'
          }`}
        >
          {check?.ok ? (
            <>
              <strong>{t('HỢP LỆ.', 'VALID.')}</strong> user_id = {JSON.parse(fields.user).id} →{' '}
              {t('server tin đây là chủ tài khoản.', 'the server trusts this is the account owner.')}
            </>
          ) : (
            <>
              <strong>{t('TỪ CHỐI.', 'REJECTED.')}</strong>{' '}
              {t(
                'Chữ ký không khớp → server không biết user_id này là ai. Không mở két.',
                'The signature doesn’t match → the server has no idea who this user_id is. The vault stays locked.'
              )}
            </>
          )}
        </motion.div>

        <div className="mt-4 rounded-lg border border-dashed border-line bg-chip-faint p-3">
          <div className="mb-1 text-[0.72rem] uppercase tracking-widest text-text-dark">
            {t('Kẻ tấn công tự ký (không có bot_token)', 'Attacker self-signs (without bot_token)')}
          </div>
          <div className="mono break-all text-[0.68rem] text-text-dark">{attackerHash || '…'}</div>
          <div className="mt-1 text-[0.7rem] text-danger">
            {t('dùng token tự bịa → hash khác hoàn toàn → không qua được bước 2.', 'uses a made-up token → the hash comes out completely different → fails step 2.')}
          </div>
        </div>
      </div>
    </div>
  );
}
