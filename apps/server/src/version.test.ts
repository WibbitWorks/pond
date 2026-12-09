import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { VERSION } from './app'

const versionOf = (rel: string): string =>
  JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), 'utf8')).version

describe('Pond version', () => {
  /**
   * Function: VERSION (app.ts) against the package.json files
   * Inputs:   the root, server, web and shared packages
   * Expected: all equal VERSION and look like major.minor.patch, so the release tag, the
   *           image and what Pond reports can't drift apart
   */
  it('is the same everywhere', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
    for (const rel of [
      '../../../package.json',
      '../package.json',
      '../../web/package.json',
      '../../../packages/shared/package.json',
    ])
      expect(versionOf(rel), rel).toBe(VERSION)
  })
})
