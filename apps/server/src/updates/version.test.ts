import { describe, expect, it } from 'vitest'
import { isNewer, parseRelease } from './version'

describe('parseRelease(text)', () => {
  /**
   * Inputs:   "1.2.3", "v1.2.3", " 10.0.4 "
   * Expected: "1.2.3", "1.2.3", "10.0.4" (a leading v and spaces are tolerated)
   */
  it('accepts a release number', () => {
    expect(parseRelease('1.2.3')).toBe('1.2.3')
    expect(parseRelease('v1.2.3')).toBe('1.2.3')
    expect(parseRelease(' 10.0.4 ')).toBe('10.0.4')
  })

  /**
   * Inputs:   test builds, extra parts, a link, a script tag, a number, undefined
   * Expected: null for each: only a plain major.minor.patch is ever used
   */
  it('rejects anything that is not a plain release number', () => {
    for (const bad of [
      '1.2.3-rc1',
      '1.2',
      '1.2.3.4',
      'latest',
      '1.2.3\n<script>',
      'https://evil.example/1.2.3',
      '',
      '99999.0.0',
      7,
      undefined,
    ])
      expect(parseRelease(bad)).toBeNull()
  })
})

describe('isNewer(latest, current)', () => {
  /**
   * Inputs:   pairs of versions
   * Expected: compared number by number, so 1.10.0 is newer than 1.9.0 (not text order)
   */
  it('compares numbers, not text', () => {
    expect(isNewer('1.0.1', '1.0.0')).toBe(true)
    expect(isNewer('1.10.0', '1.9.0')).toBe(true)
    expect(isNewer('2.0.0', '1.99.99')).toBe(true)
    expect(isNewer('1.0.0', '1.0.0')).toBe(false)
    expect(isNewer('0.9.9', '1.0.0')).toBe(false)
  })

  /**
   * Inputs:   a value that isn't a release number on either side
   * Expected: false, so a strange answer never raises a notice
   */
  it('says no when either side is not a release number', () => {
    expect(isNewer('banana', '1.0.0')).toBe(false)
    expect(isNewer('2.0.0', 'dev')).toBe(false)
  })
})
