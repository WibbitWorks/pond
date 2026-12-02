import { LedgerError, type Deps } from '../ledger/service.js'

/**
 * SimpleFIN's developer guide expects an app to make about 24 requests a day or fewer per
 * connection, and says going well beyond can get the token disabled. Pond counts every request
 * it makes to one connection's Access URL in the last 24 hours and stops short of that.
 * Scheduled syncs may use more of the allowance than "Sync now", so a person pressing the
 * button can never use up what the schedule needs. (docs/simplefin-setup-design.md, decision 8.)
 */
export const REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000
export const MANUAL_REQUEST_LIMIT = 12
export const SCHEDULED_REQUEST_LIMIT = 20

/** The counts live in settings, so a restart doesn't reset them and no migration is needed. */
const key = (connectionId: string) => `simplefin.requests.${connectionId}`

/** Request times (epoch ms) inside the window, oldest first. */
function recent(d: Deps, connectionId: string, nowMs: number): number[] {
  const raw = d.repos.settings.get('global', '', key(connectionId))
  if (!Array.isArray(raw)) return []
  return raw
    .filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
    .filter((t) => t > nowMs - REQUEST_WINDOW_MS && t <= nowMs)
    .sort((a, b) => a - b)
}

/** Throws a 429 "daily_limit" when one more request would pass the limit for this kind of run. */
export function checkRequestBudget(
  d: Deps & { timeZone: string },
  connectionId: string,
  kind: 'manual' | 'scheduled',
  /** How many requests this run will make (a long history is asked for in several). */
  count = 1,
): void {
  const limit = kind === 'manual' ? MANUAL_REQUEST_LIMIT : SCHEDULED_REQUEST_LIMIT
  const nowMs = d.now().getTime()
  const times = recent(d, connectionId, nowMs)
  if (times.length + count <= limit) return
  // It frees up when the request that would put it over the limit is a day old.
  const oldest = Math.min(times.length - 1, Math.max(0, times.length + count - limit - 1))
  const retryAt = new Date((times[oldest] ?? nowMs) + REQUEST_WINDOW_MS)
  const at = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: d.timeZone,
  }).format(retryAt)
  throw new LedgerError(429, 'daily_limit', {
    retryAt: retryAt.toISOString(),
    message: `SimpleFIN asks apps to check about 24 times a day. Try again after ${at}.`,
  })
}

/** Counts a request. Call it before making one, whether or not it then succeeds. */
export function recordRequest(d: Deps, connectionId: string): void {
  const nowMs = d.now().getTime()
  const times = recent(d, connectionId, nowMs)
  times.push(nowMs)
  d.repos.settings.set('global', '', key(connectionId), times)
}
