/**
 * In-memory login throttling per key (IP and username are tracked separately by the caller).
 * After `freeAttempts` consecutive failures the key is locked for an exponentially growing
 * delay. State resets on restart, which is acceptable for a single-node home install.
 *
 * Checking a password takes a while, so attempts are counted when they start, not only when they
 * fail. Otherwise guesses sent all at once would each be checked before any had been counted.
 */
export interface LimiterOptions {
  freeAttempts?: number
  baseDelayMs?: number
  maxDelayMs?: number
  /** Injectable clock (ms), for tests. */
  clock?: () => number
}

/** What to wait when every place is taken: long enough for a password check to finish. */
export const BUSY_WAIT_MS = 1_000

export class LoginLimiter {
  private readonly state = new Map<string, { failures: number; lockedUntil: number }>()
  /** Attempts being checked right now, for each key. */
  private readonly checking = new Map<string, number>()
  private readonly free: number
  private readonly base: number
  private readonly max: number
  private readonly clock: () => number

  constructor(opts: LimiterOptions = {}) {
    this.free = opts.freeAttempts ?? 5
    this.base = opts.baseDelayMs ?? 30_000
    this.max = opts.maxDelayMs ?? 15 * 60_000
    this.clock = opts.clock ?? Date.now
  }

  /** Milliseconds the caller must still wait, or 0 if allowed. */
  retryAfterMs(key: string, now = this.clock()): number {
    const s = this.state.get(key)
    return s && s.lockedUntil > now ? s.lockedUntil - now : 0
  }

  /**
   * Takes a place for one attempt under every key, or says how long to wait. A key has as many
   * places as it has free failures left, and one once those are used up, so attempts still being
   * checked can never outnumber what the limit allows. Call `done` when the check is over,
   * after `fail` or `success`.
   */
  begin(keys: string[], now = this.clock()): { waitMs: number } | { done: () => void } {
    let waitMs = 0
    for (const key of keys) {
      const places = Math.max(1, this.free - (this.state.get(key)?.failures ?? 0))
      const full = (this.checking.get(key) ?? 0) >= places
      waitMs = Math.max(waitMs, this.retryAfterMs(key, now), full ? BUSY_WAIT_MS : 0)
    }
    if (waitMs > 0) return { waitMs }
    for (const key of keys) this.checking.set(key, (this.checking.get(key) ?? 0) + 1)
    let open = true
    return {
      done: () => {
        if (!open) return
        open = false
        for (const key of keys) {
          const left = (this.checking.get(key) ?? 1) - 1
          if (left > 0) this.checking.set(key, left)
          else this.checking.delete(key)
        }
      },
    }
  }

  /** Records a failure; returns true when this failure triggered a (new) lockout. */
  fail(key: string, now = this.clock()): boolean {
    const s = this.state.get(key) ?? { failures: 0, lockedUntil: 0 }
    s.failures += 1
    let locked = false
    if (s.failures >= this.free) {
      const delay = Math.min(this.base * 2 ** (s.failures - this.free), this.max)
      s.lockedUntil = now + delay
      locked = true
    }
    this.state.set(key, s)
    if (this.state.size > 10_000) this.prune(now)
    return locked
  }

  success(key: string): void {
    this.state.delete(key)
  }

  private prune(now: number): void {
    for (const [k, v] of this.state) if (v.lockedUntil < now - this.max) this.state.delete(k)
  }
}
