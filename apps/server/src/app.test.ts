import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from './app'
import { bootstrapAdmin, makeEnv } from './testing/harness'

describe('createApp: GET /api/health and API defaults', () => {
  /**
   * Function: GET /api/health
   * Inputs:   an app on fake repositories reporting schema version 1
   * Expected: 200 with exactly { status: "ok" } and no login needed: no version or schema number
   */
  it('reports only that it is running', async () => {
    const res = await request(makeEnv().app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
  })

  /**
   * Function: caching of API answers
   * Inputs:   GET /api/health, a signed-in GET /api/auth/me, and a refused GET /api/spaces
   * Expected: each answer carries "Cache-Control: no-store"
   */
  it('tells the browser to keep nothing from the API', async () => {
    const env = makeEnv()
    const admin = await bootstrapAdmin(env)
    expect((await request(env.app).get('/api/health')).headers['cache-control']).toBe('no-store')
    expect((await admin.client.get('/api/auth/me')).headers['cache-control']).toBe('no-store')
    expect((await request(env.app).get('/api/spaces')).headers['cache-control']).toBe('no-store')
  })

  /**
   * Function: the error handler, for requests that can't be read
   * Inputs:   sign-in with broken JSON holding "SECRET-IN-BODY", a body over 1 MB, an unknown
   *           character set, and a broken address
   * Expected: 400, 413, 415 and 400 (not 500); nothing is logged as an error and the body's
   *           text is in no log line
   */
  it('answers unreadable requests as the sender’s mistake and logs none of them', async () => {
    const env = makeEnv()
    const error = vi.spyOn(env.ctx.log, 'error')
    const debug = vi.spyOn(env.ctx.log, 'debug')
    const send = (body: string, type = 'application/json') =>
      request(env.app).post('/api/auth/login').set('Content-Type', type).send(body)
    const broken = await send('{"password": SECRET-IN-BODY}')
    expect([broken.status, broken.body]).toEqual([400, { error: 'bad_request' }])
    const large = await send(JSON.stringify({ password: 'x'.repeat(1_100_000) }))
    expect([large.status, large.body]).toEqual([413, { error: 'request_too_large' }])
    expect((await send('{}', 'application/json; charset=latin9')).status).toBe(415)
    expect((await request(env.app).get('/api/spaces/%E0%A4%A')).status).toBe(400)
    expect(error).not.toHaveBeenCalled()
    expect(JSON.stringify(debug.mock.calls)).not.toContain('SECRET')
  })

  /**
   * Function: security headers (helmet) on any response
   * Inputs:   GET /api/health
   * Expected: a Content-Security-Policy header is present and "X-Powered-By" is absent
   */
  it('sets security headers and hides the framework', async () => {
    const res = await request(makeEnv().app).get('/api/health')
    expect(res.headers['x-powered-by']).toBeUndefined()
    expect(res.headers['content-security-policy']).toBeDefined()
  })

  /**
   * Function: the content security policy
   * Inputs:   GET /api/health
   * Expected: scripts, styles, fonts, images and connections may come only from Pond itself (styles
   *           may also be inline, which Vuetify needs); no directive allows any https address
   */
  it('lets nothing load from other websites', async () => {
    const csp = (await request(makeEnv().app).get('/api/health')).headers[
      'content-security-policy'
    ] as string
    const directive = (name: string) => csp.split(';').find((d) => d.startsWith(`${name} `)) ?? ''
    expect(directive('style-src')).toBe("style-src 'self' 'unsafe-inline'")
    expect(directive('font-src')).toBe("font-src 'self' data:")
    expect(directive('script-src')).toBe("script-src 'self'")
    expect(csp).not.toMatch(/https:/)
  })

  /**
   * Function: the big JSON reader on the CSV import route
   * Inputs:   a body that is not valid JSON, sent to /api/spaces/x/imports with no session
   * Expected: 401, because the body is never read (reading it would fail as bad JSON instead)
   */
  it('reads nothing from someone who is not signed in', async () => {
    const res = await request(makeEnv().app)
      .post('/api/spaces/x/imports')
      .set('Content-Type', 'application/json')
      .send('{not json')
    expect(res.status).toBe(401)
  })

  /**
   * Function: the /api catch-all (deny by default)
   * Inputs:   GET /api/accounts, a route that doesn't exist yet
   * Expected: 404 with { error: "not_found" }
   */
  it('returns 404 JSON for unknown API routes', async () => {
    const res = await request(makeEnv().app).get('/api/accounts')
    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'not_found' })
  })

  /**
   * Function: the Strict-Transport-Security header (HSTS)
   * Inputs:   the app as it comes, and the app with HSTS turned on
   * Expected: no header by default, because it covers every port on the host name; when on,
   *           one year and never subdomains
   */
  it('sends HSTS only when turned on, and never for subdomains', async () => {
    const off = await request(makeEnv().app).get('/api/health')
    expect(off.headers['strict-transport-security']).toBeUndefined()
    const app = createApp({ ...makeEnv().ctx, spaceRoutes: [], hsts: true })
    const on = await request(app).get('/api/health')
    expect(on.headers['strict-transport-security']).toBe('max-age=31536000')
  })
})
