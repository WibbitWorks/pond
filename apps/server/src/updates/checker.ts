import type { UpdateStatus } from '@pond/shared'
import { isNewer, parseRelease } from './version.js'

/** The repository releases are published from. Changing it means every install is rebuilt. */
export const RELEASES_API = 'https://api.github.com/repos/WibbitWorks/pond/releases/latest'
const NOTES_BASE = 'https://github.com/WibbitWorks/pond/releases/tag/'

/** Asks where the newest release is. Returns its version number, or null if there isn't a usable one. */
export type FetchLatest = () => Promise<string | null>

/**
 * Pond asks GitHub for the latest release and sends nothing but the request and the name "Pond".
 * Only the version number is read from the answer, and it must look like one.
 */
export function createGithubFetchLatest(fetchFn: typeof fetch = fetch): FetchLatest {
  return async () => {
    const res = await fetchFn(RELEASES_API, {
      headers: { 'User-Agent': 'Pond', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const text = await res.text()
    if (text.length > 1_000_000) return null
    const body: unknown = JSON.parse(text)
    if (typeof body !== 'object' || body === null) return null
    const { tag_name, draft, prerelease } = body as Record<string, unknown>
    if (draft === true || prerelease === true) return null
    return parseRelease(tag_name)
  }
}

export class UpdateChecker {
  private latest: string | null = null

  constructor(
    private readonly opts: { current: string; enabled: boolean; fetchLatest: FetchLatest },
  ) {}

  /** One check. A failed one is silent: it changes nothing and the next one tries again. */
  async check(): Promise<void> {
    if (!this.opts.enabled) return
    try {
      const found = await this.opts.fetchLatest()
      if (found) this.latest = found
    } catch {
      // Silent by design: no internet is normal for a home server.
    }
  }

  status(): UpdateStatus {
    const { current, enabled } = this.opts
    const available = enabled && this.latest !== null && isNewer(this.latest, current)
    return {
      enabled,
      current,
      latest: enabled ? this.latest : null,
      available,
      notesUrl: available ? `${NOTES_BASE}${this.latest}` : null,
    }
  }
}
