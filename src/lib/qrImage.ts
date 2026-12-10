/**
 * Đọc mã QR ngay trên máy — không gửi ảnh / hình camera đi đâu.
 *   - Ảnh (ảnh chụp màn hình, ảnh chụp mã): BarcodeDetector có sẵn của trình duyệt nếu có (Chrome /
 *     Edge Android, macOS, ChromeOS); không có (iPhone, Windows, Firefox) hoặc không thấy mã → jsQR
 *     (Apache-2.0, chỉ tải khi cần — tách thành file riêng trong bản build).
 *   - Camera của trình duyệt (webcam máy tính): getUserMedia + đọc từng khung hình bằng jsQR.
 *     Cần Permissions-Policy cho phép camera=(self) (deploy/_headers); trình duyệt vẫn hỏi người dùng.
 */

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = {
  new (opts?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

function detectorCtor(): BarcodeDetectorCtor | null {
  const c = (globalThis as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof c === 'function' ? c : null;
}

let nativeOk: Promise<boolean> | null = null;
function hasNativeQr(): Promise<boolean> {
  if (!nativeOk) {
    const C = detectorCtor();
    nativeOk = !C
      ? Promise.resolve(false)
      : C.getSupportedFormats
        ? C.getSupportedFormats().then((f) => f.includes('qr_code'), () => false)
        : Promise.resolve(true);
  }
  return nativeOk;
}

type JsQr = typeof import('jsqr').default;
let jsqrMod: Promise<JsQr> | null = null;
function loadJsQr(): Promise<JsQr> {
  // lỗi tải (mất mạng lúc mở lần đầu) → lần sau thử lại
  jsqrMod ??= import('jsqr').then(
    (m) => m.default,
    (e: unknown) => {
      jsqrMod = null;
      throw e;
    }
  );
  return jsqrMod;
}

async function openImage(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file);
  } catch {
    // Safari cũ / định dạng lạ: để thẻ <img> tự giải mã
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Vẽ ảnh vào canvas với cạnh dài nhất = maxSide, trả pixel cho jsQR. */
function pixels(src: CanvasImageSource & { width: number; height: number }, maxSide: number): ImageData {
  const scale = Math.min(1, maxSide / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * scale));
  const h = Math.max(1, Math.round(src.height * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(src, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Mọi mã QR đọc được trong ảnh (có thể 0). Ném lỗi nếu ảnh không mở được. */
export async function decodeQrImage(file: Blob): Promise<string[]> {
  const img = await openImage(file);
  try {
    if (await hasNativeQr()) {
      try {
        const C = detectorCtor() as BarcodeDetectorCtor;
        const found = await new C({ formats: ['qr_code'] }).detect(img);
        const texts = [...new Set(found.map((b) => b.rawValue).filter(Boolean))];
        if (texts.length) return texts;
      } catch {
        /* bộ đọc có sẵn lỗi → dùng jsQR */
      }
    }
    const jsQR = await loadJsQr();
    // ảnh chụp màn hình điện thoại rất lớn: thử cỡ vừa trước (nhanh, jsQR đọc tốt), rồi cỡ lớn hơn
    for (const side of [1000, 1600, 2400]) {
      const d = pixels(img, side);
      const r = jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
      if (r?.data) return [r.data];
      if (side >= Math.max(img.width, img.height)) break;
    }
    return [];
  } finally {
    if ('close' in img) img.close();
  }
}

/** Trình duyệt này mở được camera trong trang không (webcam máy tính, trình duyệt điện thoại). */
export function canUseCamera(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
}

export interface CameraScan {
  stop(): void;
}

/**
 * Mở camera vào thẻ <video>, đọc mã QR liên tục (~5 lần/giây). onText trả true = đủ, tự tắt camera.
 * Ném lỗi nếu không mở được camera (người dùng từ chối, không có camera, bị chặn).
 */
export async function startCameraScan(video: HTMLVideoElement, onText: (text: string) => boolean): Promise<CameraScan> {
  const jsQR = await loadJsQr();
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  let stopped = false;
  let timer = 0;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    for (const tr of stream.getTracks()) tr.stop();
    video.srcObject = null;
  };
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await video.play().catch(() => {});

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let last = '';
  const tick = () => {
    if (stopped) return;
    if (ctx && video.readyState >= 2 && video.videoWidth) {
      const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const r = jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' });
      // cùng 1 mã nằm trước camera nhiều khung hình → chỉ báo 1 lần
      if (r?.data && r.data !== last) {
        last = r.data;
        if (onText(r.data)) {
          stop();
          return;
        }
      }
    }
    timer = window.setTimeout(tick, 200);
  };
  tick();
  return { stop };
}
