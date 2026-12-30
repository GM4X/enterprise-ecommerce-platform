import crypto from 'node:crypto';

interface Argon2Options {
  message: string | Buffer | NodeJS.ArrayBufferView;
  nonce: string | Buffer | NodeJS.ArrayBufferView;
  parallelism: number;
  tagLength: number;
  memory: number;
  passes: number;
}

type Argon2SyncFn = (
  algorithm: 'argon2d' | 'argon2i' | 'argon2id',
  parameters: Argon2Options
) => Buffer;

const argon2Sync = (crypto as unknown as { argon2Sync: Argon2SyncFn }).argon2Sync;

const MEMORY_KIB = 65536;
const PASSES = 3;
const PARALLELISM = 1;
const TAG_LENGTH = 32;

function toBase64NoPad(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/g, '');
}

function fromBase64NoPad(b64: string): Buffer {
  const pad = (4 - (b64.length % 4)) % 4;
  return Buffer.from(b64 + '='.repeat(pad), 'base64');
}

/**
 * Hashes a password with Argon2id via Node's built-in `node:crypto.argon2Sync`
 * and encodes the result in standard PHC string format.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = argon2Sync('argon2id', {
    message: password,
    nonce: salt,
    memory: MEMORY_KIB,
    passes: PASSES,
    parallelism: PARALLELISM,
    tagLength: TAG_LENGTH,
  });

  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${toBase64NoPad(salt)}$${toBase64NoPad(derived)}`;
}

/**
 * Verifies a plaintext password against a PHC-encoded Argon2id hash using timingSafeEqual.
 */
export function verifyPassword(password: string, phcHash: string): boolean {
  if (!phcHash || typeof phcHash !== 'string') return false;
  const parts = phcHash.split('$');
  // Expected: ['', 'argon2id', 'v=19', 'm=65536,t=3,p=1', '<salt>', '<hash>']
  if (parts.length !== 6 || parts[1] !== 'argon2id') {
    return false;
  }

  const paramPart = parts[3];
  const saltB64 = parts[4];
  const hashB64 = parts[5];
  if (!paramPart || !saltB64 || !hashB64) return false;

  const paramsMap = new Map<string, number>();
  for (const kv of paramPart.split(',')) {
    const [k, v] = kv.split('=');
    const num = Number(v);
    if (!k || !Number.isInteger(num) || num <= 0) return false;
    paramsMap.set(k, num);
  }

  const memory = paramsMap.get('m');
  const passes = paramsMap.get('t');
  const parallelism = paramsMap.get('p');
  if (!memory || !passes || !parallelism) return false;

  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = fromBase64NoPad(saltB64);
    expected = fromBase64NoPad(hashB64);
  } catch {
    return false;
  }

  if (expected.length === 0 || salt.length < 8) return false;

  const derived = argon2Sync('argon2id', {
    message: password,
    nonce: salt,
    memory,
    passes,
    parallelism,
    tagLength: expected.length,
  });

  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}
