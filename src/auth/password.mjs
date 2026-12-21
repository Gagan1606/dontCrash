import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

/** @param {string} password @param {Buffer} salt @param {{N: number, r: number, p: number, maxmem: number}} options @returns {Promise<Buffer>} */
function deriveKey(password, salt, options) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_LENGTH, options, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
const COST = 16384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;

/** @param {string} password */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
    throw new TypeError('Password must contain between 8 and 1024 characters');
  }
  const salt = randomBytes(SALT_LENGTH);
  const key = await deriveKey(password, salt, {
    N: COST,
    r: BLOCK_SIZE,
    p: PARALLELIZATION,
    maxmem: 64 * 1024 * 1024,
  });
  return [
    'scrypt',
    COST,
    BLOCK_SIZE,
    PARALLELIZATION,
    salt.toString('base64url'),
    Buffer.from(key).toString('base64url'),
  ].join('$');
}

/** @param {string} password @param {string} encoded */
export async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || typeof encoded !== 'string') return false;
  const [algorithm, costText, blockText, parallelText, saltText, keyText, extra] = encoded.split('$');
  if (algorithm !== 'scrypt' || extra !== undefined || !saltText || !keyText) return false;

  const cost = Number(costText);
  const blockSize = Number(blockText);
  const parallelization = Number(parallelText);
  if (
    !Number.isInteger(cost) || cost < 2 || cost > 1_048_576 ||
    !Number.isInteger(blockSize) || blockSize < 1 || blockSize > 32 ||
    !Number.isInteger(parallelization) || parallelization < 1 || parallelization > 16
  ) return false;

  try {
    const salt = Buffer.from(saltText, 'base64url');
    const expected = Buffer.from(keyText, 'base64url');
    if (salt.length < 8 || expected.length !== KEY_LENGTH) return false;
    const actual = Buffer.from(await deriveKey(password, salt, {
      N: cost,
      r: blockSize,
      p: parallelization,
      maxmem: 64 * 1024 * 1024,
    }));
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
