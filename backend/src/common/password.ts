import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// scrypt from Node core: memory-hard, no native dependency to build
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (e, key) =>
      e ? reject(e) : resolve(key),
    ),
  );

export async function hash(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}

export async function verify(stored: string, password: string) {
  const [salt, key] = stored.split('.').map((x) => Buffer.from(x, 'base64'));
  if (!salt || !key?.length) return false;
  return timingSafeEqual(key, await derive(password, salt));
}
