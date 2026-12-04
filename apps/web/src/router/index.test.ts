import { describe, expect, it } from 'vitest'
import router from '.'

describe('router addresses', () => {
  /**
   * Function: router.resolve
   * Inputs:   "/nope", "/accounts/extra", "//another-site" and the real page "/accounts"
   * Expected: the first three are the "not-found" page; "/accounts" is itself
   */
  it('shows "not found" for any address that is not a page', () => {
    for (const path of ['/nope', '/accounts/extra', '//another-site'])
      expect(router.resolve(path).name, path).toBe('not-found')
    expect(router.resolve('/accounts').name).toBe('accounts')
  })
})
