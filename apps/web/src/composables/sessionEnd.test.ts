import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, whenSessionEnds } from '../api'
import { sessionEndHandler, signInAddress } from './sessionEnd'

afterEach(() => {
  whenSessionEnds(null)
  vi.unstubAllGlobals()
})

const answer = (status: number, error: string) =>
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error }), { status }))

describe('api() and whenSessionEnds(handler)', () => {
  /**
   * Function: api
   * Inputs:   a 401 "unauthenticated" answer; then a 401 "invalid_credentials" and a 403
   * Expected: the handler is called for the first only (a wrong password is not an ended session);
   *           every call still fails
   */
  it('notices an ended session and nothing else', async () => {
    const ended = vi.fn()
    whenSessionEnds(ended)
    answer(401, 'unauthenticated')
    await expect(api('/api/spaces')).rejects.toMatchObject({ code: 'unauthenticated' })
    expect(ended).toHaveBeenCalledTimes(1)
    answer(401, 'invalid_credentials')
    await expect(api('/api/auth/reauth')).rejects.toMatchObject({ code: 'invalid_credentials' })
    answer(403, 'forbidden')
    await expect(api('/api/users')).rejects.toMatchObject({ code: 'forbidden' })
    expect(ended).toHaveBeenCalledTimes(1)
  })
})

describe('sessionEndHandler and signInAddress', () => {
  /**
   * Function: sessionEndHandler
   * Inputs:   a call while signed out; two calls in a row while signed in on /accounts
   * Expected: nothing happens signed out; signed in, the browser is sent once to
   *           "/login?next=%2Faccounts"
   */
  it('leaves once, only when someone was signed in', () => {
    const go = vi.fn()
    let signedIn = false
    const handler = sessionEndHandler({
      signedIn: () => signedIn,
      currentPath: () => '/accounts',
      go,
    })
    handler()
    expect(go).not.toHaveBeenCalled()
    signedIn = true
    handler()
    handler()
    expect(go).toHaveBeenCalledExactlyOnceWith('/login?next=%2Faccounts')
  })

  /**
   * Function: signInAddress
   * Inputs:   "/", "/login" and "/reports?report=spending"
   * Expected: "/login" for the first two; the third is kept, encoded, as "next"
   */
  it('keeps where the person was', () => {
    expect(signInAddress('/')).toBe('/login')
    expect(signInAddress('/login')).toBe('/login')
    expect(signInAddress('/reports?report=spending')).toBe(
      '/login?next=%2Freports%3Freport%3Dspending',
    )
  })
})
