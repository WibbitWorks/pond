import { describe, expect, it } from 'vitest'
import { SCHEMA_FIXTURES } from './fixtures'
import { upgradeEveryVersion } from './releaseCheck'

describe('upgradeEveryVersion()', () => {
  /**
   * Function: upgradeEveryVersion (the migration part of the release gate)
   * Inputs:   the shipped migrations and one fixture per earlier schema version
   * Expected: one "ok" line per version, in order, and no error
   */
  it('upgrades a database from every earlier schema version', () => {
    const lines = upgradeEveryVersion()
    expect(lines).toHaveLength(SCHEMA_FIXTURES.length)
    expect(lines.every((l) => l.endsWith(': ok'))).toBe(true)
    expect(lines[0]).toMatch(/^schema 1 -> \d+: ok$/)
  })
})
