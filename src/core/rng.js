// Cryptographically secure, tamper-resistant RNG (works in both browser Web Crypto and Node.js).
// - Captures native crypto.getRandomValues and TypedArray constructors once at module load
//   so external monkey-patching of Math.random or window.crypto cannot hijack game outcomes.
// - Uses 53-bit IEEE-754 uniform float generation and unbiased rejection sampling (zero modulo bias).

const _crypto = globalThis.crypto;
const _getRandomValues = _crypto && typeof _crypto.getRandomValues === 'function'
  ? _crypto.getRandomValues.bind(_crypto)
  : null;
const _Uint32Array = Uint32Array;
const _floor = Math.floor;

// Shared scratch buffers (single-threaded JS; avoids per-call GC allocations).
const _u32x1 = new _Uint32Array(1);
const _u32x2 = new _Uint32Array(2);

const TWO_POW_32 = 0x100000000;
const TWO_POW_26 = 67108864;          // 2^26
const TWO_POW_53 = 9007199254740992;  // 2^53 (Number.MAX_SAFE_INTEGER + 1)

if (!_getRandomValues) {
  throw new Error('CSPRNG unavailable: globalThis.crypto.getRandomValues is required');
}

/**
 * Cryptographically secure 32-bit unsigned integer in [0, 2^32 - 1].
 * @returns {number}
 */
export function cryptoRandomUint32() {
  _getRandomValues(_u32x1);
  return _u32x1[0];
}

/**
 * Cryptographically secure uniform float in [0, 1) with full 53-bit IEEE-754 precision.
 * @returns {number}
 */
export function cryptoRandomFloat() {
  _getRandomValues(_u32x2);
  // 27 bits from hi + 26 bits from lo = 53 bits of uniform entropy
  const hi = _u32x2[0] >>> 5;
  const lo = _u32x2[1] >>> 6;
  return (hi * TWO_POW_26 + lo) / TWO_POW_53;
}

/**
 * Cryptographically secure uniform integer in [min, max] (inclusive).
 * Uses rejection sampling to completely eliminate modulo bias.
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function cryptoRandomInt(min, max) {
  const lo = Math.ceil(min);
  const hi = _floor(max);
  if (hi <= lo) return lo;
  const range = hi - lo + 1;
  if (range > TWO_POW_32) {
    throw new RangeError('cryptoRandomInt range exceeds 2^32');
  }
  // Largest multiple of `range` that fits in [0, 2^32]
  const limit = _floor(TWO_POW_32 / range) * range;
  let u;
  do {
    _getRandomValues(_u32x1);
    u = _u32x1[0];
  } while (u >= limit);
  return lo + (u % range);
}

/**
 * Unbiased Fisher-Yates shuffle returning a new array.
 * Uses CSPRNG rejection sampling by default, or a custom randInt(lo, hi) for deterministic tests.
 * @template T
 * @param {readonly T[]} arr
 * @param {(lo: number, hi: number) => number} [randInt=cryptoRandomInt]
 * @returns {T[]}
 */
export function cryptoShuffle(arr, randInt = cryptoRandomInt) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export const CSPRNG = Object.freeze({
  uint32: cryptoRandomUint32,
  float: cryptoRandomFloat,
  int: cryptoRandomInt,
  shuffle: cryptoShuffle,
});
