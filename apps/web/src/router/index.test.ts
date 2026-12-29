import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import router from '.'
import { useAuthStore } from '../stores/auth'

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

  /**
   * Function: the navigation guard on the Backups page
   * Inputs:   /backups opened by a signed-in person who isn't an administrator, then by one who is
   * Expected: the first lands on the Dashboard; the second on Backups
   */
  it('keeps the Backups page for administrators', async () => {
    setActivePinia(createPinia())
    const auth = useAuthStore()
    const user = { id: 'u', username: 'u', displayName: 'U', totpEnabled: true }
    auth.$patch({ loaded: true, user: { ...user, isAdmin: false } })
    await router.push('/backups')
    expect(router.currentRoute.value.name).toBe('dashboard')
    auth.$patch({ user: { ...user, isAdmin: true } })
    await router.push('/backups')
    expect(router.currentRoute.value.name).toBe('backups')
  })
})
