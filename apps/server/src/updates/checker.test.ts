import { describe, expect, it } from 'vitest'
import { createGithubFetchLatest, RELEASES_API, UpdateChecker } from './checker'

const answer = (body: unknown, init: ResponseInit = {}) =>
  (async () => new Response(JSON.stringify(body), init)) as typeof fetch

describe('UpdateChecker', () => {
  /**
   * Function: UpdateChecker.status() after check()
   * Inputs:   running 1.0.0; GitHub reports 1.1.0
   * Expected: available, with a release-notes link Pond built from the number
   */
  it('reports a newer release with a link it builds itself', async () => {
    const c = new UpdateChecker({
      current: '1.0.0',
      enabled: true,
      fetchLatest: async () => '1.1.0',
    })
    await c.check()
    expect(c.status()).toEqual({
      enabled: true,
      current: '1.0.0',
      latest: '1.1.0',
      available: true,
      notesUrl: 'https://github.com/WibbitWorks/pond/releases/tag/1.1.0',
    })
  })

  /**
   * Inputs:   the same version, then an older one
   * Expected: nothing available, and no link
   */
  it('says nothing when already up to date', async () => {
    for (const latest of ['1.0.0', '0.9.0']) {
      const c = new UpdateChecker({
        current: '1.0.0',
        enabled: true,
        fetchLatest: async () => latest,
      })
      await c.check()
      expect(c.status().available).toBe(false)
      expect(c.status().notesUrl).toBeNull()
    }
  })

  /**
   * Inputs:   a first check that finds 1.1.0, then one that throws, then one that finds nothing
   * Expected: no error escapes, and the notice from the first check stays
   */
  it('keeps what it knew when a later check fails', async () => {
    const results: Array<() => Promise<string | null>> = [
      async () => '1.1.0',
      async () => {
        throw new Error('offline')
      },
      async () => null,
    ]
    const c = new UpdateChecker({
      current: '1.0.0',
      enabled: true,
      fetchLatest: () => results.shift()!(),
    })
    await c.check()
    await c.check()
    await c.check()
    expect(c.status().latest).toBe('1.1.0')
  })

  /**
   * Inputs:   the check turned off
   * Expected: GitHub is never asked, and the status shows it is off
   */
  it('does not ask when switched off', async () => {
    let asked = 0
    const c = new UpdateChecker({
      current: '1.0.0',
      enabled: false,
      fetchLatest: async () => {
        asked++
        return '2.0.0'
      },
    })
    await c.check()
    expect(asked).toBe(0)
    expect(c.status()).toMatchObject({ enabled: false, latest: null, available: false })
  })
})

describe('createGithubFetchLatest(fetch)', () => {
  /**
   * Inputs:   a normal "latest release" answer with tag 1.2.0
   * Expected: "1.2.0", after one request to the fixed address that says only who is asking
   */
  it('reads only the version from the answer', async () => {
    const seen: Array<{ url: string; headers: HeadersInit | undefined }> = []
    const f = (async (url: string, init?: RequestInit) => {
      seen.push({ url, headers: init?.headers })
      return new Response(JSON.stringify({ tag_name: '1.2.0', html_url: 'https://evil.example' }))
    }) as unknown as typeof fetch
    expect(await createGithubFetchLatest(f)()).toBe('1.2.0')
    expect(seen).toHaveLength(1)
    expect(seen[0]!.url).toBe(RELEASES_API)
    expect(seen[0]!.headers).toEqual({
      'User-Agent': 'Pond',
      Accept: 'application/vnd.github+json',
    })
  })

  /**
   * Inputs:   a draft, a pre-release, a tag that isn't a number, an error status, a non-object
   * Expected: null for each
   */
  it('ignores answers that are not a real release', async () => {
    for (const f of [
      answer({ tag_name: '1.2.0', draft: true }),
      answer({ tag_name: '1.2.0', prerelease: true }),
      answer({ tag_name: 'nightly' }),
      answer({}, { status: 403 }),
      answer('text'),
      answer(null),
    ])
      expect(await createGithubFetchLatest(f)()).toBeNull()
  })
})
