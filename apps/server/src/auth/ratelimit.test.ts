import { describe, expect, it } from 'vitest'
import { BUSY_WAIT_MS, LoginLimiter } from './ratelimit'

const taken = (r: ReturnType<LoginLimiter['begin']>) => {
  if (!('done' in r)) throw new Error(`refused for ${r.waitMs} ms`)
  return r
}

describe('LoginLimiter.begin(keys)', () => {
  /**
   * Function: begin
   * Inputs:   6 attempts for one new key, none finished; then one finishes without failing
   * Expected: 5 get a place, the 6th is told to wait; after one finishes there is a place again
   */
  it('lets no more attempts run at once than the free failures', () => {
    const l = new LoginLimiter({ clock: () => 0 })
    const places = [1, 2, 3, 4, 5].map(() => taken(l.begin(['k'])))
    expect(l.begin(['k'])).toEqual({ waitMs: BUSY_WAIT_MS })
    places[0]!.done()
    places[0]!.done() // twice frees only one
    taken(l.begin(['k']))
    expect(l.begin(['k'])).toEqual({ waitMs: BUSY_WAIT_MS })
  })

  /**
   * Function: begin
   * Inputs:   a key with 3 failures; then with 5, once its 30 s wait is over
   * Expected: 2 places after 3 failures; during the wait it is told the time left; afterwards
   *           only 1 attempt may run at a time
   */
  it('has fewer places after failures and one after a lockout', () => {
    let now = 0
    const l = new LoginLimiter({ clock: () => now })
    for (let i = 0; i < 3; i++) l.fail('k')
    const a = taken(l.begin(['k']))
    const b = taken(l.begin(['k']))
    expect('waitMs' in l.begin(['k'])).toBe(true)
    l.fail('k')
    l.fail('k')
    a.done()
    b.done()
    expect(l.begin(['k'])).toEqual({ waitMs: 30_000 })
    now = 30_000
    taken(l.begin(['k']))
    expect(l.begin(['k'])).toEqual({ waitMs: BUSY_WAIT_MS })
  })

  /**
   * Function: begin
   * Inputs:   two keys, one of them full
   * Expected: refused, and no place is taken under the other key
   */
  it('takes a place under every key or none', () => {
    const l = new LoginLimiter({ clock: () => 0, freeAttempts: 1 })
    taken(l.begin(['full']))
    expect('waitMs' in l.begin(['other', 'full'])).toBe(true)
    taken(l.begin(['other']))
  })
})
