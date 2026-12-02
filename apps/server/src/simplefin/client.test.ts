import { describe, expect, it } from 'vitest'
import { createHttpSimpleFinClient, plainText } from './client'
import { SimpleFinError } from './types'

/** A fake `fetch` that records requests and answers with scripted responses. No network. */
function fakeFetch(responses: { status: number; body: string }[]) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    const r = responses.shift() ?? { status: 500, body: '' }
    return new Response(r.body, { status: r.status })
  }) as typeof fetch
  return { fetchImpl, calls }
}
const token = Buffer.from('https://bridge.simplefin.org/simplefin/claim/abc').toString('base64')
const ACCESS = 'https://user:pw@bridge.simplefin.org/simplefin'
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p
  } catch (e) {
    return e instanceof SimpleFinError ? e.code : 'other'
  }
  return 'no error'
}

describe('SimpleFIN HTTP client: claim(setupToken)', () => {
  /**
   * Inputs:   a valid token; the server answers 200 with an Access URL
   * Expected: POSTs once to the decoded claim URL with redirects refused, and returns the URL
   */
  it('exchanges a token for an Access URL', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: `${ACCESS}\n` }])
    const url = await createHttpSimpleFinClient({ fetchImpl }).claim(token)
    expect(url).toBe(ACCESS)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://bridge.simplefin.org/simplefin/claim/abc')
    expect(calls[0]!.init).toMatchObject({ method: 'POST', redirect: 'error' })
  })
  /**
   * Inputs:   the server answers 403; then 500; then 200 with an Access URL that points at 10.0.0.5
   * Expected: "token_rejected"; "http_error"; "unsafe_url" (an unsafe URL is never stored)
   */
  it('maps failures to clear errors', async () => {
    const c = (status: number, body = '') =>
      createHttpSimpleFinClient({ fetchImpl: fakeFetch([{ status, body }]).fetchImpl }).claim(token)
    expect(await codeOf(c(403))).toBe('token_rejected')
    expect(await codeOf(c(500))).toBe('http_error')
    expect(await codeOf(c(200, 'https://u:p@10.0.0.5/simplefin'))).toBe('unsafe_url')
  })
  /**
   * Inputs:   a token whose claim URL is http://localhost/claim; and fetch throwing a network error
   * Expected: "unsafe_url" without making any request; "network"
   */
  it('refuses unsafe claim URLs before any request, and reports network failures', async () => {
    const { fetchImpl, calls } = fakeFetch([])
    const local = Buffer.from('http://localhost/claim/x').toString('base64')
    expect(await codeOf(createHttpSimpleFinClient({ fetchImpl }).claim(local))).toBe('unsafe_url')
    expect(calls).toHaveLength(0)
    const boom = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await codeOf(createHttpSimpleFinClient({ fetchImpl: boom }).claim(token))).toBe(
      'network',
    )
  })
})

