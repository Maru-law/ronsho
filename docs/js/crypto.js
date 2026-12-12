// データの暗号化・復号 (ブラウザと Node の両方で使う)
// 形式: "RNS2"(4) + salt(16) + iv(12) + AES-GCM 暗号文 (中身は gzip した JSON)
//       "RNS1" は gzip なしの旧形式
const MAGIC2 = [0x52, 0x4e, 0x53, 0x32];
const MAGIC1 = [0x52, 0x4e, 0x53, 0x31];
const ITERATIONS = 250000;
const subtle = globalThis.crypto.subtle;

async function pipe(bytes, stream) {
  const s = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(s).arrayBuffer());
}

export async function deriveKey(password, salt) {
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

// salt を前回と同じにすると、同じパスワードなら鍵も同じになり、
// データ更新後も各端末で記憶した鍵がそのまま使える (iv は毎回新しくする)
export async function encrypt(obj, password, salt = globalThis.crypto.getRandomValues(new Uint8Array(16))) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const plain = await pipe(new TextEncoder().encode(JSON.stringify(obj)), new CompressionStream('gzip'));
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(4 + 16 + 12 + cipher.length);
  out.set(MAGIC2, 0);
  out.set(salt, 4);
  out.set(iv, 20);
  out.set(cipher, 32);
  return out;
}

export function parseBlob(bytes) {
  const b = new Uint8Array(bytes);
  const is = (m) => m.every((x, i) => b[i] === x);
  if (!is(MAGIC2) && !is(MAGIC1)) throw new Error('データ形式が不正です');
  return { gzip: is(MAGIC2), salt: b.slice(4, 20), iv: b.slice(20, 32), cipher: b.slice(32) };
}

// 復号に失敗したら (パスワード違い) 例外を投げる
export async function decryptWithKey(bytes, key) {
  const { gzip, iv, cipher } = parseBlob(bytes);
  let plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher));
  if (gzip) plain = await pipe(plain, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(plain));
}

export async function exportKey(key) {
  const raw = new Uint8Array(await subtle.exportKey('raw', key));
  return btoa(String.fromCharCode(...raw));
}

export async function importKey(b64) {
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['decrypt']);
}
