/** Release numbers are exactly `major.minor.patch` (docs/ship-design.md): no suffixes. */
const RELEASE = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/

/** "1.2.3" (or "v1.2.3") as "1.2.3"; anything else, including test builds like "1.2.3-rc1", is null. */
export function parseRelease(text: unknown): string | null {
  if (typeof text !== 'string') return null
  const m = RELEASE.exec(text.trim())
  return m ? `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}` : null
}

const parts = (v: string) => v.split('.').map(Number)

/** True when `latest` is a later release than `current`. Either not being a release number gives false. */
export function isNewer(latest: string, current: string): boolean {
  const a = parseRelease(latest)
  const b = parseRelease(current)
  if (!a || !b) return false
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!
  return false
}