describe('SimpleFIN HTTP client: fetchAccounts(accessUrl, options)', () => {
  const okBody = JSON.stringify({
    errlist: [],
    accounts: [{ id: 'A', name: 'X', currency: 'USD', balance: '1.00', 'balance-date': 1 }],
  })

  /**
   * Inputs:   startDate = epoch 1893844800 s, pending = true, balancesOnly = true
   * Expected: GET {base}/accounts?start-date=1893844800&pending=1&balances-only=1 with a Basic
   *           Authorization header; the credentials are NOT in the URL; the result is parsed
   */
  it('builds the request with query options and header auth', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: okBody }])
    const r = await createHttpSimpleFinClient({ fetchImpl }).fetchAccounts(ACCESS, {
      startDate: new Date(1893844800 * 1000),
      pending: true,
      balancesOnly: true,
    })
    expect(r.accounts[0]!.balanceCents).toBe(100)
    const { url, init } = calls[0]!
    expect(url).toBe(
      'https://bridge.simplefin.org/simplefin/accounts?start-date=1893844800&pending=1&balances-only=1',
    )
    expect(url).not.toContain('pw')
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from('user:pw').toString('base64')}`,
    )
  })
  /**
   * Inputs:   no options
   * Expected: GET {base}/accounts with no query string
   */
  it('sends no query string when there are no options', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: okBody }])
    await createHttpSimpleFinClient({ fetchImpl }).fetchAccounts(ACCESS, {})
    expect(calls[0]!.url).toBe('https://bridge.simplefin.org/simplefin/accounts')
  })
  /**
   * Inputs:   responses 402, 403, 500, and a 200 that isn't JSON
   * Expected: "payment_required", "auth_failed", "http_error", "bad_response"
   */
  it('maps status codes and bad bodies to clear errors', async () => {
    const f = (status: number, body = '') =>
      createHttpSimpleFinClient({
        fetchImpl: fakeFetch([{ status, body }]).fetchImpl,
      }).fetchAccounts(ACCESS, {})
    expect(await codeOf(f(402))).toBe('payment_required')
    expect(await codeOf(f(403))).toBe('auth_failed')
    expect(await codeOf(f(500))).toBe('http_error')
    expect(await codeOf(f(200, '<html>'))).toBe('bad_response')
  })
})

describe('SimpleFIN HTTP client: what it says when SimpleFIN refuses', () => {
  const messageOf = async (status: number, body: string) => {
    const { fetchImpl } = fakeFetch([{ status, body }])
    try {
      await createHttpSimpleFinClient({ fetchImpl }).fetchAccounts(ACCESS, {})
    } catch (e) {
      return e instanceof SimpleFinError ? e.message : 'other'
    }
    return 'no error'
  }

  /**
   * Function: fetchAccounts, a refusal other than 402 and 403
   * Inputs:   400 with a plain sentence; 400 with markup; 400 with no body; 500 with an address
   *           carrying credentials; 400 with a very long body
   * Expected: the status and the cleaned text; markup, addresses and control characters are gone;
   *           no body keeps the old wording; the text is capped at 200 characters
   */
  it('shows the status and a cleaned copy of the answer', async () => {
    expect(await messageOf(400, 'Bad date range')).toBe(
      'SimpleFIN answered with status 400: Bad date range',
    )
    expect(await messageOf(400, '<html><b>Bad</b>\n<script>alert(1)</script> range</html>')).toBe(
      'SimpleFIN answered with status 400: Bad range',
    )
    expect(await messageOf(400, '')).toBe('SimpleFIN answered with status 400.')
    const leaky = await messageOf(500, `failed for ${ACCESS}/accounts?x=1 sorry`)
    expect(leaky).toBe('SimpleFIN answered with status 500: failed for sorry')
    expect(leaky).not.toContain('pw')
    const long = await messageOf(400, 'x'.repeat(5000))
    expect(long.length).toBeLessThan(260)
    expect(long.endsWith('…')).toBe(true)
  })

  /**
   * Function: fetchAccounts, 402 and 403
   * Inputs:   a body on each
   * Expected: Pond's own wording, unchanged, with nothing from the body
   */
  it('keeps its own wording for 402 and 403', async () => {
    expect(await messageOf(402, 'secret')).toBe(
      'SimpleFIN says payment is required for this account.',
    )
    expect(await messageOf(403, 'secret')).toContain('rejected our access')
  })

  /**
   * Function: plainText(raw)
   * Inputs:   text with control characters and extra spaces
   * Expected: one line, single spaces
   */
  it('turns control characters and runs of spaces into single spaces', () => {
    expect(plainText('a\u0000b \n\t  c')).toBe('a b c')
  })
})

describe('SimpleFIN HTTP client: fetchAccounts dates', () => {
  /**
   * Function: fetchAccounts with startDate and endDate
   * Inputs:   2030-01-01 and 2030-02-10 (UTC)
   * Expected: the request carries start-date and end-date as epoch seconds
   */
  it('sends both ends of a slice', async () => {
    const { fetchImpl, calls } = fakeFetch([{ status: 200, body: '{"errlist":[],"accounts":[]}' }])
    await createHttpSimpleFinClient({ fetchImpl }).fetchAccounts(ACCESS, {
      startDate: new Date('2030-01-01T00:00:00Z'),
      endDate: new Date('2030-02-10T00:00:00Z'),
      pending: true,
    })
    const url = new URL(calls[0]!.url)
    expect(url.searchParams.get('start-date')).toBe(
      String(Date.parse('2030-01-01T00:00:00Z') / 1000),
    )
    expect(url.searchParams.get('end-date')).toBe(String(Date.parse('2030-02-10T00:00:00Z') / 1000))
  })
})
