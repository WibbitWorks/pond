import type { Response } from 'express'
import { describe, expect, it } from 'vitest'
import { setSessionCookies } from './cookies'
import { ABSOLUTE_TIMEOUT_MS, IDLE_TIMEOUT_MS, createSession } from './sessions'

describe('session cookie lifetime', () => {
  /**
   * Function: setSessionCookies(res, session, secure)
   * Inputs:   a session made at a known time
   * Expected: both cookies expire at the 30-day absolute limit, not at the 12-hour idle time
   *           (the server decides when a session is idle; a cookie can't move with it), and the
   *           session cookie stays HttpOnly and SameSite=Strict
   */
  it('lasts as long as a session can, leaving idle timing to the server', () => {
    const now = new Date('2030-01-15T12:00:00Z')
    const created: unknown[] = []
    const repo = { create: (s: unknown) => void created.push(s) } as never
    const session = createSession(repo, 'user-1', {}, now)
    expect(session.expiresAt.getTime()).toBe(now.getTime() + IDLE_TIMEOUT_MS)

    const set: { name: string; opts: Record<string, unknown> }[] = []
    const res = {
      cookie: (name: string, _v: string, opts: Record<string, unknown>) => set.push({ name, opts }),
    } as unknown as Response
    setSessionCookies(res, session, true)
    expect(set).toHaveLength(2)
    for (const c of set) {
      expect((c.opts.expires as Date).getTime()).toBe(now.getTime() + ABSOLUTE_TIMEOUT_MS)
      expect(c.opts).toMatchObject({ sameSite: 'strict', secure: true })
    }
    expect(set[0]!.opts.httpOnly).toBe(true)
  })
})
