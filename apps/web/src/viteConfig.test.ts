import { describe, expect, it } from 'vitest'
import config from '../vite.config'

describe('vite.config build', () => {
  /**
   * Function: the web build settings
   * Inputs:   the exported Vite config
   * Expected: the build writes the licence report for the packages it bundles
   */
  it('writes the licence report the production image ships', () => {
    expect(config.build?.license).toBe(true)
  })
})
