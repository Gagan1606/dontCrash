export class AttemptRateLimiter {
  /** @param {{limit?: number, windowMs?: number, now?: () => number}} [options] */
  constructor({ limit = 5, windowMs = 15 * 60 * 1000, now = Date.now } = {}) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    /** @type {Map<string, number[]>} */
    this.attempts = new Map();
  }

  /** @param {string} key */
  allow(key) {
    const now = this.now();
    const active = (this.attempts.get(key) ?? []).filter((time) => now - time < this.windowMs);
    if (active.length >= this.limit) {
      this.attempts.set(key, active);
      return false;
    }
    active.push(now);
    this.attempts.set(key, active);
    return true;
  }
}
